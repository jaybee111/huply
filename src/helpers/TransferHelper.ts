import FileItemInterface from "../interfaces/FileItemInterface";
import AppStore from "../store/AppStore";
import {$t} from "./LangHelper";

/**
 * Measures upload speed and remaining time of a file from its progress over the last seconds.
 */

const WINDOW_MS = 5000;
const MIN_SPAN_MS = 500;

// Progress samples per file: [timestamp, uploaded bytes]
const samples = new WeakMap<FileItemInterface, Array<[number, number]>>();

function trackTransfer(fileItem: FileItemInterface, uploadedBytes: number) {
    const now = Date.now();
    const list = samples.get(fileItem) ?? [];
    list.push([now, uploadedBytes]);
    while(list.length > 2 && now - list[0][0] > WINDOW_MS) {
        list.shift();
    }
    samples.set(fileItem, list);

    fileItem.uploadedBytes = uploadedBytes;

    const [firstTime, firstBytes] = list[0];
    const span = now - firstTime;
    if(span >= MIN_SPAN_MS && uploadedBytes > firstBytes) {
        fileItem.speed = (uploadedBytes - firstBytes) / (span / 1000);
        fileItem.eta = fileItem.size ? Math.max(fileItem.size - uploadedBytes, 0) / fileItem.speed : undefined;
    }
}

/**
 * Called when an upload starts, pauses, fails or completes: old samples would distort the speed.
 */
function resetTransfer(fileItem: FileItemInterface, keepUploadedBytes = false) {
    samples.delete(fileItem);
    fileItem.speed = undefined;
    fileItem.eta = undefined;
    if(!keepUploadedBytes) {
        fileItem.uploadedBytes = undefined;
    }
}

function formatSpeed(bytesPerSecond: number, locale?: string): string {
    const mb = bytesPerSecond / 1024 / 1024;
    if(mb >= 1) {
        let formatted: string;
        try {
            formatted = mb.toLocaleString(locale, {minimumFractionDigits: 1, maximumFractionDigits: 1});
        } catch {
            formatted = mb.toFixed(1);
        }
        return `${formatted} MB/s`;
    }
    return `${Math.max(Math.round(bytesPerSecond / 1024), 1)} KB/s`;
}

function formatDuration(seconds: number): string {
    const total = Math.max(Math.ceil(seconds), 0);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (value: number) => String(value).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * "Uploading (45%) · 2,3 MB/s · 1:20 left"
 */
function getUploadingText(store: AppStore, fileItem: FileItemInterface): string {
    if(fileItem.resuming) {
        return $t('fileItemStatusResuming');
    }
    const parts = [$t('fileItemStatusUploading') + ' (' + (fileItem.uploadProcess ?? 0).toFixed(0) + '%)'];
    if(store.options.showTransferStats !== false && fileItem.speed) {
        parts.push(formatSpeed(fileItem.speed, store.options.lang));
        if(fileItem.eta !== undefined) {
            parts.push($t('timeRemaining', {time: formatDuration(fileItem.eta)}));
        }
    }
    return parts.join(' · ');
}

export {
    getUploadingText,
    trackTransfer,
    resetTransfer,
    formatSpeed,
    formatDuration,
};
