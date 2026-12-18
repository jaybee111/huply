/**
 * Reads files from a drop or paste, including the content of dropped folders.
 */

// Minimal types of the File and Directory Entries API (webkitGetAsEntry).
// The base no-unused-vars rule reports parameter names of function types, so it is disabled for them.
/* eslint-disable no-unused-vars */
interface FsEntry {
    isFile: boolean,
    isDirectory: boolean,
    name: string,
}
interface FsFileEntry extends FsEntry {
    file(success: (file: File) => void, error?: (err: unknown) => void): void,
}
interface FsDirectoryEntry extends FsEntry {
    createReader(): { readEntries(success: (entries: FsEntry[]) => void, error?: (err: unknown) => void): void },
}
/* eslint-enable no-unused-vars */

/**
 * Files that were read from a dropped folder. Invalid ones are summarized instead of listed one by one.
 */
const folderFiles = new WeakSet<File>();

function readFileEntry(entry: FsFileEntry, isTopLevel: boolean): Promise<File[]> {
    return new Promise((resolve) => {
        entry.file((file) => {
            if(!isTopLevel) {
                folderFiles.add(file);
            }
            resolve([file]);
        }, () => resolve([]));
    });
}

function readDirectoryEntries(entry: FsDirectoryEntry): Promise<FsEntry[]> {
    const reader = entry.createReader();
    const all: FsEntry[] = [];

    // readEntries returns the entries in batches (Chrome: max. 100), so read until it returns none
    return new Promise((resolve) => {
        const readBatch = () => {
            reader.readEntries((entries) => {
                if(!entries.length) {
                    resolve(all);
                    return;
                }
                all.push(...entries);
                readBatch();
            }, () => resolve(all));
        };
        readBatch();
    });
}

async function readEntry(entry: FsEntry, isTopLevel: boolean): Promise<File[]> {
    // Skip hidden files inside folders (e.g. .DS_Store)
    if(!isTopLevel && entry.name.startsWith('.')) {
        return [];
    }
    if(entry.isFile) {
        return readFileEntry(entry as FsFileEntry, isTopLevel);
    }
    if(entry.isDirectory) {
        const children = await readDirectoryEntries(entry as FsDirectoryEntry);
        const files: File[] = [];
        for(const child of children) {
            files.push(...await readEntry(child, false));
        }
        return files;
    }
    return [];
}

/**
 * Files of a drop event. Dropped folders are read recursively.
 */
async function getFilesFromDataTransfer(dataTransfer: DataTransfer): Promise<File[]> {
    const items = Array.from(dataTransfer.items ?? []).filter((item) => item.kind === 'file');
    if(!items.length) {
        return Array.from(dataTransfer.files ?? []);
    }

    // Entries and files must be read synchronously: the DataTransfer is emptied after the event
    const entries = items.map((item) => typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() as FsEntry | null : null);
    const plainFiles = items.map((item) => item.getAsFile());

    const files: File[] = [];
    for(let i = 0; i < items.length; i++) {
        const entry = entries[i];
        if(entry) {
            files.push(...await readEntry(entry, true));
        } else if(plainFiles[i]) {
            files.push(plainFiles[i] as File);
        }
    }
    return files;
}

/**
 * Files of a paste event. Pasted images get a unique name, because browsers call all of them "image.png".
 */
function getFilesFromClipboard(clipboardData: DataTransfer | null): File[] {
    if(!clipboardData) {
        return [];
    }
    const files = Array.from(clipboardData.files ?? []);
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, '0');
    // Local time, e.g. 20261218-145821
    const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

    return files.map((file, index) => {
        const match = file.name.match(/^image\.(\w+)$/i);
        if(!match) {
            return file;
        }
        const suffix = files.length > 1 ? `-${index + 1}` : '';
        return new File([file], `paste-${timestamp}${suffix}.${match[1].toLowerCase()}`, {type: file.type, lastModified: file.lastModified});
    });
}

export {
    folderFiles,
    getFilesFromDataTransfer,
    getFilesFromClipboard,
};
