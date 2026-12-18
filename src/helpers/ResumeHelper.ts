/**
 * Persists the upload id of chunked uploads in localStorage (option "resumable"),
 * so an upload can be continued after a page reload when the same file is selected again.
 */

const STORAGE_PREFIX = 'huply-upload:';

// Entries older than this are ignored and removed. Backends should keep partial uploads at least this long.
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface StoredUpload {
    uploadId: string,
    createdAt: number,
}

function getStorageKey(file: File, uploadUrl: string): string {
    return STORAGE_PREFIX + [uploadUrl, file.name, file.size, file.lastModified].join('|');
}

function readEntry(key: string): StoredUpload | null {
    try {
        const raw = window.localStorage.getItem(key);
        if(!raw) {
            return null;
        }
        const entry = JSON.parse(raw);
        if(typeof entry?.uploadId !== 'string' || typeof entry?.createdAt !== 'number') {
            return null;
        }
        return entry;
    } catch {
        return null;
    }
}

function removeExpiredUploadIds() {
    try {
        for(let i = window.localStorage.length - 1; i >= 0; i--) {
            const key = window.localStorage.key(i);
            if(key?.startsWith(STORAGE_PREFIX)) {
                const entry = readEntry(key);
                if(!entry || Date.now() - entry.createdAt > MAX_AGE_MS) {
                    window.localStorage.removeItem(key);
                }
            }
        }
    } catch {
        // localStorage unavailable (e.g. disabled by privacy settings)
    }
}

function getStoredUploadId(file: File, uploadUrl: string): string | null {
    const entry = readEntry(getStorageKey(file, uploadUrl));
    if(!entry || Date.now() - entry.createdAt > MAX_AGE_MS) {
        return null;
    }
    return entry.uploadId;
}

function storeUploadId(file: File, uploadUrl: string, uploadId: string) {
    removeExpiredUploadIds();
    try {
        const entry: StoredUpload = {uploadId, createdAt: Date.now()};
        window.localStorage.setItem(getStorageKey(file, uploadUrl), JSON.stringify(entry));
    } catch {
        // localStorage unavailable or full: upload works, but can't be resumed after a reload
    }
}

/**
 * Removes the entry, if it still belongs to the given upload id
 */
function removeStoredUploadId(file: File, uploadUrl: string, uploadId: string) {
    const key = getStorageKey(file, uploadUrl);
    if(readEntry(key)?.uploadId !== uploadId) {
        return;
    }
    try {
        window.localStorage.removeItem(key);
    } catch {
        // localStorage unavailable
    }
}

export {
    getStoredUploadId,
    storeUploadId,
    removeStoredUploadId,
};
