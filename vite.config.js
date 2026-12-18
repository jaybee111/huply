import { defineConfig } from 'vite';
import eslintPlugin from 'vite-plugin-eslint2';
import { resolve } from 'path'
// import { peerDependencies, dependencies } from './package.json'

import { createHash } from 'crypto';

/**
 * Minimal multipart/form-data parser for the mock backend.
 * Returns { fields: { name: string }, file: { filename, data: Buffer } | null }
 */
function parseMultipart(body, contentType) {
    const boundaryMatch = (contentType ?? '').match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    const result = { fields: {}, file: null };
    if (!boundaryMatch) return result;

    const delimiter = Buffer.from('--' + (boundaryMatch[1] ?? boundaryMatch[2]));
    let pos = body.indexOf(delimiter);
    while (pos !== -1) {
        const partStart = pos + delimiter.length + 2; // skip CRLF
        const next = body.indexOf(delimiter, partStart);
        if (next === -1) break;
        const part = body.subarray(partStart, next - 2); // strip trailing CRLF
        const headerEnd = part.indexOf('\r\n\r\n');
        if (headerEnd !== -1) {
            const headers = part.subarray(0, headerEnd).toString('utf8');
            const content = part.subarray(headerEnd + 4);
            const name = headers.match(/name="([^"]*)"/i)?.[1];
            const filename = headers.match(/filename="([^"]*)"/i)?.[1];
            if (filename !== undefined) {
                result.file = { filename, data: content };
            } else if (name) {
                result.fields[name] = content.toString('utf8');
            }
        }
        pos = next;
    }
    return result;
}

/**
 * Mock backend for the demo page (npm run dev) and the e2e tests.
 *
 * Query parameters of the upload url:
 *   delay=<ms>        answer after <ms> (slow connection)
 *   fail_rate=<0..1>  random 500 before anything is stored
 *   lost_rate=<0..1>  random: chunk stored, but answered with 500 (lost response)
 *   legacy=1          answer like a backend without offset check (huply 0.x)
 *   fail_first=<n>    the first <n> requests of a file fail with 500 (deterministic)
 *   lose_at=<offset>  the chunk starting at <offset> is stored, but answered with 500, once per upload
 *   corrupt_at=<off>  the chunk starting at <off> is answered with 460 (checksum mismatch), once per upload
 * Form fields: reject=422 / reject=500 answers with an error message.
 *
 * Debug endpoints for tests:
 *   GET /api/mock-upload/__debug/files/<filename>    → { size, sha256, fields, headers, base64 } of the stored file
 *   GET /api/mock-upload/__debug/requests/<filename> → [{ contentRange, fields, status }] of all upload requests
 */
function mockBackendPlugin() {
    const uploadedFiles = new Set();
    // upload_id -> { offset, total, filename, buffers } for chunked uploads
    const chunkedUploads = new Map();
    // filename -> { size, sha256, fields, headers } of completed uploads
    const storedFiles = new Map();
    // deterministic failures: key -> count
    const requestCounts = new Map();
    const firedOnce = new Set();
    // original filename -> upload requests
    const requestLog = new Map();

    const uniqueFilename = (filename) => {
        if (!uploadedFiles.has(filename)) return filename;
        const dot = filename.lastIndexOf('.');
        const rand = Math.random().toString(36).slice(2, 8);
        return dot !== -1
            ? filename.slice(0, dot) + '-' + rand + filename.slice(dot)
            : filename + '-' + rand;
    };

    const store = (filename, data, fields, headers) => {
        uploadedFiles.add(filename);
        storedFiles.set(filename, {
            size: data.length,
            sha256: createHash('sha256').update(data).digest('hex'),
            fields,
            // Small files only: lets tests check the stored bytes
            base64: data.length <= 1024 * 1024 ? data.toString('base64') : undefined,
            headers: Object.fromEntries(Object.entries(headers).filter(([key]) => key.startsWith('x-'))),
        });
    };

    const sendNow = (res, status, payload) => {
        res.setHeader('Content-Type', 'application/json');
        res.statusCode = status;
        res.end(JSON.stringify(payload));
    };

    return {
        name: 'mock-backend',
        configureServer(server) {
            server.middlewares.use('/api/mock-upload', (req, res) => {
                if (req.method === 'GET' && req.url.startsWith('/__debug/requests/')) {
                    const filename = decodeURIComponent(req.url.slice('/__debug/requests/'.length).split('?')[0]);
                    sendNow(res, 200, requestLog.get(filename) ?? []);
                } else if (req.method === 'GET' && req.url.startsWith('/__debug/files/')) {
                    const filename = decodeURIComponent(req.url.slice('/__debug/files/'.length).split('?')[0]);
                    const file = storedFiles.get(filename);
                    sendNow(res, file ? 200 : 404, file ?? { error: 'unknown file' });
                } else if (req.method === 'GET' && req.url.startsWith('/status/')) {
                    // statusUrl: offset of an unfinished (or finished) chunked upload
                    const uploadId = decodeURIComponent(req.url.slice('/status/'.length).split('?')[0]);
                    const state = chunkedUploads.get(uploadId);
                    console.log(`[mock] status ${uploadId} → ${state ? state.offset + '/' + state.total : 'unknown'}`);
                    if (!state) {
                        sendNow(res, 404, { error: 'unknown upload' });
                        return;
                    }
                    sendNow(res, 200, state.filename ? { offset: state.offset, filename: state.filename } : { offset: state.offset });
                } else if (req.method === 'POST') {
                    let send = sendNow;
                    const bodyChunks = [];
                    req.on('data', (chunk) => bodyChunks.push(chunk));
                    req.on('end', () => {
                        const url = new URL(req.url, 'http://localhost');
                        const param = (name) => url.searchParams.get(name);
                        const delay = parseInt(param('delay') ?? '0');
                        if (delay > 0) {
                            send = (...args) => setTimeout(() => sendNow(...args), delay);
                        }
                        if (parseFloat(param('fail_rate') ?? '0') > Math.random()) {
                            send(res, 500, { error: 'simulated failure' });
                            return;
                        }

                        const { fields, file } = parseMultipart(Buffer.concat(bodyChunks), req.headers['content-type']);
                        if (!file) {
                            send(res, 422, { error: 'file missing' });
                            return;
                        }

                        const logEntry = { contentRange: req.headers['content-range'] ?? null, fields, status: null };
                        requestLog.set(file.filename, [...(requestLog.get(file.filename) ?? []), logEntry]);
                        const sendLogged = send;
                        send = (res, status, payload) => {
                            logEntry.status = status;
                            sendLogged(res, status, payload);
                        };

                        const key = fields.upload_id ?? file.filename;
                        const count = (requestCounts.get(key) ?? 0) + 1;
                        requestCounts.set(key, count);
                        if (count <= parseInt(param('fail_first') ?? '0')) {
                            send(res, 500, { error: 'simulated failure (fail_first)' });
                            return;
                        }

                        if (fields.reject === '422') {
                            send(res, 422, { message: `Die Datei "${file.filename}" wurde vom Server abgelehnt.` });
                            return;
                        }
                        if (fields.reject === '500') {
                            send(res, 500, { message: 'SQLSTATE[HY000]: internal details that must not be shown' });
                            return;
                        }

                        if (fields.checksum) {
                            const actual = createHash('sha256').update(file.data).digest('hex');
                            if (actual !== fields.checksum) {
                                console.log(`[mock] checksum mismatch for ${file.filename}`);
                                send(res, 460, { error: 'checksum mismatch' });
                                return;
                            }
                        }

                        const contentRange = req.headers['content-range'];
                        if (!contentRange) {
                            const filename = uniqueFilename(file.filename);
                            console.log(`[mock] regular upload → ${filename}${fields.checksum ? ' (checksum ok)' : ''}`);
                            store(filename, file.data, fields, req.headers);
                            send(res, 200, { filename });
                            return;
                        }

                        // Content-Range: bytes <first>-<last>/<total> (last byte inclusive)
                        const match = contentRange.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
                        const uploadId = fields.upload_id;
                        if (!match || !uploadId) {
                            send(res, 422, { error: 'invalid chunk request' });
                            return;
                        }
                        const start = parseInt(match[1]);
                        const last = parseInt(match[2]);
                        const total = parseInt(match[3]);
                        if (last - start + 1 !== file.data.length) {
                            send(res, 422, { error: `Content-Range ${contentRange} does not match the chunk size ${file.data.length}` });
                            return;
                        }

                        const once = (name) => {
                            const onceKey = `${name}:${uploadId}:${start}`;
                            if (param(name) === String(start) && !firedOnce.has(onceKey)) {
                                firedOnce.add(onceKey);
                                return true;
                            }
                            return false;
                        };
                        if (once('corrupt_at')) {
                            send(res, 460, { error: 'simulated checksum mismatch' });
                            return;
                        }

                        const state = chunkedUploads.get(uploadId) ?? { offset: 0, total, filename: null, buffers: [] };
                        if (state.offset >= total) {
                            // Already complete (e.g. response of the last chunk got lost)
                            send(res, 200, { offset: state.offset, filename: state.filename });
                            return;
                        }
                        if (start !== state.offset) {
                            console.log(`[mock] ${uploadId}: offset mismatch (got ${start}, expected ${state.offset}) → 409`);
                            send(res, 409, { offset: state.offset });
                            return;
                        }
                        if (state.offset + file.data.length > total) {
                            send(res, 422, { error: 'chunk exceeds file size' });
                            return;
                        }

                        state.offset += file.data.length;
                        state.buffers.push(file.data);
                        if (state.offset === total) {
                            state.filename = uniqueFilename(file.filename);
                            store(state.filename, Buffer.concat(state.buffers), fields, req.headers);
                            state.buffers = [];
                        }
                        chunkedUploads.set(uploadId, state);
                        console.log(`[mock] ${uploadId}: chunk ${contentRange} stored → offset ${state.offset}/${total}${state.filename ? ' (final)' : ''}`);

                        if (once('lose_at') || parseFloat(param('lost_rate') ?? '0') > Math.random()) {
                            console.log(`[mock] ${uploadId}: simulating lost response`);
                            send(res, 500, { error: 'simulated lost response' });
                            return;
                        }

                        if (param('legacy') === '1') {
                            send(res, 200, { filename: state.filename ?? file.filename });
                            return;
                        }

                        send(res, 200, state.filename
                            ? { offset: state.offset, filename: state.filename }
                            : { offset: state.offset });
                    });
                } else if (req.method === 'DELETE') {
                    sendNow(res, 200, { success: true });
                } else {
                    res.statusCode = 405;
                    res.end();
                }
            });
        }
    };
}

export default defineConfig({
    plugins: [mockBackendPlugin(), eslintPlugin({ cache: false })],
    build: {
        lib: {
            entry: resolve(__dirname, 'src/main.ts'),
            // for UMD name: 'GlobalName'
            formats: ['es', 'cjs'],
            // .cjs: with "type": "module" Node would read a .js file as ES module
            fileName: (format) => format === 'cjs' ? 'huply.cjs' : 'huply.es.js',
        },
        /*
        rollupOptions: {
            external: [...Object.keys(peerDependencies), ...Object.keys(dependencies)]
        },
        */
        sourcemap: true,
    }
});
