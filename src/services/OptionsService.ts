import HuplyOptionsInterface from "../interfaces/HuplyOptionsInterface";
import {isObject} from "../helpers/TypeHelper";

export default class OptionsService {
    private el: HTMLElement;

    constructor(el: HTMLElement) {
        this.el = el;
    }

    public parseOptions(options: HuplyOptionsInterface | undefined): HuplyOptionsInterface {

        // Set default options
        let defaultOptions: HuplyOptionsInterface = {
            multiple: false,
            maxConcurrentUploads: 3,
            maxFileSize: 5,
            lang: 'de',
            uploadUrl: '',
            deleteUrl: '',
            allowedFileTypes: ['.jpg', '.jpeg', '.png', '.pdf', '.zip', '.mp4'],
            dropzoneTheme: 'lg',
            sortable: false,
            fileListTheme: 'list',
            retryDelays: [1000, 3000, 10000],
            pauseWhenOffline: true,
            warnOnLeave: true,
            showTransferStats: true,
            showTotalProgress: true,
            paste: 'dropzone',
        };

        // Merge default options with individual options
        if(isObject(options)) {
            defaultOptions = {...defaultOptions, ...options};
        }

        // Check for data-attributes
        defaultOptions.multiple = this.el?.hasAttribute('multiple');

        const dropzoneTheme = this.el?.getAttribute('data-dropzone-theme');
        if(dropzoneTheme) {
            defaultOptions.dropzoneTheme = dropzoneTheme;
        }

        const maxConcurrentUploads = this.el?.getAttribute('data-max-concurrent-uploads');
        if(maxConcurrentUploads) {
            defaultOptions.maxConcurrentUploads = Number(maxConcurrentUploads);
        }

        const maxFileSize = this.el?.getAttribute('data-max-file-size');
        if(maxFileSize) {
            defaultOptions.maxFileSize = Number(maxFileSize);
        }

        const uploadUrl = this.el?.getAttribute('data-upload-url');
        if(uploadUrl) {
            defaultOptions.uploadUrl = uploadUrl;
        }

        const deleteUrl = this.el?.getAttribute('data-delete-url');
        if(deleteUrl) {
            defaultOptions.deleteUrl = deleteUrl;
        }

        const headers = this.el?.getAttribute('data-headers');
        if(headers) {
            defaultOptions.headers = JSON.parse(headers);
        }

        const preloadedFiles = this.el?.getAttribute('data-preloaded-files');
        if(preloadedFiles) {
            try {
                const decodedFiles = atob(preloadedFiles);
                defaultOptions.preloadedFiles = JSON.parse(decodedFiles);
            } catch {
                defaultOptions.preloadedFiles = [];
            }
        }

        const lang = this.el?.getAttribute('data-lang');
        if(lang) {
            defaultOptions.lang = lang;
        }

        const translations = this.el?.getAttribute('data-translations');
        if(translations) {
            defaultOptions.translations = JSON.parse(translations);
        }

        const allowedFileTypes = this.el?.getAttribute('accept');
        if(allowedFileTypes) {
            defaultOptions.allowedFileTypes = allowedFileTypes.split(',');
        }

        const chunkSize = this.el?.getAttribute('data-chunk-size');
        if(chunkSize) {
            defaultOptions.chunkSize = Number(chunkSize);
        }

        const maxFiles = this.el?.getAttribute('data-max-files');
        if(maxFiles) {
            defaultOptions.maxFiles = Number(maxFiles);
        }

        if(this.el?.hasAttribute('data-show-transfer-stats')) {
            defaultOptions.showTransferStats = this.el.getAttribute('data-show-transfer-stats') !== 'false';
        }

        if(this.el?.hasAttribute('data-show-total-progress')) {
            defaultOptions.showTotalProgress = this.el.getAttribute('data-show-total-progress') !== 'false';
        }

        const paste = this.el?.getAttribute('data-paste');
        if(paste !== null && paste !== undefined) {
            defaultOptions.paste = paste === 'document' ? 'document' : (paste === 'false' ? false : 'dropzone');
        }

        const retries = this.el?.getAttribute('data-retries');
        if(retries) {
            defaultOptions.retries = Number(retries);
        }

        if(this.el?.hasAttribute('data-pause-when-offline')) {
            defaultOptions.pauseWhenOffline = this.el.getAttribute('data-pause-when-offline') !== 'false';
        }

        if(this.el?.hasAttribute('data-warn-on-leave')) {
            defaultOptions.warnOnLeave = this.el.getAttribute('data-warn-on-leave') !== 'false';
        }

        const retryDelays = this.el?.getAttribute('data-retry-delays');
        if(retryDelays !== null && retryDelays !== undefined) {
            defaultOptions.retryDelays = retryDelays.split(',')
                .map((value) => Number(value.trim()))
                .filter((value) => !isNaN(value) && value >= 0);
        }

        if(this.el?.hasAttribute('data-resumable')) {
            defaultOptions.resumable = this.el.getAttribute('data-resumable') !== 'false';
        }

        const statusUrl = this.el?.getAttribute('data-status-url');
        if(statusUrl) {
            defaultOptions.statusUrl = statusUrl;
        }

        if(this.el?.hasAttribute('data-remove-gps-data')) {
            defaultOptions.removeGpsData = this.el.getAttribute('data-remove-gps-data') !== 'false';
        }

        if(this.el?.hasAttribute('data-checksum')) {
            defaultOptions.checksum = this.el.getAttribute('data-checksum') !== 'false';
        }

        if(this.el?.hasAttribute('data-sortable')) {
            defaultOptions.sortable = this.el.getAttribute('data-sortable') !== 'false';
        }

        const fileListTheme = this.el?.getAttribute('data-file-list-theme');
        if (fileListTheme) {
            defaultOptions.fileListTheme = fileListTheme as 'list' | 'gallery';
        }

        return defaultOptions;
    }

    public validateOptions(options: HuplyOptionsInterface) {
        // Check for uploadUrl existence
        if(!options.uploadUrl || options.uploadUrl.length === 0) {
            throw new Error('Option "uploadUrl" not set');
        }

        // Check for deleteUrl existence
        if(!options.deleteUrl || options.deleteUrl.length === 0) {
            throw new Error('Option "deleteUrl" not set');
        }
    }
}
