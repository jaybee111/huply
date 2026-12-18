import PubSub from "./PubSub";
import FileItemInterface from "../interfaces/FileItemInterface";
import FileDropzoneComponent from "../components/FileDropzoneComponent";
import FileListComponent from "../components/FileListComponent";
import HuplyOptionsInterface from "../interfaces/HuplyOptionsInterface";
import FileDropzoneSmallComponent from "../components/FileDropzoneSmallComponent";
import HttpRequestService from "../services/HttpRequestService";
import UploadService from "../services/UploadService";
import {removeStoredUploadId} from "../helpers/ResumeHelper";

class AppStore {
    events: PubSub;
    files: Array<FileItemInterface>;
    components: {
        input?: HTMLInputElement,
        dropzone?: HTMLElement,
        fileList?: HTMLElement
    };
    translations: Object;
    options: HuplyOptionsInterface;
    maxSizeImageView: number;
    imgExt: Array<string>;
    // Running requests and pending retry timers per file id, so uploads can be aborted
    uploadRequests: Map<string, XMLHttpRequest>;
    retryTimers: Map<string, number>;
    // Files of the current upload batch (for the total progress) and files being added right now (for maxFiles)
    batchIds: Set<string>;
    pendingFileCount: number;
    // Set once a response contained an "offset": the backend rejects chunks at a wrong offset (409)
    backendChecksOffset: boolean;
    // Listeners on window / document, removed by destroy()
    // eslint-disable-next-line no-unused-vars
    globalListeners: Array<{ target: EventTarget, type: string, handler: (event: Event) => void }>;
    destroyed: boolean;

    constructor() {
        this.events = new PubSub();
        this.components = {};
        this.files = [];
        this.translations = {};
        this.options = {
            allowedFileTypes: [],
            multiple: false,
            uploadUrl: '',
            dropzoneTheme: 'lg'
        };
        this.maxSizeImageView = 2000000;
        this.imgExt = ['.jpg', '.jpeg', '.png'];
        this.uploadRequests = new Map();
        this.retryTimers = new Map();
        this.batchIds = new Set();
        this.pendingFileCount = 0;
        this.backendChecksOffset = false;
        this.globalListeners = [];
        this.destroyed = false;
    }

    addFileItem(fileItem: FileItemInterface) {
        if (
            !this.options.multiple &&
            this.files.length
        ) {
            this.files.forEach((fileItem) => {
               this.deleteFileItem(fileItem);
            });
        }
        this.files.push(fileItem);
        this.events.publish('fileAdded', fileItem);
    }

    updateFileItem(fileItem: FileItemInterface) {
        const fileIndex = this.files.findIndex((findItem) => findItem.id === fileItem.id);
        if(fileIndex !== -1) {
            this.files[fileIndex] = fileItem;
            this.events.publish('fileItemUpdate', fileItem);
            if(fileItem.status === 'uploading') {
                this.events.publish('uploadProgress', fileItem);
            }
            this.publishTotalProgress();

            // Check if file is uploaded
            if(fileItem.status === 'uploaded') {
                this.events.publish('fileUploaded', fileItem);

                // Check if all files are uploaded: nothing uploading, queued or paused anymore
                if(!this.files.some((item) => ['uploading', 'waiting', 'paused'].includes(item.status))) {
                    this.events.publish('filesUploaded', fileItem);
                }
            }
        }
    }

    deleteFileItem(fileItem: FileItemInterface) {
        if(this.options.deleteUrl && fileItem.status === 'uploaded') {
            let request = new HttpRequestService(this).request('DELETE', this.options.deleteUrl.replace('{{filename}}', encodeURI(fileItem.name)));
            request.setRequestHeader('accept', 'application/json');

            let data = new FormData();
            data.append('filename', fileItem.name);
            request.send(data);

            // request finished event
            request.addEventListener('load', () => {
                if(request.status === 200) {
                    this.files = this.files.filter((item) => fileItem.id !== item.id);

                    fileItem.status = 'deleted';
                    this.events.publish('fileDeleted', fileItem);
                } else {
                    fileItem.status = 'error';
                    this.events.publish('fileItemUpdate', fileItem);
                }
            });
        } else {
            const wasUploading = fileItem.status === 'uploading';
            fileItem.status = 'deleted';
            this.abortUpload(fileItem);

            // Discarded by the user: don't offer to resume it after a reload
            if(fileItem.data && fileItem.uploadId) {
                removeStoredUploadId(fileItem.data, this.options.uploadUrl, fileItem.uploadId);
            }
            this.events.publish('fileDeleted', fileItem);
            this.publishTotalProgress();

            // Start the next waiting file in the freed upload slot
            if(wasUploading) {
                new UploadService(this).upload();
            }
        }
    }

    /**
     * Files that count towards option "maxFiles": all except deleted and failed ones, including files being added
     */
    getActiveFileCount(): number {
        return this.files.filter((fileItem) => fileItem.status !== 'deleted' && fileItem.status !== 'error').length
            + this.pendingFileCount;
    }

    /**
     * Adds files to the batch of the total progress. A new batch starts when nothing is left to upload.
     */
    addToBatch(fileItem: FileItemInterface) {
        if(!this.hasUnfinishedUploads(fileItem)) {
            this.batchIds.clear();
        }
        this.batchIds.add(fileItem.id);
    }

    getTotalProgress() {
        const batchFiles = this.files.filter((fileItem) =>
            this.batchIds.has(fileItem.id) && fileItem.status !== 'deleted' && fileItem.status !== 'error'
        );

        let bytesTotal = 0;
        let bytesUploaded = 0;
        let speed = 0;
        let filesDone = 0;
        batchFiles.forEach((fileItem) => {
            const size = fileItem.size ?? 0;
            bytesTotal += size;
            if(fileItem.status === 'uploaded') {
                bytesUploaded += size;
                filesDone++;
            } else {
                bytesUploaded += Math.min(fileItem.uploadedBytes ?? fileItem.uploadOffset ?? 0, size);
            }
            if(fileItem.status === 'uploading' && fileItem.speed) {
                speed += fileItem.speed;
            }
        });

        return {
            filesTotal: batchFiles.length,
            filesDone,
            bytesTotal,
            bytesUploaded,
            percent: bytesTotal > 0 ? Math.min((bytesUploaded / bytesTotal) * 100, 100) : 0,
            speed: speed || undefined,
            eta: speed ? (bytesTotal - bytesUploaded) / speed : undefined,
            complete: batchFiles.length > 0 && filesDone === batchFiles.length,
        };
    }

    publishTotalProgress() {
        if(this.batchIds.size) {
            this.events.publish('totalProgress', this.getTotalProgress());
        }
    }

    /**
     * Pauses uploads when the connection is lost and continues them when it is back (option "pauseWhenOffline"),
     * and warns before leaving the page while uploads are unfinished (option "warnOnLeave").
     */
    registerWindowListeners() {
        this.listen(window, 'offline', () => {
            new UploadService(this).pauseAllForOffline();
        });
        this.listen(window, 'online', () => {
            new UploadService(this).resumeAfterOffline();
        });
        this.listen(window, 'beforeunload', (e: Event) => {
            if(this.options.warnOnLeave !== false && this.hasUnfinishedUploads()) {
                // Browsers show their own generic message
                e.preventDefault();
                (e as BeforeUnloadEvent).returnValue = '';
            }
        });
    }

    /**
     * Adds a listener to window or document that is removed by destroy()
     */
    // eslint-disable-next-line no-unused-vars
    listen(target: EventTarget, type: string, handler: (event: Event) => void) {
        target.addEventListener(type, handler);
        this.globalListeners.push({target, type, handler});
    }

    /**
     * Aborts all uploads and removes all listeners. Unfinished uploads of option "resumable" stay
     * in localStorage, so they can be continued after the next init().
     */
    destroy() {
        this.destroyed = true;
        this.files.forEach((fileItem) => this.abortUpload(fileItem));
        this.globalListeners.forEach(({target, type, handler}) => target.removeEventListener(type, handler));
        this.globalListeners = [];
        this.events.clear();
    }

    /**
     * Files that are uploading, queued or paused because the connection was lost.
     * Files paused by the user don't count: with option "resumable" they can be continued after a reload.
     */
    hasUnfinishedUploads(except?: FileItemInterface): boolean {
        return this.files.some((fileItem) => fileItem !== except && (
            fileItem.status === 'uploading'
            || fileItem.status === 'waiting'
            || (fileItem.status === 'paused' && fileItem.pausedReason === 'offline')
        ));
    }

    setUploadRequest(fileItem: FileItemInterface, request: XMLHttpRequest) {
        this.retryTimers.delete(fileItem.id);
        this.uploadRequests.set(fileItem.id, request);
    }

    setRetryTimer(fileItem: FileItemInterface, timer: number) {
        this.uploadRequests.delete(fileItem.id);
        this.retryTimers.set(fileItem.id, timer);
    }

    clearUpload(fileItem: FileItemInterface) {
        this.uploadRequests.delete(fileItem.id);
        this.retryTimers.delete(fileItem.id);
    }

    /**
     * Aborts the running request and any pending retry of a file
     */
    abortUpload(fileItem: FileItemInterface) {
        this.uploadRequests.get(fileItem.id)?.abort();
        const timer = this.retryTimers.get(fileItem.id);
        if(timer !== undefined) {
            window.clearTimeout(timer);
        }
        this.clearUpload(fileItem);
    }

    getCategorizedFiles() {
        return {
            uploaded: this.getFilesUploaded(),
            preloaded: this.getFilesPreloaded(),
            deleted: this.getFilesDeleted(),
            order: this.files
                .filter(f => f.status !== 'deleted')
                .map(f => ({ id: f.id, name: f.name, status: f.status })),
        };
    }

    getFilesDeleted() {
        return this.files.filter((item) => item.status === 'deleted');
    }

    getFilesPreloaded() {
        return this.files.filter((item) => item.status === 'preloaded');
    }

    getFilesUploaded() {
        return this.files.filter((item) => item.status === 'uploaded');
    }

    getFilesWaiting() {
        return this.files.filter((item) => item.status === 'waiting');
    }

    getFilesUploading() {
        return this.files.filter((item) => item.status === 'uploading');
    }

    reorderFiles(orderedIds: string[]) {
        const ordered: FileItemInterface[] = [];
        orderedIds.forEach(id => {
            const file = this.files.find(f => f.id === id);
            if (file) ordered.push(file);
        });
        this.files.forEach(file => {
            if (!orderedIds.includes(file.id)) ordered.push(file);
        });
        this.files = ordered;
        this.events.publish('filesReordered', this.files);
    }

    setComponent(key: string, component: FileListComponent | FileDropzoneComponent | FileDropzoneSmallComponent | Node) {
        // @ts-ignore
        this.components[key] = component;
    }

    setTranslations(translations: Object) {
        this.translations = translations
    }

    setOptions(options: HuplyOptionsInterface) {
        this.options = options;
    }
}

export default AppStore;
