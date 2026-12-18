<?php
namespace App\Services;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\Mime\MimeTypes;

class UploadService {
    private $request;
    private $allowedFileTypes;
    // Maximum file size in kilobytes. Defined by the server: the "max_file_size" field sent by huply
    // is only a hint for the user interface and must not be trusted.
    private $maxFileSizeKb;

    public function __construct(Request $request) {
        $this->request = $request;
        $this->allowedFileTypes = ['jpeg', 'jpg', 'png', 'svg', 'doc', 'docx', 'pdf', 'mp4'];
        $this->maxFileSizeKb = 50 * 1024;
    }

    public function processUpload($attr): \Illuminate\Http\JsonResponse
    {
        $disk = Storage::disk($attr['disk']);
        if(!empty($attr['base_path']) && !$disk->exists($attr['base_path'])) {
            $disk->makeDirectory($attr['base_path']);
        }

        if ($this->request->header('Content-Range')) {
            // A chunk is only a part of the file: its content type can't be detected ("mimes" would reject
            // every chunk but the first). The extension is checked here, the content after the last chunk.
            $this->request->validate([
                'file' => ['required', 'file'],
                'checksum' => ['nullable', 'string', 'regex:/^[a-fA-F0-9]{64}$/'],
                'checksum_algorithm' => ['nullable', 'in:sha256'],
            ]);
            return $this->processChunk($attr);
        }

        $this->request->validate([
            'file' => ['required', 'file', 'mimes:'.implode(',', $this->allowedFileTypes), 'max:'.$this->maxFileSizeKb],
            'checksum' => ['nullable', 'string', 'regex:/^[a-fA-F0-9]{64}$/'],
            'checksum_algorithm' => ['nullable', 'in:sha256'],
        ]);

        $content = $this->request->file('file')->get();
        if (!$this->checksumMatches($content)) {
            return response()->json(['message' => 'Checksum mismatch'], 460);
        }

        $filenameWithExt = $this->uniqueFilename($attr, $this->request->file('file')->getClientOriginalName());
        $this->request->file('file')->storeAs($attr['base_path'], $filenameWithExt, $attr['disk']);

        return response()->json(['filename' => $filenameWithExt]);
    }

    /**
     * Stores one chunk of a chunked upload.
     *
     * A chunk is only accepted if its start offset equals the number of bytes already stored.
     * Otherwise nothing is written and the response is 409 with the current offset, so the
     * client continues from there. This keeps the chunks in order and makes retries safe
     * (a chunk whose response got lost is not appended twice).
     */
    private function processChunk($attr): \Illuminate\Http\JsonResponse
    {
        $uploadId = (string) $this->request->input('upload_id');
        if (!preg_match('/^[A-Za-z0-9_-]{8,64}$/', $uploadId)) {
            return response()->json(['message' => 'Invalid upload_id'], 422);
        }

        if (!preg_match('/^bytes (\d+)-(\d+)\/(\d+)$/', $this->request->header('Content-Range'), $range)) {
            return response()->json(['message' => 'Invalid Content-Range'], 422);
        }
        $start = (int) $range[1];
        $total = (int) $range[3];

        $extension = strtolower(pathinfo($this->request->file('file')->getClientOriginalName(), PATHINFO_EXTENSION));
        if (!in_array($extension, $this->allowedFileTypes, true)) {
            return response()->json(['message' => 'The file type is not allowed.'], 422);
        }
        if ($total > $this->maxFileSizeKb * 1024) {
            return response()->json(['message' => 'The file must not be greater than '.$this->maxFileSizeKb.' kilobytes.'], 422);
        }

        $disk = Storage::disk($attr['disk']);
        $partPath = $this->path($attr, $uploadId.'.part');
        $donePath = $this->path($attr, $uploadId.'.done');

        // Serialize requests of the same upload (e.g. a retry arriving while the original request is still running)
        return Cache::lock('huply-upload-'.$uploadId, 30)->block(10, function () use ($attr, $disk, $partPath, $donePath, $start, $total) {
            // Upload already complete (e.g. the response of the last chunk got lost)
            if ($disk->exists($donePath)) {
                $done = json_decode($disk->get($donePath), true);
                return response()->json(['offset' => $done['size'], 'filename' => $done['filename']]);
            }

            $offset = $disk->exists($partPath) ? $disk->size($partPath) : 0;
            if ($start !== $offset) {
                return response()->json(['offset' => $offset], 409);
            }

            $content = $this->request->file('file')->get();
            if (!$this->checksumMatches($content)) {
                return response()->json(['message' => 'Checksum mismatch', 'offset' => $offset], 460);
            }
            if ($offset + strlen($content) > $total) {
                return response()->json(['message' => 'Chunk exceeds file size', 'offset' => $offset], 422);
            }

            $this->appendToPart($attr, $partPath, $content, $offset === 0);
            $offset += strlen($content);

            if ($offset < $total) {
                return response()->json(['offset' => $offset]);
            }

            // Complete: check the content type of the whole file
            if (!$this->hasAllowedContentType($disk, $partPath)) {
                $disk->delete($partPath);
                return response()->json(['message' => 'The file type is not allowed.'], 422);
            }

            $filenameWithExt = $this->uniqueFilename($attr, $this->request->file('file')->getClientOriginalName());
            $disk->move($partPath, $this->path($attr, $filenameWithExt));
            $disk->put($donePath, json_encode(['filename' => $filenameWithExt, 'size' => $total]));

            return response()->json(['offset' => $offset, 'filename' => $filenameWithExt]);
        });
    }

    /**
     * Appends a chunk. On a local disk the chunk is appended to the file directly; Storage::append()
     * would read and rewrite the whole file for every chunk.
     */
    private function appendToPart($attr, string $partPath, string $content, bool $isFirstChunk): void
    {
        $disk = Storage::disk($attr['disk']);
        if (config('filesystems.disks.'.$attr['disk'].'.driver') === 'local') {
            file_put_contents($disk->path($partPath), $content, ($isFirstChunk ? 0 : FILE_APPEND) | LOCK_EX);
            return;
        }

        if ($isFirstChunk) {
            $disk->put($partPath, $content);
        } else {
            $disk->append($partPath, $content, '');
        }
    }

    /**
     * Detects the content type of the assembled file (like the "mimes" rule does for single uploads)
     */
    private function hasAllowedContentType($disk, string $path): bool
    {
        $mimeType = $disk->mimeType($path);
        if (!$mimeType) {
            return false;
        }
        $extensions = MimeTypes::getDefault()->getExtensions($mimeType);

        return count(array_intersect($extensions, $this->allowedFileTypes)) > 0;
    }

    /**
     * Offset of a chunked upload (option "statusUrl"), so huply can continue an upload
     * after a page reload without sending a chunk in vain.
     */
    public function uploadStatus($attr): \Illuminate\Http\JsonResponse
    {
        $uploadId = (string) $attr['upload_id'];
        if (!preg_match('/^[A-Za-z0-9_-]{8,64}$/', $uploadId)) {
            return response()->json(['message' => 'Invalid upload_id'], 422);
        }

        $disk = Storage::disk($attr['disk']);
        $donePath = $this->path($attr, $uploadId.'.done');
        $partPath = $this->path($attr, $uploadId.'.part');

        if ($disk->exists($donePath)) {
            $done = json_decode($disk->get($donePath), true);
            return response()->json(['offset' => $done['size'], 'filename' => $done['filename']]);
        }
        if ($disk->exists($partPath)) {
            return response()->json(['offset' => $disk->size($partPath)]);
        }

        return response()->json(['message' => 'Unknown upload'], 404);
    }

    /**
     * Deletes partial uploads (.part) and completion markers (.done) older than $maxAgeHours.
     * huply offers to resume an upload for 24 hours, so keep them at least that long.
     * Run it regularly, e.g. via the scheduler.
     */
    public function cleanupStaleUploads($attr, int $maxAgeHours = 24): int
    {
        $disk = Storage::disk($attr['disk']);
        $threshold = now()->subHours($maxAgeHours)->getTimestamp();
        $deleted = 0;

        foreach ($disk->files($attr['base_path']) as $file) {
            if (!preg_match('/\.(part|done)$/', $file)) {
                continue;
            }
            if ($disk->lastModified($file) < $threshold) {
                $disk->delete($file);
                $deleted++;
            }
        }

        return $deleted;
    }

    /**
     * Compares the optional SHA-256 checksum sent by huply (option "checksum") with the received content.
     */
    private function checksumMatches(string $content): bool
    {
        $checksum = $this->request->input('checksum');
        if (empty($checksum)) {
            return true;
        }

        return hash_equals(strtolower($checksum), hash('sha256', $content));
    }

    private function uniqueFilename($attr, string $clientName): string
    {
        $filenameWithExt = basename(Str::ascii($clientName));
        if (Storage::disk($attr['disk'])->exists($this->path($attr, $filenameWithExt))) {
            $pathParts = pathinfo($filenameWithExt);
            if (!empty($pathParts['filename']) && !empty($pathParts['extension'])) {
                $filenameWithExt = $pathParts['filename'].'_'.uniqid().'.'.$pathParts['extension'];
            }
        }

        return $filenameWithExt;
    }

    private function path($attr, string $filename): string
    {
        return ltrim($attr['base_path'].'/'.$filename, '/');
    }

    public function deleteUploadedFile($attr): \Illuminate\Http\JsonResponse
    {
        $filename = basename(urldecode($attr['filename']));
        if (Storage::disk($attr['disk'])->exists($attr['base_path'].'/'.$filename)) {
            Storage::disk($attr['disk'])->delete($attr['base_path'].'/'.$filename);
        }

        return response()->json();
    }
}
