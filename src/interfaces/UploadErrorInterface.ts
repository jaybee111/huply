/**
 * Why a file could not be uploaded (fileItem.error, event "uploadError")
 *
 * - validation: file type, file size or "maxFiles"
 * - rejected:   the "beforeUpload" hook returned false or threw an error
 * - transform:  the "transformFile" hook failed
 * - network:    no connection to the backend (after all retries)
 * - checksum:   the backend reported a checksum mismatch (460, after all retries)
 * - http:       the backend answered with an error status
 * - read:       the file could not be read (e.g. deleted or changed on disk after it was selected)
 */
interface UploadErrorInterface {
    reason: 'validation' | 'rejected' | 'transform' | 'network' | 'checksum' | 'http' | 'read',
    // HTTP status, for reason "http" and "checksum"
    status?: number,
    // Message for the user: from the hook, the validation or a 4xx response of the backend ({ "message": "..." })
    message?: string,
}

export default UploadErrorInterface;
