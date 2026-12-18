# Changelog

## 1.0.1 (2026-12-18)

### Fixes
- `require('huply')` and the `main` entry pointed to `dist/huply.umd.js`, which isn't built (also in 0.x). The CommonJS build is now `dist/huply.cjs`.

### Development
- `npm run check:package` loads all entry points of `package.json` before every release.
- GitHub Actions updated to versions running on Node 24.

## 1.0.0 (2026-12-18)

Breaking changes in the upload protocol: update the backend together with huply. See [Upgrading from 0.x to 1.0](README.md#upgrading-from-0x-to-10).

### Upload protocol
- `Content-Range` is standard-compliant (last byte inclusive), chunks are exactly `chunkSize` MB.
- Chunked uploads send an `upload_id` and follow the backend's `offset`; `409 { offset }` for chunks at a wrong offset. Retries can no longer store a chunk twice.
- Optional SHA-256 checksums per chunk or file (`checksum`, status `460` on mismatch); incremental hashing for files over 32 MB.
- Error messages of `4xx` responses (`{ "message": "..." }`) are shown at the file.

### New features
- Pause and resume, also after a page reload (`resumable`, `statusUrl`).
- Automatic pause while offline (`pauseWhenOffline`), warning before leaving the page (`warnOnLeave`).
- Retries with delays for all uploads (`retries`, `retryDelays`), retry button for failed files.
- Upload speed and remaining time (`showTransferStats`), total progress (`showTotalProgress`).
- Paste from the clipboard (`paste`), drop folders, keyboard support for the dropzone.
- `maxFiles` (with locked dropzone when reached), summary of skipped files from folders.
- Remove GPS data from JPEGs without re-encoding (`removeGpsData`).
- Hooks `beforeUpload` and `transformFile`.
- Events `uploadProgress`, `uploadPaused`, `uploadResumed`, `uploadError`, `totalProgress`, `filesSkipped`.
- `destroy()` for single-page apps.

### Changes
- `maxConcurrentUploads` is applied (default `3`).
- `filesUploaded` fires only when nothing is uploading, queued or paused.
- The file input is cleared after a selection; files are added in the selected order.
- Single-file mode uses only the first of several dropped files.

### Development
- E2E tests with Playwright (`npm test`), run before every release (`preversion` and publish workflow).
- Mock backend: deterministic failures (`fail_first`, `lose_at`, `corrupt_at`, `legacy`) and debug endpoints.
- Dependencies updated (0 known vulnerabilities, TypeScript 5.9); GitHub release via `gh` instead of an archived action.

### Fixes
- Security: file names and backend messages were inserted as HTML in the single-file dropzone (XSS, e.g. via `preloadedFiles`).
- Empty files with chunked uploads stayed in "uploading" forever.
- No "Uncaught (in promise)" errors for failed or aborted single-request uploads.
- Laravel example: chunked uploads failed from the second chunk on (`mimes` rule), the size limit was taken from the client, chunks were appended by rewriting the whole file.
