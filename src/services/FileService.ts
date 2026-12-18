import FileItemInterface from "../interfaces/FileItemInterface";
import {generateUniqueId} from "../helpers/OutputHelper";
import AppStore from "../store/AppStore";
import HttpRequestService from "./HttpRequestService";
import PreloadedFileItemInterface from "../interfaces/PreloadedFileItemInterface";
import FileValidationService from "./FileValidationService";
import UploadService from "./UploadService";
import {$t} from "../helpers/LangHelper";
import {folderFiles} from "../helpers/DropHelper";

export default class FileService {

    private store: AppStore;

    constructor(store: AppStore) {
        this.store = store;
    }

    /**
     * Adds selected, dropped or pasted files: validates them (file type, size, option "maxFiles"),
     * adds them to the list in the given order and starts the upload.
     */
    addFiles(files: File[]): Promise<FileItemInterface[]> {
        // Without "multiple" only one file is kept
        const selectedFiles = this.store.options.multiple ? files : files.slice(0, 1);
        if(!selectedFiles.length) {
            return Promise.resolve([]);
        }

        const validationService = new FileValidationService(this.store);
        const maxFiles = this.store.options.multiple ? this.store.options.maxFiles : undefined;
        let activeCount = this.store.getActiveFileCount();

        // Validate synchronously, so files added at the same time can't exceed "maxFiles" together
        const validated = selectedFiles.map((file) => {
            const errors = validationService.isValidFile(file).map((error) => error.msg);
            if(!errors.length && maxFiles && activeCount >= maxFiles) {
                errors.push($t('fileItemStatusErrorMaxFiles', {maxFiles}));
            }
            if(!errors.length) {
                activeCount++;
            }
            return {file, errors};
        });

        // Invalid files from dropped folders are summarized in one notice instead of one error row each
        const skipped = validated.filter((item) => item.errors.length && folderFiles.has(item.file));
        const toAdd = validated.filter((item) => !skipped.includes(item));
        if(skipped.length) {
            this.store.events.publish('filesSkipped', skipped.map((item) => ({
                name: item.file.webkitRelativePath || item.file.name,
                message: item.errors.join(', '),
            })));
        }

        const acceptedCount = toAdd.filter((item) => !item.errors.length).length;
        this.store.pendingFileCount += acceptedCount;

        return Promise.all(toAdd.map((item) => this.generateFileItemFromFile(item.file))).then((fileItems) => {
            this.store.pendingFileCount -= acceptedCount;

            fileItems.forEach((fileItem, index) => {
                this.store.addFileItem(fileItem);

                const errors = toAdd[index].errors;
                if(errors.length) {
                    fileItem.status = 'error';
                    fileItem.statusMsg = errors.join(', ');
                    fileItem.error = {reason: 'validation', message: fileItem.statusMsg};
                    this.store.updateFileItem(fileItem);
                    this.store.events.publish('uploadError', fileItem);
                } else {
                    this.store.addToBatch(fileItem);
                }
            });

            new UploadService(this.store).upload();
            return fileItems;
        });
    }

    generateFileItemFromFile(file: File): Promise<FileItemInterface> {
        return new Promise<FileItemInterface>((resolve) => {
            let fileItem: FileItemInterface = {
                id: generateUniqueId(),
                name: file.name,
                size: file.size ?? 0,
                sizeMb: file.size ? (file.size / 1024 / 1024) : 0,
                sizeKb: file.size ? Number((file.size / 1024).toFixed(0)) : 0,
                status: 'waiting',
                uploadProcess: 0,
                data: file,
            }

            // Get data url of image
            if (
                this.checkIfIsImage(file.name)
                && fileItem.size
                && fileItem.size <= this.store.maxSizeImageView
            ) {
                this.getDataUrlFromFile(file).then((dataUrl) => {
                    fileItem.url = dataUrl;
                    resolve(fileItem);
                });
            } else  {
                resolve(fileItem);
            }
        });
    }

    generateFileItemFromPreloaded(file: PreloadedFileItemInterface): Promise<FileItemInterface> {
        return new Promise<FileItemInterface>((resolve) => {
            let fileItem: FileItemInterface = {
                id: generateUniqueId(),
                name: file.name,
                size: file.size ?? 0,
                sizeMb: file.size ? (file.size / 1024 / 1024) : 0,
                sizeKb: file.size ? Number((file.size / 1024).toFixed(0)) : 0,
                uploadProcess: 0,
                status: 'preloaded'
            }

            // Get data url of image
            if (
                this.checkIfIsImage(file.name)
                && fileItem.size
                && fileItem.size <= this.store.maxSizeImageView
                && file.url
            ) {
                this.getBlobFromUrl(file.url).then((blob) => {
                    this.getDataUrlFromFile(blob).then((dataUrl) => {
                        fileItem.url = dataUrl;
                        resolve(fileItem);
                    });
                }).catch(() => {
                    resolve(fileItem);
                });
            } else  {
                resolve(fileItem);
            }
        });
    }

    getDataUrlFromFile(file: File | Blob): Promise<string> {
        return new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.readAsDataURL(file);

            reader.addEventListener("load", function () {
                // @ts-ignore
                resolve(reader.result);
            }, false);
        });
    }

    getBlobFromUrl(url: string): Promise<Blob> {

        return new Promise<Blob>((resolve, reject) => {
            const request = new HttpRequestService(this.store).request('GET', url);
            request.responseType = 'blob';
            request.send();
            request.addEventListener('load', () => {
                if (request.status === 200) {
                    resolve(request.response);
                } else {
                    reject(false);
                }
            });
        });
    }

    checkIfIsImage(filename: string): boolean {
        const splittedFilename = filename.split('.');
        const imgExt = this.store.imgExt;

        return imgExt.includes('.'+splittedFilename[splittedFilename.length - 1]);
    }
}
