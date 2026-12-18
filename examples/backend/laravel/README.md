# Laravel example

## Service
Copy the ``UploadService.php`` to your ``app/Services`` - Folder

## Service provider

Copy the ``UploadServiceProvider.php`` to your ``app/Providers`` - Folder.
Edit the settings parameter to your needs.

## Controller
Copy the ``UploadController.php`` to your ``app/Controllers`` - Folder.

## Routes

```php
Route::post('/upload', [UploadController::class, 'index']);
Route::get('/upload/status/{uploadId}', [UploadController::class, 'status']); // option "statusUrl"
Route::delete('/upload/{filename}', [UploadController::class, 'delete']);
```

Register the status route before the delete route if both share a prefix.


## Validation

* `$allowedFileTypes` and `$maxFileSizeKb` in `UploadService` define what is accepted. The `max_file_size` field sent by huply is ignored: it comes from the client.
* Single uploads are validated with Laravel's `mimes` and `max` rules.
* Chunks can't be validated with `mimes`, because the content type of a part of a file can't be detected. Each chunk is checked by its extension and the total size (`Content-Range`); the content type of the complete file is checked after the last chunk.

## Chunked uploads

* Chunks of one upload are identified by the `upload_id` sent by huply and stored as `{upload_id}.part` until the last chunk arrives.
* On the `local` disk chunks are appended directly to the file. On other disks `Storage::append()` is used, which rewrites the whole file for every chunk.
* A chunk is only appended if its start (`Content-Range`) equals the size of the `.part` file. Otherwise the response is `409` with the current `offset`, and huply continues from there.
* After the last chunk a small `{upload_id}.done` marker (JSON with filename and size) is stored, so a repeated last chunk is answered without storing anything.
* `uploadStatus()` answers huply's `statusUrl` with the current `offset` (or `404` for unknown uploads), so a resumed upload continues without sending a chunk in vain.
* Remove stale `.part` and `.done` files regularly. huply offers to resume an upload for 24 hours, so keep them at least that long:

```php
// routes/console.php (Laravel 11+) or app/Console/Kernel.php
Schedule::call(fn () => app(UploadService::class)->cleanupStaleUploads(['base_path' => '', 'disk' => 'local'], 24))->hourly();
```
* Requests of the same upload are serialized with `Cache::lock()`. This needs a cache driver that supports atomic locks (e.g. `redis`, `memcached`, `database`, `file`).
* If the frontend option `checksum` is enabled, every chunk and file is compared with the SHA-256 checksum sent by huply. A mismatch returns `460` (as in the tus protocol) and the chunk is retried.
