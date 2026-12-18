import AppStore from "../store/AppStore";
import FileItemInterface from "../interfaces/FileItemInterface";
import HttpRequestService from "./HttpRequestService";
import {getStoredUploadId, removeStoredUploadId, storeUploadId} from "../helpers/ResumeHelper";
import {resetTransfer, trackTransfer} from "../helpers/TransferHelper";
import UploadErrorInterface from "../interfaces/UploadErrorInterface";
import {UploadRequestExtras} from "../interfaces/HuplyOptionsInterface";
import FileValidationService from "./FileValidationService";
import {$t} from "../helpers/LangHelper";
import Sha256 from "../helpers/Sha256";
import {removeGpsData} from "../helpers/ExifHelper";

// Progress events fire very often: publish them at most every PROGRESS_THROTTLE_MS per file
const PROGRESS_THROTTLE_MS = 200;
const lastProgressUpdate = new WeakMap<FileItemInterface, number>();

// Checksums of larger files are computed in parts of CHECKSUM_READ_BYTES (Web Crypto needs the whole file in memory)
const CHECKSUM_IN_MEMORY_MAX_BYTES = 32 * 1024 * 1024;
const CHECKSUM_READ_BYTES = 4 * 1024 * 1024;

type PrepareResult = { ok: true } | { ok: false, error: UploadErrorInterface };

// Result of the hooks per file: they run once, also if the upload is paused, interrupted or retried
const preparations = new WeakMap<FileItemInterface, Promise<PrepareResult>>();
const requestExtras = new WeakMap<FileItemInterface, UploadRequestExtras>();

export default class UploadService {
    private store: AppStore;

    constructor(store: AppStore) {
        this.store = store;
    }

    upload() {
        // Waiting files start as soon as the connection is back (see resumeAfterOffline)
        if(this.store.destroyed || this.isOffline()) {
            return;
        }

        const maxConcurrent = this.store.options.maxConcurrentUploads;
        const freeSlots = maxConcurrent && maxConcurrent > 0
            ? Math.max(maxConcurrent - this.store.getFilesUploading().length, 0)
            : Infinity;

        this.store.getFilesWaiting().slice(0, freeSlots).forEach((fileItem) => {
            // Set uploading status (a resumed upload keeps its progress)
            fileItem.status = 'uploading';
            if(!fileItem.uploadOffset) {
                fileItem.uploadProcess = 0;
            }
            resetTransfer(fileItem);
            trackTransfer(fileItem, fileItem.uploadOffset ?? 0);
            this.store.updateFileItem(fileItem);

            this.prepareUpload(fileItem).then((result) => {
                // Deleted or paused while the hooks were running: the result is kept for later
                if(this.isCancelled(fileItem)) {
                    return;
                }
                if(!result.ok) {
                    this.markFailed(fileItem, result.error, false);
                    return;
                }

                const fileSizeBytes = fileItem.size ?? 0;
                const minBytes = (this.store.options.chunkMinSize ?? 0) * 1024 * 1024;
                fileItem.chunked = Boolean(this.store.options.chunkSize && fileSizeBytes > 0 && fileSizeBytes >= minBytes);

                if (fileItem.chunked) {
                    this.startChunkedUpload(fileItem);
                } else {
                    // The outcome is published via the file status; a rejection here is not an unhandled error
                    this.sendFile(fileItem).catch(() => undefined);
                }
            });
        });
    }

    /**
     * Runs the hooks "beforeUpload" and "transformFile" once per file
     */
    prepareUpload(fileItem: FileItemInterface): Promise<PrepareResult> {
        let preparation = preparations.get(fileItem);
        if(!preparation) {
            preparation = this.runHooks(fileItem);
            preparations.set(fileItem, preparation);
        }
        return preparation;
    }

    private async runHooks(fileItem: FileItemInterface): Promise<PrepareResult> {
        const {beforeUpload, transformFile} = this.store.options;

        const extras: UploadRequestExtras = {fields: {}, headers: {}};
        if(beforeUpload) {
            try {
                if(await beforeUpload(fileItem, extras) === false) {
                    return {ok: false, error: {reason: 'rejected', message: $t('fileItemStatusErrorRejected')}};
                }
            } catch(e) {
                return {ok: false, error: {reason: 'rejected', message: this.getErrorMessage(e) ?? $t('fileItemStatusErrorRejected')}};
            }
        }
        requestExtras.set(fileItem, extras);

        // Option "removeGpsData": the result is the same for the same file, so it is not "transformed"
        if(this.store.options.removeGpsData && fileItem.data) {
            try {
                const cleaned = await removeGpsData(fileItem.data);
                if(cleaned !== fileItem.data) {
                    this.replaceFileData(fileItem, cleaned);
                }
            } catch {
                return {ok: false, error: {reason: 'transform', message: $t('fileItemStatusErrorGps')}};
            }
        }

        if(transformFile && fileItem.data) {
            const original = fileItem.data;
            let result: File | Blob;
            try {
                result = await transformFile(original, fileItem);
            } catch(e) {
                return {ok: false, error: {reason: 'transform', message: this.getErrorMessage(e) ?? $t('fileItemStatusErrorTransform')}};
            }

            if(result && result !== original) {
                const file = result instanceof File
                    ? result
                    : new File([result], fileItem.name, {type: result.type || original.type});
                this.replaceFileData(fileItem, file);
                fileItem.transformed = true;

                // The file type was checked on the original, the size is checked on the result
                if(!new FileValidationService(this.store).checkFileSize(file)) {
                    return {ok: false, error: {reason: 'validation', message: $t('fileItemStatusErrorFileSize', {maxFileSize: this.store.options.maxFileSize})}};
                }
            }
        }

        return {ok: true};
    }

    replaceFileData(fileItem: FileItemInterface, file: File) {
        fileItem.data = file;
        fileItem.name = file.name;
        fileItem.size = file.size;
        fileItem.sizeMb = file.size / 1024 / 1024;
        fileItem.sizeKb = Number((file.size / 1024).toFixed(0));
    }

    getErrorMessage(error: unknown): string | undefined {
        if(error instanceof Error && error.message) {
            return error.message;
        }
        return typeof error === 'string' && error ? error : undefined;
    }

    /**
     * Marks a file as failed and publishes "uploadError"
     */
    markFailed(fileItem: FileItemInterface, error: UploadErrorInterface, retryable = true) {
        this.store.clearUpload(fileItem);
        fileItem.status = 'error';
        fileItem.error = error;
        fileItem.statusMsg = error.message;
        fileItem.retryable = retryable;
        resetTransfer(fileItem);
        this.store.updateFileItem(fileItem);
        this.store.events.publish('uploadError', fileItem);
        this.upload();
    }

    /**
     * Error of a failed request. Messages of the backend are only used for 4xx responses:
     * 5xx messages may contain internal details (e.g. with debug mode enabled).
     */
    getRequestError(request: XMLHttpRequest): UploadErrorInterface {
        if(request.status === 0) {
            return {reason: 'network'};
        }
        if(request.status === 460) {
            return {reason: 'checksum', status: 460};
        }
        const resp = request.status >= 400 && request.status < 500 ? this.parseResponse(request.response) : null;
        const message = typeof resp?.message === 'string' && resp.message.trim() ? resp.message.trim() : undefined;
        return {reason: 'http', status: request.status, message};
    }

    /**
     * Adds the headers and form fields of the "beforeUpload" hook to a request
     */
    applyRequestExtras(fileItem: FileItemInterface, request: XMLHttpRequest, data?: FormData) {
        const extras = requestExtras.get(fileItem);
        if(!extras) {
            return;
        }
        Object.entries(extras.headers).forEach(([name, value]) => request.setRequestHeader(name, String(value)));
        if(data) {
            Object.entries(extras.fields).forEach(([name, value]) => data.append(name, String(value)));
        }
    }

    /**
     * Pausing is possible (option "resumable") for
     * - single-request uploads: they start over on resume,
     * - chunked uploads, once the backend has shown that it checks offsets (an "offset" in a response).
     *   Without that check a chunk stored right before the pause would be appended twice on resume.
     */
    canPause(fileItem: FileItemInterface): boolean {
        if(!this.store.options.resumable || fileItem.status !== 'uploading' || fileItem.chunked === undefined) {
            return false;
        }
        return !fileItem.chunked || this.store.backendChecksOffset;
    }

    /**
     * Pauses a running upload. The running request is aborted; on resume a chunked upload continues
     * at the backend's offset, a single-request upload starts over.
     */
    pause(fileItem: FileItemInterface) {
        if(!this.canPause(fileItem)) {
            return;
        }
        fileItem.status = 'paused';
        fileItem.pausedReason = 'user';
        this.store.abortUpload(fileItem);
        resetTransfer(fileItem, true);
        this.store.updateFileItem(fileItem);
        this.store.events.publish('uploadPaused', fileItem);

        // Start the next waiting file in the freed upload slot
        this.upload();
    }

    /**
     * Queues a paused upload again. It continues as soon as an upload slot is free.
     */
    resume(fileItem: FileItemInterface) {
        if(fileItem.status !== 'paused') {
            return;
        }
        fileItem.status = 'waiting';
        fileItem.pausedReason = undefined;
        this.store.addToBatch(fileItem);
        this.store.updateFileItem(fileItem);
        this.store.events.publish('uploadResumed', fileItem);
        this.upload();
    }

    /**
     * Queues a failed upload again ("Retry" button). A chunked upload continues at the backend's offset.
     */
    retryFailed(fileItem: FileItemInterface) {
        if(fileItem.status !== 'error' || !fileItem.retryable) {
            return;
        }
        fileItem.status = 'waiting';
        fileItem.statusMsg = undefined;
        fileItem.error = undefined;
        fileItem.retryable = false;
        this.store.addToBatch(fileItem);
        this.store.updateFileItem(fileItem);
        this.upload();
    }

    /**
     * True if the browser reports no network connection and option "pauseWhenOffline" is not disabled
     */
    isOffline(): boolean {
        return this.store.options.pauseWhenOffline !== false
            && typeof navigator !== 'undefined'
            && navigator.onLine === false;
    }

    /**
     * Pauses a running upload because the connection was lost. It continues automatically when the
     * connection is back: chunked uploads at the backend's offset, single-request uploads from the start.
     */
    pauseForOffline(fileItem: FileItemInterface) {
        if(fileItem.status !== 'uploading') {
            return;
        }
        fileItem.status = 'paused';
        fileItem.pausedReason = 'offline';
        this.store.abortUpload(fileItem);
        resetTransfer(fileItem, true);
        this.store.updateFileItem(fileItem);
        this.store.events.publish('uploadPaused', fileItem);
    }

    pauseAllForOffline() {
        if(this.store.options.pauseWhenOffline === false) {
            return;
        }
        this.store.getFilesUploading().forEach((fileItem) => this.pauseForOffline(fileItem));
    }

    resumeAfterOffline() {
        this.store.files
            .filter((fileItem) => fileItem.status === 'paused' && fileItem.pausedReason === 'offline')
            .forEach((fileItem) => {
                fileItem.status = 'waiting';
                fileItem.pausedReason = undefined;
                this.store.updateFileItem(fileItem);
                this.store.events.publish('uploadResumed', fileItem);
            });
        this.upload();
    }

    getMaxRetries(): number {
        return this.store.options.retries ?? this.store.options.chunkRetries ?? 3;
    }

    isResumable(fileItem: FileItemInterface): boolean {
        // Transformed files may differ in every run: continuing an upload with other bytes would corrupt it
        return Boolean(this.store.options.resumable && fileItem.chunked && fileItem.data && !fileItem.transformed);
    }

    /**
     * Starts or continues a chunked upload. With option "resumable" the upload id of a previous,
     * unfinished upload of the same file (e.g. before a page reload) is reused.
     */
    startChunkedUpload(fileItem: FileItemInterface) {
        let restored = false;

        if(!fileItem.uploadId) {
            fileItem.uploadId = fileItem.id;

            if(this.isResumable(fileItem) && fileItem.data) {
                const storedId = getStoredUploadId(fileItem.data, this.store.options.uploadUrl);
                // Don't share an upload id with another file item of this instance (same file added twice)
                const inUse = this.store.files.some((item) => item !== fileItem && item.uploadId === storedId && item.status !== 'deleted');
                if(storedId && !inUse) {
                    fileItem.uploadId = storedId;
                    restored = true;
                } else if(!storedId) {
                    storeUploadId(fileItem.data, this.store.options.uploadUrl, fileItem.uploadId);
                }
            }
        }

        // Restored upload: ask the backend for its offset, so no chunk is sent in vain
        if(restored && this.store.options.statusUrl) {
            this.fetchUploadOffset(fileItem);
        } else {
            this.sendChunkedFile(fileItem, fileItem.uploadOffset ?? 0);
        }
    }

    /**
     * GET statusUrl: { offset: number, filename?: string }. Any other answer starts at offset 0;
     * the offset check of the chunk requests (409) still prevents duplicated data.
     */
    fetchUploadOffset(fileItem: FileItemInterface) {
        const url = (this.store.options.statusUrl ?? '').replace('{{uploadId}}', encodeURIComponent(fileItem.uploadId ?? ''));
        const request = new HttpRequestService(this.store).request('GET', url);
        this.store.setUploadRequest(fileItem, request);
        request.setRequestHeader('accept', 'application/json');
        this.applyRequestExtras(fileItem, request);
        fileItem.resuming = true;
        this.store.updateFileItem(fileItem);

        const continueAt = (offset: number) => {
            fileItem.resuming = false;
            this.store.clearUpload(fileItem);
            if(this.isCancelled(fileItem)) {
                return;
            }
            this.sendChunkedFile(fileItem, offset);
        };

        request.addEventListener('load', () => {
            const resp = request.status === 200 ? this.parseResponse(request.response) : null;
            const offset = typeof resp?.offset === 'number' ? resp.offset : 0;
            if(typeof resp?.offset === 'number') {
                this.store.backendChecksOffset = true;
            }

            if(fileItem.size && offset >= fileItem.size && resp?.filename) {
                // Upload was already completed before
                fileItem.resuming = false;
                this.store.clearUpload(fileItem);
                if(this.isCancelled(fileItem)) {
                    return;
                }
                this.completeChunkedUpload(fileItem, resp.filename);
                return;
            }

            if(fileItem.size && offset > 0) {
                fileItem.uploadOffset = offset;
                fileItem.uploadProcess = Math.min(Math.ceil((offset / fileItem.size) * 100), 100);
                this.store.updateFileItem(fileItem);
            }
            continueAt(offset < (fileItem.size ?? 0) ? offset : 0);
        });
        request.addEventListener('error', () => continueAt(0));

        request.send();
    }

    completeChunkedUpload(fileItem: FileItemInterface, filename?: string) {
        if(filename) {
            fileItem.name = filename;
        }
        this.store.clearUpload(fileItem);
        if(fileItem.data && fileItem.uploadId) {
            removeStoredUploadId(fileItem.data, this.store.options.uploadUrl, fileItem.uploadId);
        }
        fileItem.uploadOffset = fileItem.size;
        fileItem.uploadProcess = 100;
        resetTransfer(fileItem);
        fileItem.status = 'uploaded';
        this.store.updateFileItem(fileItem);
        this.upload();
    }

    sendChunkedFile(fileItem: FileItemInterface, start: number, retryCount = 0) {
        const maxRetries = this.getMaxRetries();

        if(!this.store.options.chunkSize || !fileItem.size || !fileItem.data) {
            return;
        }

        const fileSize = fileItem.size;

        // Slicing file: "Content-Range: bytes <first byte>-<last byte>/<file size>" (RFC 9110, last byte inclusive)
        const chunk = fileItem.data.slice(start, start + this.store.options.chunkSize * 1024 * 1024);
        const chunkEnd = start + chunk.size - 1;

        const fail = (error: UploadErrorInterface) => {
            this.store.clearUpload(fileItem);
            if(this.isCancelled(fileItem)) {
                return;
            }
            this.markFailed(fileItem, error);
        };

        const retry = (error: UploadErrorInterface) => {
            if(this.isOffline()) {
                this.pauseForOffline(fileItem);
            } else if (retryCount < maxRetries) {
                this.store.setRetryTimer(fileItem, window.setTimeout(() => {
                    this.sendChunkedFile(fileItem, start, retryCount + 1);
                }, this.getRetryDelay(retryCount)));
            } else {
                fail(error);
            }
        };

        // File was deleted while waiting for a retry
        if(this.isCancelled(fileItem)) {
            return;
        }

        this.computeChecksum(chunk).then((checksum) => {
            // File was deleted while the checksum was computed
            if(this.isCancelled(fileItem)) {
                return;
            }

            const request = new HttpRequestService(this.store).request('POST', this.store.options.uploadUrl);
            this.store.setUploadRequest(fileItem, request);
            request.setRequestHeader('accept', 'application/json');
            request.setRequestHeader('Content-Range', 'bytes ' + start + '-' + chunkEnd + '/' + fileSize);
            const data = new FormData();
            this.applyRequestExtras(fileItem, request, data);

            // Progress within the chunk
            request.upload.addEventListener('progress', (e) => {
                if(this.isCancelled(fileItem) || !e.total) {
                    return;
                }
                const uploadedBytes = Math.min(start + (e.loaded / e.total) * chunk.size, fileSize);
                trackTransfer(fileItem, uploadedBytes);
                fileItem.uploadProcess = Math.min((uploadedBytes / fileSize) * 100, 100);
                this.publishProgress(fileItem);
            });

            // request finished event
            request.addEventListener('load', () => {
                // Paused or deleted meanwhile: only remember the confirmed offset
                if(this.isCancelled(fileItem)) {
                    const resp = this.parseResponse(request.response);
                    if(typeof resp?.offset === 'number' && resp.offset < fileSize) {
                        fileItem.uploadOffset = resp.offset;
                    }
                    return;
                }

                // 409: the backend expects another offset (e.g. a chunk was already stored, but its response got lost)
                if(request.status !== 200 && request.status !== 409) {
                    if(this.isRetryableStatus(request.status)) {
                        retry(this.getRequestError(request));
                    } else {
                        fail(this.getRequestError(request));
                    }
                    return;
                }

                const resp = this.parseResponse(request.response);

                let nextStart: number;
                let isComplete: boolean;
                if(typeof resp?.offset === 'number') {
                    // The backend reports how many bytes it has stored: continue from there
                    this.store.backendChecksOffset = true;
                    nextStart = resp.offset;
                    isComplete = nextStart >= fileSize;
                } else if(request.status === 200) {
                    // Backend without offset support
                    nextStart = chunkEnd + 1;
                    isComplete = nextStart >= fileSize;
                } else {
                    retry({reason: 'http', status: request.status});
                    return;
                }

                // A 409 pointing at the same offset makes no progress: treat it as a failed attempt
                if(request.status === 409 && nextStart === start) {
                    retry({reason: 'http', status: 409});
                    return;
                }

                if(isComplete) {
                    this.completeChunkedUpload(fileItem, resp?.filename);
                } else {
                    if(resp?.filename) {
                        fileItem.name = resp.filename;
                    }
                    fileItem.uploadOffset = nextStart;
                    fileItem.uploadProcess = Math.min((nextStart / fileSize) * 100, 100);
                    trackTransfer(fileItem, nextStart);
                    this.store.updateFileItem(fileItem);
                    this.sendChunkedFile(fileItem, nextStart);
                }
            });

            request.addEventListener('error', () => retry({reason: 'network'}));

            data.append('file', chunk, fileItem.name);
            data.append('upload_id', fileItem.uploadId ?? fileItem.id);
            this.appendChecksum(data, checksum);
            if(this.store.options?.maxFileSize) {
                data.append('max_file_size', String(this.store.options.maxFileSize * 1024));
            }

            request.send(data);
        }).catch(() => fail({reason: 'read'}));
    }

    sendFile(fileItem: FileItemInterface, retryCount = 0): Promise<unknown> {
        fileItem.status = 'uploading';
        fileItem.uploadProcess = 0;
        resetTransfer(fileItem);
        trackTransfer(fileItem, 0);
        this.store.updateFileItem(fileItem);

        return new Promise((resolve, reject) => {
            const fail = (error: UploadErrorInterface) => {
                this.store.clearUpload(fileItem);
                reject(error);
                if(this.isCancelled(fileItem)) {
                    return;
                }
                this.markFailed(fileItem, error);
            };

            const retry = (error: UploadErrorInterface) => {
                this.store.clearUpload(fileItem);
                if(this.isCancelled(fileItem)) {
                    reject('cancelled');
                } else if(this.isOffline()) {
                    this.pauseForOffline(fileItem);
                    reject('offline');
                } else if(retryCount < this.getMaxRetries()) {
                    this.store.setRetryTimer(fileItem, window.setTimeout(() => {
                        this.sendFile(fileItem, retryCount + 1).then(resolve, reject);
                    }, this.getRetryDelay(retryCount)));
                } else {
                    fail(error);
                }
            };

            this.computeChecksum(fileItem.data).then((checksum) => {
                // File was deleted or paused while the checksum was computed
                if(this.isCancelled(fileItem)) {
                    reject('cancelled');
                    return;
                }

                const request = new HttpRequestService(this.store).request('POST', this.store.options.uploadUrl);
                this.store.setUploadRequest(fileItem, request);
                request.setRequestHeader('accept', 'application/json');
                const data = new FormData();
                this.applyRequestExtras(fileItem, request, data);

                // upload progress event
                request.upload.addEventListener('progress', (e) => {
                    if(this.isCancelled(fileItem) || !e.total) {
                        return;
                    }
                    // upload progress as percentage
                    fileItem.uploadProcess = (e.loaded / e.total)*100;
                    trackTransfer(fileItem, (e.loaded / e.total) * (fileItem.size ?? 0));
                    this.publishProgress(fileItem);
                });

                // request finished event
                request.addEventListener('load', () => {
                    if(request.status === 200) {
                        this.store.clearUpload(fileItem);
                        resolve(request.response);
                        const resp = this.parseResponse(request.response);
                        if(resp?.filename) {
                            fileItem.name = resp.filename;
                        }
                        resetTransfer(fileItem);
                        fileItem.status = 'uploaded';
                        this.store.updateFileItem(fileItem);
                        this.upload();
                    } else if(this.isRetryableStatus(request.status)) {
                        retry(this.getRequestError(request));
                    } else {
                        fail(this.getRequestError(request));
                    }
                });

                request.addEventListener('error', () => retry({reason: 'network'}));

                // aborted via store.abortUpload(), e.g. file deleted or paused during upload
                request.addEventListener('abort', () => {
                    reject('cancelled');
                });

                if(fileItem.data) {
                    data.append('file', fileItem.data);
                }
                this.appendChecksum(data, checksum);
                if(this.store.options?.maxFileSize) {
                    data.append('max_file_size', String(this.store.options.maxFileSize * 1024));
                }

                request.send(data);
            }).catch(() => fail({reason: 'read'}));
        });
    }

    /**
     * Publishes a progress update, at most every PROGRESS_THROTTLE_MS per file
     */
    publishProgress(fileItem: FileItemInterface) {
        const now = Date.now();
        if(now - (lastProgressUpdate.get(fileItem) ?? 0) < PROGRESS_THROTTLE_MS) {
            return;
        }
        lastProgressUpdate.set(fileItem, now);
        this.store.updateFileItem(fileItem);
    }

    /**
     * True if the file was deleted or paused while a request, retry or checksum was pending
     */
    isCancelled(fileItem: FileItemInterface): boolean {
        return this.store.destroyed || fileItem.status !== 'uploading';
    }

    /**
     * Delay before retry number (retryCount + 1). Uses the last value of "retryDelays" for further retries.
     */
    getRetryDelay(retryCount: number): number {
        const delays = this.store.options.retryDelays ?? [];
        if(!delays.length) {
            return 0;
        }
        return delays[Math.min(retryCount, delays.length - 1)];
    }

    /**
     * Network errors (status 0), timeouts, rate limits, server errors and checksum mismatches (460) are retried.
     * Other client errors (e.g. 422 validation, 413 too large) won't succeed on retry.
     */
    isRetryableStatus(status: number): boolean {
        return status === 0 || status === 408 || status === 429 || status === 460 || status >= 500;
    }

    /**
     * SHA-256 checksum (hex) of a file or chunk, if the "checksum" option is set.
     * Resolves null if the option is off or Web Crypto is unavailable (insecure context).
     */
    computeChecksum(blob?: Blob): Promise<string | null> {
        const subtle = window.crypto?.subtle;
        if(!this.store.options.checksum || !blob || !subtle) {
            return Promise.resolve(null);
        }

        // Large files (single-request uploads): hash in parts instead of loading the whole file into memory
        if(blob.size > CHECKSUM_IN_MEMORY_MAX_BYTES) {
            return this.computeChecksumIncremental(blob);
        }

        return blob.arrayBuffer()
            .then((buffer) => subtle.digest('SHA-256', buffer))
            .then((hash) => Array.from(new Uint8Array(hash))
                .map((byte) => byte.toString(16).padStart(2, '0'))
                .join(''));
    }

    async computeChecksumIncremental(blob: Blob): Promise<string> {
        const hash = new Sha256();
        for(let offset = 0; offset < blob.size; offset += CHECKSUM_READ_BYTES) {
            const part = await blob.slice(offset, offset + CHECKSUM_READ_BYTES).arrayBuffer();
            hash.update(new Uint8Array(part));
        }
        return hash.digest();
    }

    appendChecksum(data: FormData, checksum: string | null) {
        if(checksum) {
            data.append('checksum', checksum);
            data.append('checksum_algorithm', 'sha256');
        }
    }

    parseResponse(response: string): { filename?: string, offset?: number, message?: unknown } | null {
        if(!response) {
            return null;
        }
        try {
            return JSON.parse(response);
        } catch {
            return null;
        }
    }

}
