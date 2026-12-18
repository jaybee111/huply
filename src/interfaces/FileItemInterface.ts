import UploadErrorInterface from "./UploadErrorInterface";

interface FileItemInterface {
    id: string,
    name: string,
    size?: number,
    sizeMb: number,
    sizeKb: number,
    status: string,
    statusMsg?: string,
    deleteUrl?: string,
    uploadProcess?: number,
    url?: string,
    data?: File,
    dataChunked?: [],
    // Chunked uploads
    chunked?: boolean,
    uploadId?: string,
    uploadOffset?: number,
    pausedReason?: 'user' | 'offline',
    // Upload failed (not a validation error): can be retried
    retryable?: boolean,
    error?: UploadErrorInterface,
    // The file was replaced by the "transformFile" hook
    transformed?: boolean,
    // The backend is asked for the offset of a resumed upload (option "statusUrl")
    resuming?: boolean,
    // Transfer stats while uploading
    uploadedBytes?: number,
    speed?: number,
    eta?: number
}

export default FileItemInterface;
