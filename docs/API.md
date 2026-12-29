# REST + SSE API

Base URL: `http://localhost:3000`. Every response is JSON with `cache-control: no-store`.
Errors always look like:

```json
{ "error": { "code": "LOGIN_REQUIRED", "message": "This item is private or requires an account login." } }
```

Codes: `INVALID_URL`, `UNSUPPORTED_SITE`, `BLOCKED_HOST`, `MEDIA_UNAVAILABLE`, `PERMISSION_UNAVAILABLE`,
`LOGIN_REQUIRED`, `DRM_PROTECTED`, `NETWORK_ERROR`, `TIMEOUT`, `CONVERSION_FAILED`, `STORAGE_FULL`,
`UNSUPPORTED_FORMAT`, `CANCELLED`, `RATE_LIMITED`, `TASK_NOT_FOUND`, `ENGINE_UNAVAILABLE`, `SIZE_LIMIT`,
`VALIDATION`, `INTERNAL`. Stack traces and server paths are never returned.

---

## GET /api/health

Liveness probe used by the platform healthcheck.

```json
{ "ok": true, "version": "1.0.0", "database": "up", "extractor": "available",
  "extractorVersion": "2026.12.12", "ffmpeg": "available" }
```

## GET /api/platforms

Registry plus live capability detection.

```json
{
  "platforms": [
    { "id": "youtube", "label": "YouTube", "emoji": "▶️", "mediaTypes": ["video", "audio"],
      "requiresExtractor": true, "available": true,
      "notes": "Public videos, Shorts and music tracks..." }
  ],
  "engine": { "available": true, "version": "2026.12.12" },
  "ffmpeg": { "available": true, "version": "7.0.2" }
}
```

`available` is `false` for extractor-based platforms when yt-dlp is not installed — the UI disables them instead of
failing requests.

## GET /api/analyze?url=…

Fast platform detection for the “paste” indicator (no network call to the platform).

```json
{ "platform": "youtube", "platformLabel": "YouTube", "supported": true, "accent": "…", "mediaTypes": ["video","audio"], "notes": "…" }
```

## POST /api/analyze

Validates the URL, detects the platform, runs the matching adapter and returns **only the formats the platform really
exposes**, each with an estimated or reported size.

Request: `{ "url": "https://www.youtube.com/watch?v=…" }`

```json
{
  "sourceUrl": "https://www.youtube.com/watch?v=…",
  "platform": "youtube", "platformLabel": "YouTube",
  "mediaType": "video", "title": "…", "author": "…", "thumbnail": "https://…",
  "durationSeconds": 213, "webpage": "…", "extractor": "YouTube", "engine": "ytdlp",
  "warnings": ["High quality variants are provided as separate video and audio streams…"],
  "formats": [
    { "id": "137+bestaudio/137", "kind": "video", "label": "1080p", "container": "mp4",
      "height": 1080, "fps": 30, "sizeBytes": 104857600, "hasAudio": false, "needsMerge": true,
      "estimatedBytes": 104857600 },
    { "id": "140", "kind": "audio", "label": "128 kbps", "container": "m4a", "abr": 128, "sizeBytes": 3400000 }
  ],
  "entries": [],
  "engineStatus": { "available": true, "version": "2026.12.12", "ffmpeg": true, "ffmpegVersion": "7.0.2" }
}
```

* `mediaType: "collection"` carries `entries[]` (playlists/carousels, first 12 items).
* `engine: "metadata-only"` means the platform exposed no permitted download mechanism: `formats` is empty and
  `warnings` explains why. Nothing is ever offered that would silently fail.
* Rate limited: 20 requests per IP per window.

## POST /api/download

Queue one task.

```json
{
  "url": "https://www.youtube.com/watch?v=…",
  "formatId": "137+bestaudio/137",
  "outputFormat": "mp4",
  "quality": "1080p",
  "mediaType": "video",
  "title": "Optional title used for the filename",
  "thumbnail": "https://…",
  "durationSeconds": 213,
  "totalBytes": 104857600
}
```

`outputFormat` accepts `original` (no re-encode, source container), video targets `mp4|webm|mkv|mov`, audio targets
`mp3|m4a|aac|wav|flac|opus|ogg`, image targets `jpg|jpeg|png|webp`. Response `201`:

```json
{ "task": { "id": "uuid", "status": "queued", "progress": 0, "...": "…" } }
```

## POST /api/download/batch

```json
{ "urls": ["https://youtu.be/…", "https://www.pinterest.com/pin/…"], "outputFormat": "mp4", "quality": "best" }
```

Optionally pass `items: [{ "url": "…", "formatId": "…", "outputFormat": "mp3" }]` for per-item settings. Response `201`:

```json
{ "batchId": "uuid", "queued": 12, "failed": 1, "failures": [{ "url": "…", "message": "…" }], "tasks": [ /* … */ ] }
```

Limit: `MAX_BATCH_ITEMS` (default 25). Concurrency is enforced by the engine, not by the endpoint.

## GET /api/download/{task_id}

```json
{ "task": { "id": "…", "status": "downloading", "phase": "downloading", "progress": 0.42,
            "downloadedBytes": 44040192, "totalBytes": 104857600, "speedBps": 9216000,
            "etaSeconds": 7, "platform": "youtube", "outputFormat": "mp4", "fileName": null } }
```

Statuses: `queued → downloading → converting → completed`, plus `paused`, `failed`, `cancelled`.
Phases: `queued`, `resolving`, `downloading`, `converting`, `finalizing`, `done`.

## Task controls

| Endpoint | Effect |
| --- | --- |
| `POST /api/download/{task_id}/pause` | Aborts the current process/ stream; partial data is kept so **Resume** continues from the byte offset (when the host supports ranges). |
| `POST /api/download/{task_id}/resume` | Re-queues a paused/failed/cancelled task. |
| `POST /api/download/{task_id}/cancel` | Aborts and deletes every temp file for the task. |
| `POST /api/download/{task_id}/retry` | Re-queues with `attempt + 1`. |
| `GET  /api/download/{task_id}/file` | Streams the finished file (`attachment`); add `?inline=1` for browser preview. Only files inside the downloads directory and marked `completed` can be served. |

## GET /api/downloads

`?status=queued,downloading,completed&search=title&batchId=uuid&limit=100&offset=0`

```json
{
  "tasks": [ /* newest first, sanitised task objects */ ],
  "stats": { "total": 12, "completed": 8, "failed": 1, "active": 2, "queued": 1, "totalBytes": 104857600 },
  "activeCount": 2
}
```

## DELETE /api/downloads

Removes completed/failed/cancelled rows → `{ "removed": 8 }`.

## GET /api/settings / PUT /api/settings

```json
{ "settings": {
  "theme": "dark", "defaultVideoFormat": "mp4", "defaultAudioFormat": "mp3",
  "preferredQuality": "best", "maxConcurrentDownloads": 3, "autoClearTemp": true,
  "notifications": true, "bandwidthLimitKbps": 0, "language": "en",
  "embedMetadata": true, "storageLabel": "server storage (media/downloads)" },
  "limits": { "maxConcurrent": 3, "maxBatchItems": 25, "maxFileMb": 2048 } }
```

`PUT` accepts any subset; values are clamped server side (concurrency 1–6, bandwidth ≥ 0, theme/language/format
allowlists). `storageLabel` is informational and never reveals a filesystem path.

## GET /api/events (Server-Sent Events)

```sse
data: {"type":"update","tasks":[{"id":"…","status":"downloading","progress":0.53,"speedBps":8123456}]}

: keep-alive
```

Every progress update is a real measurement (bytes written / FFmpeg out_time). The stream also replays the latest tasks
on connect so a freshly opened tab is immediately in sync.

## Rate limits

`ANALYZE_RATE_LIMIT` (20/min) for `/api/analyze`, `DOWNLOAD_RATE_LIMIT` (40/min) for `/api/download`,
`MAX_BATCH_ITEMS` for batches, 60/min for task controls. Exceeding them returns `429` with `RATE_LIMITED` and a
`retryAfterSeconds` hint.

## Adding a platform

1. Append an entry to `PLATFORMS` in `src/lib/platforms/registry.ts` (hosts, label, emoji, media types, **honest** notes).
2. If the site needs special handling, add an adapter in `src/lib/platforms/adapters/` and route to it in
   `src/lib/platforms/index.ts` (`analyzeUrl`). Most sites need nothing: yt-dlp already supports 1800+ extractors.
3. Add a detection case to `src/tests/url-validation.test.ts` and run `npx tsx src/tests/run.ts`.

No frontend or API changes are required — the UI renders whatever the adapter returns.
