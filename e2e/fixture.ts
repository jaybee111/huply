/**
 * Test page for the e2e tests: tests call window.startHuply(options, attributes)
 * and read the published events from window.huplyEvents.
 */
import Huply from '../src/main';

const EVENTS = ['fileAdded', 'fileUploaded', 'filesUploaded', 'fileDeleted', 'filesReordered', 'totalProgress',
    'uploadProgress', 'uploadPaused', 'uploadResumed', 'uploadError', 'filesSkipped'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const w = window as any;
w.huplyEvents = [];

const serialize = (data: unknown) => {
    try {
        return JSON.parse(JSON.stringify(data ?? null, (key, value) => value instanceof Blob ? undefined : value));
    } catch {
        return null;
    }
};

w.startHuply = (options: Record<string, unknown> = {}, attributes: Record<string, string> = {}) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.name = 'files';
    if(options.multiple !== false) {
        input.setAttribute('multiple', '');
    }
    Object.entries(attributes).forEach(([key, value]) => input.setAttribute(key, value));
    document.getElementById('app')?.appendChild(input);

    const huply = new Huply(input, {
        lang: 'en',
        uploadUrl: '/api/mock-upload',
        deleteUrl: '/api/mock-upload/{{filename}}',
        allowedFileTypes: ['.bin', '.txt', '.jpg', '.png'],
        maxFileSize: 50,
        ...options,
    }).init();
    EVENTS.forEach((name) => huply.on(name, (data: unknown) => w.huplyEvents.push({name, data: serialize(data)})));
    w.huply = huply;
};
