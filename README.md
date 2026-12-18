# Huply
A dependency-free file uploader

## Table of contents

- [Installation](#installation)
- [Usage](#usage)
- [Configuration](#configuration)
- [Translation](#translation)
- [Events](#events)
- [Methods](#methods)
- [Backends](#backends)
- [Development](#development)
- [Upgrading from 0.x to 1.0](#upgrading-from-0x-to-10)
- [License](#license)

## Installation

### Installation via npm
Recommended step for projects with integrated module bundler (e.g. Webpack) or task-runner (e.g. Gulp).
1. ``npm install huply --save``
2. Integrate it via the import statement ``import Huply from 'huply'``
3. Import ``[PATH_TO_NODE_MODULES]/huply/dist/style.css`` to your stylesheets / workflow

## Usage

1. Add ``lang`` - Attribute to html-Tag. Otherwise english or the defined fallback language is used as default language.
   ``<html lang="en">``

2. Add input field

````
 <input
   type="file"
   accept=".jpeg,.jpg,.png"
   multiple
   class="huply-test"
 />
````

3. Execute init-function:

````
const el = document.querySelector('.huply-test');
new Huply(el).init();
````

Files can be selected via the dropzone (click, or Enter / Space when focused), dropped onto it, or pasted (see [paste](#paste)). Dropped folders are read including subfolders; hidden files like `.DS_Store` are skipped.

## Configuration

Every Huply-Instance can be modified by parameters:

| Parameter            | Required | Type                         |
|----------------------|----------|------------------------------|
| dropzoneTheme        | false    | string                       |
| maxConcurrentUploads | false    | number                       |
| maxFileSize          | false    | number                       |
| maxFiles             | false    | number                       |
| uploadUrl            | true     | string                       |
| deleteUrl            | true     | string                       |
| headers              | false    | object                       |
| withCredentials      | false    | boolean                      |
| preloadedFiles       | false    | PreloadedFileItemInterface[] |
| lang                 | false    | string                       |
| translations         | false    | object                       |
| allowedFileTypes     | false    | string[]                     |
| chunkSize            | false    | number                       |
| chunkMinSize         | false    | number                       |
| chunkRetries         | false    | number                       |
| retries              | false    | number                       |
| retryDelays          | false    | number[]                     |
| pauseWhenOffline     | false    | boolean                      |
| warnOnLeave          | false    | boolean                      |
| showTransferStats    | false    | boolean                      |
| showTotalProgress    | false    | boolean                      |
| paste                | false    | 'dropzone' \| 'document' \| false |
| removeGpsData        | false    | boolean                      |
| beforeUpload         | false    | function                     |
| transformFile        | false    | function                     |
| checksum             | false    | boolean                      |
| resumable            | false    | boolean                      |
| statusUrl            | false    | string                       |
| sortable             | false    | boolean                      |
| fileListTheme        | false    | string                       |

```
 const options = {
     dropzoneTheme: 'sm',
     maxConcurrentUploads: 3,
     maxFileSize: 3,
     uploadUrl: 'http://huply-be.loc/api/upload',
     deleteUrl: 'http://huply-be.loc/api/upload/{{filename}}',
     headers: {
      'X-API-Key': '123456789'
     },
     preloadedFiles: [
         {
             url: 'https://cdn.pixabay.com/photo/2022/03/06/05/30/clouds-7050884_960_720.jpg',
             name: 'test.jpg'
         },
         {
             url: 'https://cdn.pixabay.com/photo/2021/12/27/14/39/tulips-6897351_960_720.jpg',
             name: 'test2.jpg'
         },
         {
             url: 'data:application/octet-stream;base64, ...',
             name: 'url-as-data-url.jpg'
         },
     ],
     allowedFileTypes: ['.jpeg', '.png', '.jpg'],
     chunkSize: 5
 };
 new Huply(el, options).init();
```

#### dropzoneTheme

**Values:** 'sm' | 'lg'

```
const options = {
  ...
  dropzoneTheme: 'sm',
  ...
};
new Huply(el, options).init();
```

#### maxConcurrentUploads

Number of files uploaded at the same time. Further files wait in the queue (status `waiting`) until a slot is free. Default: `3`.

```
const options = {
  ...
  maxConcurrentUploads: 3,
  ...
};
new Huply(el, options).init();
```

#### maxFileSize

Maximum file size in megabytes (MB)

```
const options = {
  ...
  maxFileSize: 3,
  ...
};
new Huply(el, options).init();
```

#### maxFiles

Maximum number of files (only with `multiple`). Preloaded, uploaded and uploading files count, failed and deleted files don't. Further files are listed with an error message. The limit is shown in the dropzone; when it is reached, the dropzone is disabled until a file is deleted. Invalid files from dropped folders are not listed one by one but summarized in a notice (event `filesSkipped`).

```
const options = {
  ...
  maxFiles: 10,
  ...
};
new Huply(el, options).init();
```

#### uploadUrl

Huply sends files to this url by **POST**-Method

```
const options = {
  ...
  uploadUrl: 'https://my-backend.url/upload',
  ...
};
new Huply(el, options).init();
```

#### deleteUrl

Huply sends a request to delete a temporary uploaded file. Request is sent by **DELETE**-Method. The placeholder **{{filename}}** is required and will be replaced with the filename.

```
const options = {
  ...
  deleteUrl: 'https://my-backend.url/upload/{{filename}},
  ...
};
new Huply(el, options).init();
```

#### headers

Add additional headers to request (e.g. CSRF-Token, API-Key).

```
const options = {
  ...
  headers: {
   'X-API-KEY' : '123456789'
  },
  ...
};
new Huply(el, options).init();
```

#### withCredentials

Add ``withCredentials`` to request.

```
const options = {
  ...
  withCredentials : true
  ...
};
new Huply(el, options).init();
```

#### preloadedFiles

Sets the preloaded files (e.g. from database). Size - Value in bytes.

```
const options = {
  ...
  preloadedFiles: [
      {
          url: 'https://cdn.pixabay.com/photo/2022/03/06/05/30/clouds-7050884_960_720.jpg',
          name: 'test.jpg',
          size: 20000000
      },
      {
          url: 'https://cdn.pixabay.com/photo/2021/12/27/14/39/tulips-6897351_960_720.jpg',
          name: 'test2.jpg',
          size: 10000000
      },
      {
          url: 'data:image/jpeg;base64, ...',
          name: 'url-as-data-url.jpg',
          size: 10000000
      },
  ],
  ...
};
new Huply(el, options).init();
```

#### allowedFileTypes

```
const options = {
  ...
  allowedFileTypes: ['.jpg', '.jpeg', '.png'],
  ...
};
new Huply(el, options).init();
```

#### lang

Sets the language for built-in translations. Supported values: `'de'` | `'en'`. Defaults to the `lang` attribute of the `<html>` element, or `'de'` as fallback.

```
const options = {
  ...
  lang: 'en',
  ...
};
new Huply(el, options).init();
```

#### chunkSize

If you need large file size uploads, huply slices the file into chunks. Chunk size in Megabytes (MB).
An additional header (**Content-Range**, e.g. `bytes 0-5242879/12345678`) will be sent by file upload. See [Chunk order and safe retries](#chunk-order-and-safe-retries).

```
const options = {
  ...
  chunkSize: 3,
  ...
};
new Huply(el, options).init();
```

#### chunkMinSize

Minimum file size in Megabytes (MB) required to trigger chunked uploading. Files smaller than this threshold are uploaded in a single request even when `chunkSize` is set.

```
const options = {
  ...
  chunkSize: 5,
  chunkMinSize: 2,
  ...
};
new Huply(el, options).init();
```

#### chunkRetries

Number of retry attempts for a failed chunk upload before the whole file is marked as errored.
Retried are network errors, `408`, `429`, `460` (checksum mismatch) and `5xx` responses. Other `4xx` responses (e.g. `422` validation errors) mark the file as errored immediately.

```
const options = {
  ...
  chunkSize: 5,
  chunkRetries: 3,
  ...
};
new Huply(el, options).init();
```

#### retries

Number of retry attempts for a failed upload request (single-request uploads and chunks) before the file is marked as errored. Default: `3`. Replaces `chunkRetries`, which is still supported: if only `chunkRetries` is set, it applies to all uploads.
Retried are network errors, `408`, `429`, `460` (checksum mismatch) and `5xx` responses.

A file that still fails gets a **Retry** button. A chunked upload then continues at the backend's offset.

```
const options = {
  ...
  retries: 5,
  ...
};
new Huply(el, options).init();
```

#### retryDelays

Delays in milliseconds before each retry: the first retry waits `retryDelays[0]`, the second `retryDelays[1]`, and so on. Further retries use the last value. Use `[]` to retry immediately. Default: `[1000, 3000, 10000]`.
As data-attribute: `data-retry-delays="1000,3000,10000"`.

```
const options = {
  ...
  chunkSize: 5,
  chunkRetries: 5,
  retryDelays: [500, 2000, 5000],
  ...
};
new Huply(el, options).init();
```

#### pauseWhenOffline

If the browser loses its network connection, running uploads are paused (status `paused`, shown as offline) and queued files are not started. When the connection is back, they continue automatically: chunked uploads at the backend's offset, single-request uploads from the start. Default: `true`.

```
const options = {
  ...
  pauseWhenOffline: false,
  ...
};
new Huply(el, options).init();
```

#### warnOnLeave

Shows the browser's "Leave site?" dialog when the page is closed or reloaded while files are uploading, queued or paused because of a lost connection. Files paused by the user don't trigger it. Default: `true`.

```
const options = {
  ...
  warnOnLeave: false,
  ...
};
new Huply(el, options).init();
```

#### showTransferStats

Shows upload speed and remaining time next to the progress, e.g. `Uploading (45%) · 2.3 MB/s · 1:20 left`. Measured over the last 5 seconds. Default: `true`.

#### showTotalProgress

Shows a progress bar for all files above the file list (only with `multiple`), e.g. `2 of 5 files uploaded · 62% · 4.1 MB/s · 0:45 left`. It is visible while at least two files are uploading or queued. Files added while others are still uploading join the same progress. Default: `true`.

#### paste

Adds files from the clipboard (e.g. screenshots). Pasted images get a unique name like `paste-20261218-145821.png`.

**Values:**
* `'dropzone'` (default): when the dropzone has the focus (via tab key, or after clicking it and closing the file dialog).
* `'document'`: anywhere on the page, except in text fields. Enable it for one huply instance per page only.
* `false`: disabled.

```
const options = {
  ...
  paste: 'document',
  ...
};
new Huply(el, options).init();
```

#### checksum

Sends a SHA-256 checksum (hex) of every chunk, or of the whole file for non-chunked uploads, as form field `checksum` (plus `checksum_algorithm: 'sha256'`). The backend can compare it with the received content and reject corrupted data with status `460`, so the chunk is retried.
Requires a secure context (HTTPS or localhost). Otherwise no checksum is sent. For non-chunked uploads the whole file is read into memory to compute it.

```
const options = {
  ...
  chunkSize: 5,
  checksum: true,
  ...
};
new Huply(el, options).init();
```

#### resumable

Enables pausing and resuming uploads.

* Pause / resume buttons appear on uploading files. A paused file frees its upload slot (`maxConcurrentUploads`). A resumed file is queued again: a chunked upload continues where the backend stopped, a single-request upload starts over. If the request had already reached the backend, the backend may still store it: a duplicate the backend should clean up.
* Chunked uploads can only be paused once the backend has shown that it checks offsets (a response with `offset`). Backends without that check would store a chunk twice when a running request is aborted by the pause.
* While huply asks the backend for the offset of a resumed upload (`statusUrl`), the file shows "Resuming …".
* The `upload_id` of an unfinished upload is stored in `localStorage` for 24 hours, keyed by upload URL, file name, size and last modification date. If the page is reloaded (or closed) during an upload and the user selects the same file again, the upload continues instead of starting over. Completed or deleted uploads are removed from `localStorage`.
* The backend needs the offset check described in [Chunk order and safe retries](#chunk-order-and-safe-retries), and has to keep partial uploads at least 24 hours.
* New file status `paused`.
* Requires `chunkSize` for continuing uploads after a reload.

```
const options = {
  ...
  chunkSize: 5,
  resumable: true,
  statusUrl: 'https://my-backend.url/upload/status/{{uploadId}}',
  ...
};
new Huply(el, options).init();
```

#### statusUrl

Optional, used with `resumable`. When an upload is continued after a reload, huply first asks the backend for its offset by **GET** to this url. The placeholder **{{uploadId}}** is replaced with the upload id.
Expected response: `200` `{ "offset": 5242881 }`, or `{ "offset": 12345678, "filename": "test.jpg" }` if the upload is already complete. Any other response (e.g. `404`) starts at offset 0.
Without `statusUrl` huply sends the first chunk and continues at the offset of the backend's `409` response. This also works, but transfers one chunk in vain.

#### sortable

Enables drag-and-drop reordering of uploaded files in the file list. Only applicable when `multiple` is set to `true`. A drag handle appears on each file item that can be used to reorder the list. The new order is reflected in the internal store and published via the `filesReordered` event.

```
const options = {
  ...
  sortable: true,
  ...
};
new Huply(el, options).init();
```

#### fileListTheme

Sets the layout of the file list. Use `'gallery'` to display files as a square-thumbnail grid. On hover (and during upload) a semi-transparent overlay with a delete button and upload progress appears. Defaults to `'list'`.

**Values:** `'list'` | `'gallery'`

```
const options = {
  ...
  fileListTheme: 'gallery',
  ...
};
new Huply(el, options).init();
```

#### removeGpsData

Removes location data from JPEG files before the upload, without re-encoding them: the GPS block of the EXIF data is emptied and XMP metadata containing GPS data is removed. The image data and all other metadata (camera, date, orientation, color profile) stay unchanged. Default: `false`.

* Only JPEG files are changed. Other formats (e.g. HEIC, PNG) are uploaded unchanged.
* If the metadata of a JPEG can't be read safely, the file is not uploaded (error reason `transform`) instead of being uploaded with its location.
* The result is the same for the same file, so uploads can still be resumed after a reload (`resumable`).

```
const options = {
  ...
  removeGpsData: true,
  ...
};
new Huply(el, options).init();
```

#### beforeUpload

Called once per file before its upload starts (also for resumed or retried uploads it is not called again). It may be `async`.

* Add form fields and headers for all requests of this file via the second argument. Don't use the field names `file`, `upload_id`, `checksum`, `checksum_algorithm` and `max_file_size`. Custom headers must be allowed by the backend's CORS configuration.
* Return `false` to reject the file, or throw an `Error`: its message is shown at the file.

```
const options = {
  ...
  beforeUpload: async (fileItem, request) => {
    if (fileItem.size > 100 * 1024 * 1024 && !confirm('Upload ' + fileItem.name + '?')) {
      return false;
    }
    request.fields.folder = 'invoices';
    request.headers['Authorization'] = 'Bearer ' + await getToken();
  },
  ...
};
new Huply(el, options).init();
```

#### transformFile

Replaces the file before its upload, e.g. to convert or encrypt it. Called once per file after `beforeUpload`, may be `async`. Return a `File` (its name is used) or a `Blob`. Throwing an `Error` marks the file as failed with its message.

* File type and size are validated on the original file when it is added. The size (`maxFileSize`) is checked again on the result.
* Transformed files are not resumed after a page reload (option `resumable`), because their bytes may differ in every run. Pausing and resuming without a reload works.

```
const options = {
  ...
  transformFile: async (file, fileItem) => {
    const text = await file.text();
    return new File([text.trim()], file.name, { type: file.type });
  },
  ...
};
new Huply(el, options).init();
```

### Data-attributes

Add parameters as data-attributes:

```
 <input
   accept=".jpeg,.jpg,.png"
   multiple
   class="huply-test"
   name="huply-test"
   type="file"
   data-dropzone-theme="sm"
   data-max-concurrent-uploads="2"
   data-max-file-size="5"
   data-max-files="3"
   data-upload-url="http://huply-be.loc/api/upload"
   data-delete-url="http://huply-be.loc/api/upload/{{filename}}"
   data-preloaded-files='base64-encoded string (Decoded: [{"url":"https://cdn.pixabay.com/photo/2022/03/06/05/30/clouds-7050884_960_720.jpg","name":"test.jpg"},{"url":"https://cdn.pixabay.com/photo/2021/12/27/14/39/tulips-6897351_960_720.jpg","name":"test2.jpg"},{"url":"https://cdn.pixabay.com/photo/2020/03/26/10/58/norway-4970080_960_720.jpg","name":"test3.jpg"}])'
   data-chunk-size="3"
   data-show-transfer-stats="true"
   data-show-total-progress="true"
   data-paste="dropzone"
   data-checksum="true"
   data-remove-gps-data="true"
   data-resumable="true"
   data-status-url="http://huply-be.loc/api/upload/status/{{uploadId}}"
   data-retries="3"
   data-retry-delays="1000,3000,10000"
   data-pause-when-offline="true"
   data-warn-on-leave="true"
   data-sortable="true"
   data-file-list-theme="gallery"
 />
```

and initialize it:

```
new Huply(el).init();
```

## Translation

You can choose between english (en) and german (de) as default translations. Add a lang-attribute to HTML-Tag: ``<html lang="en">``.
If you need an individual translation you can use a global variable:

```
window.huplyTranslations {
   chooseFiles: 'Choose files',
   chooseFile: 'Choose file',
   allowedFileTypes: 'Allowed file types: {{allowedFileTypes}}',
   maxFileSize: 'Maximum file size: {{maxFileSize}} MB',
   maxFiles: 'Maximum {{maxFiles}} files',
   fileItemStatusWaiting: "In queue",
   fileItemStatusUploading: "Uploading ...",
   fileItemStatusUploaded: "Uploaded",
   fileItemStatusPreloaded: "Already uploaded",
   fileItemStatusPaused: "Paused",
   fileItemStatusResuming: "Resuming …",
   fileItemStatusOffline: "Offline, resumes automatically",
   fileItemStatusError: "An error occured.",
   fileItemStatusErrorFileSize: "The file size exceeds the maximum size: {{maxFileSize}} MB",
   fileItemStatusErrorMaxFiles: "A maximum of {{maxFiles}} files is allowed.",
   timeRemaining: "{{time}} left",
   totalProgress: "{{done}} of {{total}} files uploaded",
   fileItemStatusErrorFileType: "The file type is not allowed. Allowed file types: {{allowedFileTypes}}",
   pause: "Pause",
   resume: "Resume",
   retry: "Retry",
   fileItemStatusErrorRejected: "The file was not accepted for upload.",
   fileItemStatusErrorGps: "The location data could not be removed. The file was not uploaded.",
   maxFilesReached: "Maximum of {{maxFiles}} files reached",
   filesSkipped: "{{count}} files from the folder were skipped because they are not allowed.",
   showDetails: "Show details",
   close: "Close",
   fileItemStatusErrorTransform: "The file could not be prepared.",
   delete: "Delete"
}
```

## Events

If you need additional functionality, you can subscribe to events published by huply.

#### fileAdded

A file was added.

```
const huply = new Huply(el).init();
huply.on('fileAdded', function(fileItem) {
   
});
```

#### fileUploaded

A file was uploaded.

```
const huply = new Huply(el).init();
huply.on('fileUploaded', function(fileItem) {
   
});
```

#### filesUploaded

All files were uploaded: nothing is uploading, queued or paused anymore.

```
const huply = new Huply(el).init();
huply.on('filesUploaded', function() {
   
});
```

#### filesSkipped

Invalid files of a dropped folder were skipped instead of being listed (e.g. not allowed file types, `maxFiles` reached).

```
const huply = new Huply(el).init();
huply.on('filesSkipped', function(files) {
   // [{ name: 'folder/notes.txt', message: 'The file type is not allowed. ...' }]
});
```

#### uploadProgress

Progress of an uploading file changed (at most every 200 ms per file). `fileItem.uploadProcess` is the progress in percent, `fileItem.uploadedBytes`, `fileItem.speed` (bytes per second) and `fileItem.eta` (seconds) are set while it is uploading.

```
const huply = new Huply(el).init();
huply.on('uploadProgress', function(fileItem) {

});
```

#### uploadPaused

An upload was paused. `fileItem.pausedReason` is `'user'` (pause button) or `'offline'` (connection lost).

```
const huply = new Huply(el).init();
huply.on('uploadPaused', function(fileItem) {

});
```

#### uploadResumed

A paused upload was queued again (resume button or connection back).

```
const huply = new Huply(el).init();
huply.on('uploadResumed', function(fileItem) {

});
```

#### uploadError

A file could not be uploaded. `fileItem.error` holds the reason, `fileItem.retryable` whether the retry button is shown.

```
const huply = new Huply(el).init();
huply.on('uploadError', function(fileItem) {
   // fileItem.error = { reason, status?, message? }
   // reason: 'validation' | 'rejected' | 'transform' | 'network' | 'checksum' | 'http' | 'read'
});
```

#### totalProgress

Progress of all files of the current upload batch changed.

```
const huply = new Huply(el).init();
huply.on('totalProgress', function(progress) {
   // { filesTotal, filesDone, bytesTotal, bytesUploaded, percent, speed, eta, complete }
   // speed in bytes per second, eta in seconds (both undefined until measured)
});
```

#### fileDeleted

A file was deleted.

```
const huply = new Huply(el).init();
huply.on('fileDeleted', function(fileItem) {
   
});
```

#### fileItemUpdate

Status of added file changed.

```
const huply = new Huply(el).init();
huply.on('fileItemUpdate', function(fileItem) {

});
```

#### filesReordered

The file list was reordered via drag-and-drop (only fires when `sortable: true`).

```
const huply = new Huply(el).init();
huply.on('filesReordered', function(files) {

});
```

## Methods

#### addFileItem

Adds a file item to the preloaded file list. 

```
const huply = new Huply(el).init();
const fileItem = {
   name: 'test123.jpg',
   size: 200000,
   // https://test.xyz OR Data url (data:image/jpeg;base64,....) OR empty string
   url: '' 
}
huply.addFileItem(fileItem);
```

#### destroy

Removes huply: aborts running uploads, removes all listeners (also on `window` and `document`) and puts the original input element back. Call it before the element is removed in single-page apps. Unfinished uploads of option `resumable` can be continued after the next `init()` by selecting the same file again.

```
const huply = new Huply(el).init();
...
huply.destroy();
```

## Backends

The backend needs two endpoints:

* Processing the file upload (default and chunked)
* Delete temporary uploaded files

### Processing the file upload

**You need to fill the ``uploadUrl`` - Parameter.**

Every new upload will be placed in a temporary upload folder, because the huply upload input is only a part of a form.
After submission of the form the temporary upload folder will be processed by the backend and will be placed in a persistent storage.

#### Request

If it is a chunked upload, the HTTP-Header ```Content-Range``` will be added: `bytes <first byte>-<last byte>/<file size>`, the last byte inclusive (e.g. `bytes 0-5242879/12345678` for the first 5 MB chunk). Chunks of one file are sent one after another: the next chunk is sent only after the previous one was confirmed.

Additional form fields:

| Field                | Sent                       | Description                                              |
|----------------------|----------------------------|----------------------------------------------------------|
| `upload_id`          | chunked uploads            | Unique id of the upload. Use it to identify the chunks of one file instead of the filename. |
| `checksum`           | option `checksum: true`    | SHA-256 (hex) of the chunk or file                       |
| `checksum_algorithm` | option `checksum: true`    | Always `sha256`                                          |
| `max_file_size`      | option `maxFileSize`       | Maximum file size in KB. Only a hint: the backend must enforce its own limit, the value is sent by the client. |

**HTTP-Method**: ``POST``

**HTTP-Body (``JSON``)**:
```
{
 file: FILE-CONTENT
}
```

#### Response

The response includes the filename generated by the backend. It is possible that the backend renames the filename because of special characters in the filename or duplicate filenames.
The frontend needs to know this the new filename. Every successful upload returns the HTTP-Status Code ``200``.

**HTTP-Status Code**: ``200``

**HTTP-Body (``JSON``)**:
```
{
 filename: "test.jpg"
}
```

#### Chunk order and safe retries

For chunked uploads the backend should return the number of bytes stored so far as `offset`:

* **`200`** `{ "offset": 5242881 }`: chunk stored, huply continues at `offset`.
* **`200`** `{ "offset": 12345678, "filename": "test.jpg" }`: last chunk stored, upload complete.
* **`409`** `{ "offset": 5242881 }`: the chunk's start does not match the stored bytes (e.g. a retry of a chunk whose response got lost). The backend must not store it. huply continues at `offset`.

* **`460`**: checksum mismatch (option `checksum`). The chunk is retried.

This keeps the chunks in order and prevents a retried chunk from being appended twice. Backends without `offset` in their response still work: huply then continues with the next chunk, as before.

#### Error messages

If the backend rejects a file with a `4xx` status and a JSON body with `message` (e.g. Laravel's validation response), the message is shown at the file instead of the generic error text. Messages of `5xx` responses are not shown, because they may contain internal details.

```
HTTP 422
{ "message": "The file must not be greater than 5120 kilobytes." }
```

### Delete temporary uploaded files

**You need to fill the ``deleteUrl`` - Parameter.**

Uploaded files will be stored in a temporary folder. If they are deleted by the frontend, the backend needs to know it.
Every successful deletions returns the HTTP-Status Code ``200``.

#### Request

**HTTP-Method**: ``DELETE``

**HTTP-Parameter**: The filename will be sent as ``GET``-Parameter. The {{filename}} placeholder will be replaced by huply. (e.g. https://my-url.com/upload/{{filename}})

### Response

**HTTP-Status Code**: ``200``

### Examples

* [Laravel](examples/backend/laravel)

## Development

```
npm install
npx playwright install chromium   # once
npm run dev                       # demo page with mock backend
npm test                          # e2e tests (Playwright) against the mock backend
npm run test:ui                   # e2e tests in the Playwright UI
```

`npm run release-*` runs lint, build and the e2e tests first (`preversion`); the publish workflow runs them again before `npm publish`.

## Upgrading from 0.x to 1.0

Version 1.0 changes the upload protocol. Update the backend together with huply (see the [Laravel example](examples/backend/laravel)).

**Backend**
* `Content-Range` is standard-compliant now: the end is the last byte (inclusive), the last chunk ends at `size - 1` (0.x: `size`), and chunks are exactly `chunkSize` MB (0.x: one byte more). Backends that detect the end by `end === total` must use the stored size instead.
* Chunked uploads send an `upload_id`. Identify the chunks of a file by it instead of the filename.
* Return the stored size as `offset` and reject chunks at a wrong offset with `409 { offset }` (see [Chunk order and safe retries](#chunk-order-and-safe-retries)). Without it, chunked uploads still work, but can't be paused, and a retried chunk may be stored twice.
* Optional: checksums (`checksum`, status `460` on mismatch), `statusUrl`, error messages in `4xx` responses.
* Don't trust `max_file_size`: enforce the limit in the backend.
* Laravel example: the `mimes` rule rejected every chunk but the first (the type of a part of a file can't be detected). The example now checks the extension per chunk and the content type of the complete file.

**Frontend**
* `maxConcurrentUploads` is applied now (default `3`). Before, all files were uploaded at the same time.
* Failed requests are retried with delays (`retryDelays`, default `[1000, 3000, 10000]`), also for single-request uploads (`retries`, replaces `chunkRetries`). `4xx` responses except `408`, `429` and `460` are not retried.
* New defaults: `pauseWhenOffline: true`, `warnOnLeave: true`, `showTransferStats: true`, `showTotalProgress: true`, `paste: 'dropzone'`.
* `filesUploaded` fires only when no file is uploading, queued or paused.
* The file input is cleared after a selection: the files are no longer sent with the form (they are uploaded by huply). The same file can be selected again.
* In single-file mode only the first of several dropped files is used.
* Failed files show a delete button and, for upload errors, a retry button.
* New translation keys: see [Translation](#translation). Custom translations via `window.huplyTranslations` need them, otherwise `{{key}}` is shown.

## License
This project is available under the [MIT](https://opensource.org/licenses/mit-license.php) license.
