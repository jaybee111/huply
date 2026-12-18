import PreloadedFileItemInterface from "./PreloadedFileItemInterface";
import FileItemInterface from "./FileItemInterface";

/**
 * Additional form fields and headers for all requests of one file, set in the "beforeUpload" hook
 */
interface UploadRequestExtras {
    fields: Record<string, string>,
    headers: Record<string, string>,
}

/* eslint-disable no-unused-vars */
type BeforeUploadHook = (fileItem: FileItemInterface, request: UploadRequestExtras) => boolean | void | Promise<boolean | void>;
type TransformFileHook = (file: File, fileItem: FileItemInterface) => File | Blob | Promise<File | Blob>;
/* eslint-enable no-unused-vars */

interface HuplyOptionsInterface {
    multiple?: boolean,
    dropzoneTheme: string,
    maxConcurrentUploads?: number,
    maxFileSize?: number,
    maxFiles?: number,
    uploadUrl: string,
    deleteUrl?: string,
    headers?: object,
    withCredentials?: boolean,
    preloadedFiles?: PreloadedFileItemInterface[],
    lang?: string,
    translations?: object,
    allowedFileTypes: Array<string>,
    chunkSize?: number,
    chunkMinSize?: number,
    chunkRetries?: number,
    retries?: number,
    retryDelays?: number[],
    pauseWhenOffline?: boolean,
    warnOnLeave?: boolean,
    showTransferStats?: boolean,
    showTotalProgress?: boolean,
    paste?: 'dropzone' | 'document' | false,
    removeGpsData?: boolean,
    beforeUpload?: BeforeUploadHook,
    transformFile?: TransformFileHook,
    checksum?: boolean,
    resumable?: boolean,
    statusUrl?: string,
    sortable?: boolean,
    fileListTheme?: 'list' | 'gallery',
}

export default HuplyOptionsInterface;
export type {UploadRequestExtras, BeforeUploadHook, TransformFileHook};
