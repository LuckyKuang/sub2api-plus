# Asynchronous and Batch Image Tasks

Asynchronous image tasks let clients submit long-running OpenAI-compatible image requests without keeping one HTTP connection open. This avoids proxy/CDN response timeouts such as Cloudflare 524 while preserving the existing image routing, billing, moderation, concurrency, and failover behavior.

OpenAI/Grok tasks use `/images/tasks` with S3-compatible output storage. Gemini
and Vertex provider batches use `/images/batches`, described in
[Gemini and Vertex batches](#gemini-and-vertex-batches) below, with separate
feature gates, provider storage and billing settlement.

## Endpoints

The authenticated gateway exposes both `/v1` paths and their existing no-prefix aliases:

```text
POST /v1/images/generations/async
POST /v1/images/edits/async
GET  /v1/images/tasks
GET  /v1/images/tasks/{task_id}
GET  /v1/images/tasks/{task_id}/download
DELETE /v1/images/tasks/{task_id}
```

Every endpoint also has the equivalent no-prefix `/images/...` alias.

OpenAI and Grok groups are supported, along with Composite groups whose image
request resolves to an OpenAI or Grok target. All require the group's explicit
`allow_image_generation` permission. A model appearing in the catalog does not
grant access. The console includes these Composite keys and checks their local
concrete account readiness without provider probes. Requests use the same JSON
or multipart payload as the corresponding synchronous endpoint. Streaming image
requests are rejected because a polled task returns one final JSON result.

For OpenAI, when every matching configured account has opted out of image
generation, submit returns HTTP `403` before reserving concurrency or creating
a task. Transient account capacity still uses the normal execution path. See
[OpenAI account image routing](protocols/OPENAI_RESPONSES.md#image-generation-routing).

OpenAI multipart files and text fields retain the local 20 MiB per-part limit.
An oversized part is rejected with the typed size-limit error; it is never
silently truncated. This gateway resource policy does not claim the provider's
maximum upload size. Routing diagnostics record part byte counts without raw
content types, filenames or image contents.

Accepted model names are validated by family: `gpt-image-*`, `grok-imagine*`,
`gemini-*-image*`, and the nano-banana alias family (`nano-banana-2`,
`nano-banana-2.1`, `nano-banana-pro`, `gemini-nano-banana-*`). Any other model
name is rejected with `images endpoint requires an image model`. nano-banana
names share the `gemini-*` image models' API-key capability fence, so they route
to API-key accounts and never to OAuth/Codex accounts; the Gemini request gate
still requires a resolved image model name and is unchanged.

Dedicated asynchronous image execution retains the admitted pricing snapshot.
When `image_count_billing` overrides a token card, its conservative reservation
requires identified prices for every potential 1K/2K/4K output size (plus 8K
when the model/configuration uses that tier) and uses the highest price. A
missing size cannot borrow another size's price; explicit zero remains a valid
free price. See [image-count billing](CHANNEL_PRICING.md#image-count-billing)
for the shared synchronous/asynchronous pricing rules.

## Per-user output-image quota

`async_image_user_images_per_minute` is a global per-user cap on generated
output images inside a rolling 60-second window; `0` disables it. Generation
and edit tasks share one counter across every API key and group of the same
user, and it counts requested output images (`n`) rather than requests: one
`n=4` request consumes four units. A submission that would exceed the cap is
rejected before any task exists, with HTTP `429`, error code
`async_image_user_image_limit_exceeded`, `X-RateLimit-Limit`/`Remaining`/`Reset`
headers and a whole-second `Retry-After`.

Units are reserved at submission and returned as soon as a task reaches a
`failed` terminal state, so a failed attempt no longer holds the window: with a
four-image cap, an `n=4` request that fails can be retried immediately instead
of waiting up to 60 seconds. A `completed` task keeps its units for the full
window, and submission failures that occur before the task is persisted also
return the reservation. If Redis cannot record the release, the task still
fails normally, only `async_image.rate_limit_release_failed` is logged, and the
window expires on its own.

## Enabling the feature (object storage)

Asynchronous image tasks are **disabled by default** and gated on object storage. When the switch is off — or the S3 credentials are incomplete — the submission endpoints return `404` and never create a task or write to Redis. This is deliberate: without offloading, large `b64_json` results (several MB each, e.g. `gpt-image-1`) would accumulate in Redis and exhaust its memory. List, detail, download, and failed-task deletion remain available for existing tasks after the switch is turned off; ZIP downloads still require the previously configured object-storage credentials to remain complete.

### From the admin UI (recommended)

**Admin → Settings → Image Tasks.** This single panel owns both generation switches and the one object-storage target. Each switch is saved as soon as it is toggled, independently of the other; the storage form is saved with the Save button. Saving takes effect immediately — the object-storage client is rebuilt on the next request, so there is no container restart. An enabled mode stays visible in the console menu even when the signed-in user has no eligible key: the page explains the missing key, while submission still requires one.

Overlapping switch responses update only their own switch. Storage saves wait
for pending switch writes, and switches wait for a storage save, so an older
snapshot cannot restore a previously changed switch.

Configuration read failures return `dependency_unavailable` and fail closed;
only an absent administrator value may fall back to deployment defaults.
Environment-provided secrets copied into saved settings use the same encrypted
at-rest representation and persistent encryption-key requirement as new secrets.
An empty custom endpoint remains valid for native AWS S3.

The two submission switches are independent. *Allow new standard image tasks* gates ordinary submissions and requires a complete target; it cannot be saved while the effective bucket or credentials are missing. Native AWS S3 does not require a custom endpoint. *Allow new batch image jobs* gates provider batch submissions and falls back to `batch_image.enabled` when no administrator value exists, so upgrading never opens or closes the feature by itself. Neither switch affects polling, download, settlement, or provider cleanup of work that was already accepted.

Enable **Reuse backup S3 configuration** to borrow the endpoint, region and credentials already configured there. Image storage keeps its own client, bucket, prefix, and date-path choice, so backups stay under `backups/` while images go to `images/`. Leave the bucket empty to use the backup bucket as well. With reuse disabled, configure the image storage account directly.

Saving storage settings invalidates the local client and publishes the existing
configuration invalidation channel to other instances. Saving backup S3 settings
does the same for image clients that inherit that configuration. Image clients
also re-read settings on their next request after at most 30 seconds, so missed
notifications cannot preserve an old switch or storage target indefinitely.
Reconciliation failures disable new submissions until settings can be read.
The batch switch is read from the shared setting store for every decision.

Both prefix fields have an independent **Append date path** switch. The stored value remains a stable base such as `images/`; when enabled, each new object is written under a concrete server-timezone directory such as `images/2026/08/17/`. The server resolves the date for every new object, so no scheduled configuration update is needed at midnight. Existing objects are not moved.

Saving requires step-up 2FA when that gate is enabled, for the same reason the backup S3 form does: changing the target redirects generated content to another account. Any field, including the endpoint and bucket, can be changed directly; there is no reference guard or migration flow. Archived objects keep only their full key, so after changing the target or the credentials' storage scope, earlier images may no longer be readable — this is an accepted trade-off, not a defect. The prefix and date-path setting only affects objects written afterwards.

Turning the switch off stops new submissions but keeps already-accepted tasks pollable. When the saved storage credentials remain complete, in-flight results are still offloaded and existing completed tasks remain downloadable.

### From the config file

The admin setting takes precedence. When nothing has ever been saved there, the `image_storage` block in `config.yaml` is used instead, so deployments that enabled the feature before the admin UI existed keep working untouched.

Configure an S3-compatible object store (AWS S3, Cloudflare R2, Aliyun OSS, MinIO, …) in `config.yaml` (all keys also accept the `IMAGE_STORAGE_*` environment overrides):

```yaml
image_storage:
  enabled: true
  endpoint: "https://<account_id>.r2.cloudflarestorage.com"  # AWS 官方可留空
  region: "auto"
  bucket: "my-images"
  access_key_id: "..."
  secret_access_key: "..."
  prefix: "images/"
  append_date_path: false          # true → images/yyyy/MM/dd/ in the server timezone
  force_path_style: false          # MinIO/path-style buckets set true
  public_base_url: ""              # set to return public_base_url/key直链; empty → presigned URL
  presign_expiry_hours: 24         # presigned link TTL when public_base_url is empty
  max_download_bytes: 33554432     # cap when re-hosting an upstream image URL (32MB)

image_task_result_ttl_seconds: 86400 # terminal task result retention; also accepts IMAGE_TASK_RESULT_TTL_SECONDS
```

`image_task_result_ttl_seconds` controls how long a completed or failed task remains in Redis after it reaches a terminal state. It defaults to 24 hours; non-positive values use the default. It does not change the processing-task retention or the image execution timeout. The same duration is used for Redis expiration and the returned `expires_at`.

When a task completes, each generated image is uploaded to the bucket. The
gateway result replaces `data[].b64_json` with `data[].url`, either a
`public_base_url/key` link or a time-limited presigned URL. Other provider fields
are retained for gateway consumers, including nested inline data supplied by
some providers. Redis and PostgreSQL store the gateway result and private
object-key index. Console history reads a smaller metadata projection. If an
upload fails, the task is marked `failed` and the successful result payload is
discarded.

For URL-only OpenAI and Grok results, CDN downloads retain the actual generation
credential owner's captured proxy and trusted client identity, including account
failover or refresh. Account/proxy edits after generation do not change that
task's download route. A missing configured proxy, proxy timeout, refusal, or
authentication failure fails offloading and never retries from the host network;
environment proxies cannot replace the account route. Every redirect still
passes the existing public-destination checks. Provider authorization tokens and
cookies are never copied to the CDN. Object-storage uploads and ZIP reads keep
their independently configured storage transport.

The background worker occupies one global user concurrency slot through image
generation, result download, object upload, and terminal task persistence. Its
internal synchronous gateway call shares that same trusted lease. A separately
submitted request or another worker acquires its own slot. Losing capacity
ownership cancels the actual provider/storage operation and records a local
failure; returning from image generation alone does not release user capacity.


To support a different vendor beyond the S3-compatible client, implement the `service.ImageStorage` interface (`Save(ctx, key, contentType, data) (url, error)`) and provide it in place of the S3 implementation.

### Troubleshooting: the endpoints return 404 after enabling

`404 async image tasks are not enabled` means `image_storage` did not resolve to a complete configuration, so the feature stayed off. The route exists either way — the 404 comes from the handler, not from an unregistered path, which makes it easy to mistake for a missing build.

Check the startup log for:

```text
WARN image_storage.enabled is true but object storage is not fully configured; async image tasks are disabled  missing_keys=[...]
```

`missing_keys` names exactly which credentials were empty when the config was loaded.

Note that releases **before v0.1.161 silently dropped `IMAGE_STORAGE_ENDPOINT`, `_BUCKET`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY` and `_PUBLIC_BASE_URL`** when they were supplied only through the environment: those keys had no registered default, and viper cannot see an environment variable for a key it does not already know about. Deployments driven purely by `environment:` — which is what `deploy/docker-compose.yml` does by default — therefore reported `enabled: true` with empty credentials and 404'd on every async call. On an affected release the workaround is to also place the `image_storage` block in `/app/data/config.yaml` (copy it from `deploy/config.example.yaml`); once the keys exist in the file, the environment overrides apply normally.

Two further causes of a 404 that are unrelated to storage: the API key's group must be on the **OpenAI or Grok** platform (any other platform, or a key with no group at all, yields `Images API is not supported for this platform`), and a task may only be polled with the **same API key that submitted it** — polling with a different key of the same user returns `image task not found` by design.

## Submit a task

```bash
curl -i https://api.example.com/v1/images/generations/async \
  -H 'Authorization: Bearer sk-...' \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "gpt-image-1",
    "prompt": "A lighthouse during a winter storm",
    "size": "1536x1024"
  }'
```

The server stores the initial task in Redis and responds with `202 Accepted`:

```json
{
  "id": "imgtask_0123456789abcdef",
  "task_id": "imgtask_0123456789abcdef",
  "object": "image.generation.task",
  "status": "processing",
  "created_at": 1784092800,
  "expires_at": 1784179200,
  "poll_url": "/v1/images/tasks/imgtask_0123456789abcdef"
}
```

`Location` contains the polling path and `Retry-After: 3` provides the recommended polling interval.

## Poll a task

Use the same API key that submitted the task:

```bash
curl https://api.example.com/v1/images/tasks/imgtask_0123456789abcdef \
  -H 'Authorization: Bearer sk-...'
```

While work is in progress:

```json
{
  "id": "imgtask_0123456789abcdef",
  "task_id": "imgtask_0123456789abcdef",
  "object": "image.generation.task",
  "status": "processing",
  "created_at": 1784092800,
  "expires_at": 1784179200
}
```

When re-hosting upstream image URLs, downloads reject localhost, loopback,
private, link-local, carrier-grade NAT and other non-public destinations. Every
redirect is checked. Direct connections additionally validate the actual socket
IP to prevent DNS rebinding; environment-proxied downloads validate target DNS
before dispatch. A response must declare or sniff as an image. A rejected
destination or non-image payload fails the task without storing the response.
The existing size/time limits, trusted outbound filtering and date-path layout
remain in effect.

On success, `result` mirrors the synchronous image API body, except each image has been offloaded to object storage: `data[].url` points at the stored object and `b64_json` is stripped (so both URL and base64 upstream formats end up as compact stored links):

```json
{
  "id": "imgtask_0123456789abcdef",
  "task_id": "imgtask_0123456789abcdef",
  "object": "image.generation.task",
  "status": "completed",
  "http_status": 200,
  "image_url": "https://...",
  "result": {
    "created": 1784092923,
    "data": [{"url": "https://..."}]
  },
  "created_at": 1784092800,
  "completed_at": 1784092923,
  "expires_at": 1784179323
}
```

For URL responses, `image_url` mirrors the first `data[].url` for simple clients. On failure, the task reaches `failed` and exposes the original OpenAI-compatible error object where available:

```json
{
  "id": "imgtask_0123456789abcdef",
  "task_id": "imgtask_0123456789abcdef",
  "object": "image.generation.task",
  "requested_images": 2,
  "actual_images": 0,
  "status": "failed",
  "http_status": 502,
  "error": {
    "type": "api_error",
    "message": "Upstream request failed"
  },
  "created_at": 1784092800,
  "completed_at": 1784092923,
  "expires_at": 1784179323
}
```

All submit and poll responses include `Cache-Control: no-store`, preventing a CDN from caching the `processing` state. `requested_images` records the accepted `n` value and `actual_images` records the number of completed result images. A short upstream result remains completed and retains every successful image; the user console shows the mismatch instead of silently presenting it as a fulfilled count. Redis execution records expire 24 hours after their latest state update; `expires_at` describes that execution-state deadline, not deletion of PostgreSQL history or stored image objects. Presigned URL validity is configured separately. A task executes for at most 30 minutes.

The list reads persistent PostgreSQL history without filtering by `expires_at`,
and the detail endpoint falls back to that history once the Redis execution
record is gone, so a task stays readable after the 24-hour execution window.
Gateway reads re-sign the recorded original object keys and issue fresh
presigned links.
Object keys stay fixed for archived objects; changing the prefix only affects
objects written afterwards. Reads use the current endpoint/bucket and the saved
full object key, so changing storage location can make old objects unreadable.

The console lists every key of the signed-in user. The gateway endpoints
(`/v1/images/tasks…`) keep the stricter user-and-key pair, and the console uses
separate `/api/v1/image-tasks` routes that never accept an API key as the
ownership proof. Deleting or rotating a key therefore never hides history.

Gateway task ownership is scoped to both user and API key. Unknown task IDs and IDs owned by another key both return `404`, avoiding task-existence disclosure. Polling remains available when the completed generation used the key's remaining balance; normal authentication, disabled-key, user, IP, and group checks still apply.

Completed ZIP downloads first use Redis execution state and fall back to the
owner-scoped PostgreSQL history row when that execution key has expired. The
history stores the exact object keys as private server metadata; public and
administrator task responses never expose those keys. The fallback preserves
the original user plus API-key ownership check and does not reconstruct object
paths from the currently configured prefix.

ZIP reads use the currently configured storage client with those exact keys;
history does not retain an earlier endpoint or bucket. Changing that storage
location can make existing images unreadable even when their keys remain in
history. A valid current storage configuration and readable objects are still
required. Terminal history writes run independently of execution-cache writes.
Failed history writes are queued in PostgreSQL; when that same database cannot
accept a compensation row, an independent Redis hash without an execution TTL
retains the terminal record, including the gateway result. The retry worker
resumes after a restart and removes compensation only after history is saved.
Replays
update existing accepted history and cannot recreate deleted failed tasks.
This is index recovery, never generation replay, billing or capacity release.
If both persistence services fail, completion reports an error and logs the
failure; no permanent archive is claimed. Redis loss before a pending Redis-only
compensation reaches PostgreSQL can still lose that compensation.

## Signed-in console and read states

The single `/image-tasks` console preserves each panel's filters and pagination
when switching modes. `/async-image`, `/batch-image` and `/docs/batch-image`
redirect to the requested mode. A disabled requested mode displays its reason;
an available mode remains reachable. New submissions follow `can_submit` while
history follows `can_view`; loading capability never mounts an unauthorized
panel. Switching login/support targets clears capability and panel state and
rejects late responses. Both panels explain their different ownership rules.
The standard panel stops polling when unmounted and ignores its outstanding
responses. An in-flight poll or initial key/filter load cannot restart timers,
continue pagination, or issue follow-up history reads after the panel is gone.
Refreshing or changing its task list also invalidates earlier polls, so an old
processing snapshot cannot replace a newer result or restart obsolete polling.

Console routes use the authenticated user, never a client-supplied user ID:

```text
GET    /api/v1/image-tasks/modes
GET    /api/v1/image-tasks/filters
GET    /api/v1/image-tasks
GET    /api/v1/image-tasks/{task_id}
GET    /api/v1/image-tasks/{task_id}/download
DELETE /api/v1/image-tasks/{task_id}
```

`modes` returns independent `enabled`, `can_submit`, `can_view` and stable `reason`
fields. Reasons include `disabled`, `not_configured`, `no_eligible_key`,
`worker_disabled`, `no_channel` and `dependency_unavailable`. Expired/exhausted keys cannot
submit; a history dependency failure is not represented as an empty history.
Channel availability uses only local, schedulable account metadata and batch
account-type readiness; capability checks do not probe providers or reserve
execution capacity. Worker pause prevents batch submission before billing or
provider side effects.

Lists accept `platform`, exact `model`, `status`, `since`, `until`, `limit` and
`offset`. Times are absolute Unix seconds and use `[since, until)`; the console
converts its local date/time controls to those absolute instants. Limits are
1–100 (default 20), offsets are nonnegative, malformed pagination is rejected,
and sorting is `created_at DESC, id DESC`. Filter choices come only from the
current user's historical models/platforms, including retired models. The
`unknown` platform selects legacy rows without provable platform evidence.
Migration 313 clears migration 311's prefix guesses on pre-311 records; explicit
resolved platforms on later submissions remain intact.

Console history responses return task metadata and a `thumbnail_urls` array in
image order. An empty slot means the preview is unavailable. The list returns
small thumbnails with a 256px long-edge limit. Detail returns large thumbnails
with a 1024px long-edge limit, and list polling uses
`GET /api/v1/image-tasks/{task_id}?thumbnail=small`. Both views fit each full
image into the available space. Missing or unreachable thumbnails display a
placeholder. Console reads omit the provider result, Base64 and original image
URLs. They sign existing thumbnail keys locally and do not issue HEAD or GET
requests for original objects. The API-key gateway retains its existing result,
fresh original URLs and archive-read status contract.

Migration 319 adds a durable thumbnail queue. The worker starts with the
application and handles newly completed and historical archived tasks in
newest-first order. It claims one eligible task at a time per instance, reads
its exact archived keys, and writes separate versioned objects under the same
prefix. Thumbnails preserve aspect ratio and are never upscaled. Opaque
thumbnails use JPEG and transparent ones use PNG. The source is capped at
32 MiB (or the configured storage download limit, if lower) and 32 megapixels.
Uploaded variants are recorded independently so partial work can resume after
transient errors. Failed attempts are retried up to four times, 15 minutes
apart. Queue leases expire after two minutes if a worker exits mid-task.
Thumbnail work has no effect on original objects, generation state or billing.

`archive_status` describes the saved original index. Console `read_status`
describes preview link availability, with `thumbnail_unavailable` for absent
variants. `thumbnail_pending` indicates that missing variants are queued. The console
polls for thumbnails for two minutes after a task completes. Refreshing the
history loads any previews that were backfilled later.
`download_available` describes a complete original key index independently of
preview availability. The user downloads originals using the ZIP endpoint,
which still requires readable objects and enforces the 16-image, 128 MiB and
two-minute limits and one concurrent download per user per service instance.
Panel rate limits remain in force. Authorized terminal history and ZIP reads
remain available during Redis outages. Failed-task deletion requires the
atomic Redis-first failed-state check. If processing history has no execution
record, `execution_status: unconfirmed` preserves uncertainty without
resubmitting provider work.

Administrator assistance has only the corresponding GET routes under
`/api/v1/admin/support/users/{user_id}/image-tasks`. The separately validated target
scopes ordinary history, including deleted-key rows; the real administrator
remains the audit actor. No assistance mutation route is registered. Batch
assistance keeps its existing key-scoped routes.

## Delete a failed task

The user task list shows a delete action only for failed rows. The same action is available through the API with the API key that created the task:

```bash
curl -i -X DELETE \
  https://api.example.com/v1/images/tasks/imgtask_0123456789abcdef \
  -H 'Authorization: Bearer sk-...'
```

A successful deletion returns `204 No Content` and removes both the PostgreSQL `async_image_tasks` history row and the Redis `image_task:{task_id}` execution key. An already expired or absent Redis key still counts as success. The service atomically removes Redis first only while its current status is still `failed`; if Redis is unavailable, it returns `503` and leaves the history row intact so the operation can be retried.

Only `failed` tasks can be deleted. Deleting an owned `processing` or `completed` task returns `409`. A missing task, a task owned by another user, or a task created by another API key of the same user all return the same `404` response. List, detail, download, and deletion skip subscription, quota, and expiration enforcement so users can manage existing task data after billable access ends. Credential parsing, hard-disabled-key, user-state, IP, group, and ownership checks still apply.

The standard task page has no API-key history filter. It reads every task owned
by the signed-in user, including records created by expired, exhausted, disabled
or deleted keys; deleted-key rows are labeled. The new-task form still requires
an active, unexpired, non-exhausted OpenAI/Grok or Composite key with
image-generation permission. Composite submissions still require a supported
concrete OpenAI/Grok route; the permission never adds a new provider path.
The batch panel retains its existing key selection and key-scoped ownership.

Deleting a task record never scans or deletes S3-compatible object storage. In particular, no object key is reconstructed from the active prefix. Object lifecycle and cleanup remain the responsibility of the configured bucket policy.

## Gemini and Vertex batches

Batch generation supports `gemini_api` (Gemini API-key accounts and JSONL file
batches) and `vertex` (Gemini service-account accounts, Vertex
`BatchPredictionJob` and managed GCS JSONL). PostgreSQL is authoritative;
Redis supplies queue wakeups, retries, locks and download limits. Provider
filenames, job names, storage paths, signed URLs and credentials are private.
Image and ZIP downloads are proxied through Sub2API Plus.

### Batch API

```text
POST   /v1/images/batches
GET    /v1/images/batches
GET    /v1/images/batches/models
GET    /v1/images/batches/{id}
GET    /v1/images/batches/{id}/items
GET    /v1/images/batches/{id}/items/{custom_id}/content
GET    /v1/images/batches/{id}/download
POST   /v1/images/batches/{id}/cancel
DELETE /v1/images/batches/{id}
DELETE /v1/images/batches/{id}/outputs
```

Authenticate with a Sub2API Plus API key. Every job read, item, download,
cancellation and deletion is scoped to both its user and submitting API key.
The model list uses eligible accounts in the key's group, available pricing and
the group model allowlist; listing a model does not reserve provider capacity.

Submit JSON, optionally with `Idempotency-Key`:

```json
{
  "model": "gemini-2.5-flash-image",
  "provider": "gemini_api",
  "items": [
    {"custom_id": "cover", "prompt": "A winter lighthouse", "output_count": 2}
  ],
  "image_size": "1K",
  "response_mime_type": "image/png"
}
```

Submission returns the public batch object with HTTP 200. It includes `id`,
`object: image.batch`, `status`, model/provider, item/success/failure counts,
estimated/actual cost and lifecycle timestamps. Reusing an idempotency key with
the same normalized payload returns its job; a changed payload is a conflict.
An omitted or whitespace-only `task_name` gets a display label when a new job is
created; that generated time does not enter the request fingerprint. Explicit
names remain part of the payload, so changing or removing one is a conflict.
Earlier unnamed jobs can retain a fingerprint containing their generated label
and still return a conflict on retry; use the existing batch ID to query or manage
those jobs. Stored fingerprints and billing holds are not rewritten.
Optional `task_name` labels the job; `parent_batch_id` links an owner-scoped
retry to its original batch. Lists support `status`, `task_name`, `downloaded`,
`from`, `to`, `limit` and `cursor`; item lists support `status`, `limit` and
`cursor`. Item content accepts a zero-based `image_index`.

`output_count` defaults to 1 and expands each item into separate provider JSONL
requests with IDs such as `cover_01` and `cover_02`. These counts and limits are
applied after expansion:

| Limit | Current default |
| --- | --- |
| Outputs per original item / per batch | 4 / 200 |
| Reference images per Flash / Pro image item | 3 / 14 |
| Reference attachments per batch | 1,000, counting repeats |
| Decoded inline reference bytes per batch | 128 MiB, counting repeats |
| ZIP items / bytes per download | 200 / 512 MiB |
| Download duration / concurrent downloads per user | 600 seconds / 1 |

Split larger workloads before submission. Per-item optional `reference_images`
entries accept `id`, `type`, `mime_type` and exactly one of `data` (base64
without a data-URL prefix) or `file_uri` (an internal `gs://` reference).
Supported MIME types are PNG, JPEG and WebP. Current request validation accepts
only `1K`/default image size; `2K` and `4K` are rejected.

Public states are `queued` (internal created/uploading/submitted), `running`,
`processing_results` (indexing), `settling`, `completed`, `failed`, `cancelled`
and `output_deleted`. Record deletion is allowed only after processing ends;
it hides the record from the user view without replacing provider cleanup or
billing. Output deletion is separate and requires completed results. Manual
or TTL output cleanup changes completed jobs to `output_deleted`; later
downloads return `410 BATCH_IMAGE_OUTPUT_DELETED`.

### Enablement and configuration

Enable Google-side APIs and billing/prepayment first. For Vertex, configure a
fixed managed bucket and grant the runtime and Vertex service agent the required
bucket permissions. Sub2API Plus switches do not grant Google-side access.

Enable *Allow new batch image jobs* in **Admin → Settings → Image Tasks**, or set
`batch_image.enabled` (`BATCH_IMAGE_ENABLED`) as the deployment default when no
administrator value has been saved. Then enable image generation and
`allow_batch_image_generation` on the intended **Gemini** group. Enable
`batch_image.queue_enabled` for Redis workers to poll/index/settle accepted
jobs. All of these default to false. The administrator switch governs new
submissions only; workers reserve specific jobs from Redis and are unaffected,
and they do not scan PostgreSQL as a polling queue.

This provider batch API remains restricted to Gemini balance groups; Composite
and subscription groups cannot enable it. The new platform/model selling
policy does not broaden that eligibility. For an eligible submission, the
customer unit price preserves the historical formula: base image price ×
resolved image selling multiplier × selected account multiplier × batch
discount. The balance hold uses the same product with the hold multiplier in
place of the discount, clamped to at least the discount. These amounts and the
resolved selling-policy evidence are stored at submission and reused on
recovery and settlement; later configuration edits do not reprice the job.
This account-adjusted batch formula is distinct from the ordinary inference,
media and cache paths, where account multipliers do not change customer charges.

The `batch_image` configuration also owns these defaults:

| Settings | Defaults |
| --- | --- |
| `max_items_per_job_default` / `max_items_per_job_trial` | 200 / 50 |
| `max_prompt_chars_per_item` | 8,000 |
| `default_response_mime_type` / `default_image_size` | `image/png` / `1K` |
| `input_retention_after_terminal_hours` | 24 |
| `output_retention_after_terminal_hours` / `output_retention_max_days` | 72 hours / 7 days |
| `cleanup_interval_minutes` / `cleanup_batch_size` | 30 / 100 |
| `job_lock_ttl_seconds` / `stale_active_after_seconds` | 300 / 600 |
| `default_requeue_delay_seconds` / `error_retry_delay_seconds` | 30 / 60 |
| `vertex_enabled` / `vertex_location` | false / `global` |
| `vertex_managed_gcs_prefix` | `batch-image/{env}/{batch_id}` |

Successful settlement sets `output_expires_at` using the configured output
retention (72 hours by default). Background cleanup selects due records and
deletes their provider outputs; download admission checks the persisted job
state rather than rejecting solely because that timestamp has passed. The
deadline is not an exact 72-hour download cutoff, and provider-side expiry,
account access failures or manual deletion can make results unavailable earlier.
`output_retention_max_days` is declared with default 7 but is not currently
applied as a hard cap by the settlement or cleanup implementation.

Set `vertex_project_id` and `vertex_managed_gcs_bucket` when using Vertex.
Complete queue keys, limits, retention and provider defaults are maintained in
[`BatchImageConfig` and its defaults](../backend/internal/config/config.go).
Configure bucket lifecycle/soft delete deliberately to avoid storage retained
after application cleanup. The compatibility `x-goog-api-key` header expects a
Sub2API Plus key, not a plain Google key.

### Billing and security

Admission snapshots the output-image price and applicable multipliers, estimates
cost and reserves a hold. Settlement follows indexing and charges only successful
images against that snapshot. Reference-image input may incur provider costs,
but there is no separate user-facing reference surcharge. Failed items are not
charged. Settlement uses `batch_image_settlement:{batch_id}` and is idempotent;
bounded settlement retries release the remaining hold through the idempotent
release path on final failure. Pricing is operator-configured; example amounts
are not a production price guarantee.

Submission retains the canonical ingress audit before account selection,
holds and provider writes. Provider requests retain the credential-owner
identity and signing rules in [Outbound Identity](OUTBOUND_IDENTITY.md).
Provider cleanup uses server-generated refs and prefix-safe deletion only.
Public responses and logs never contain provider credentials, service-account
JSON or image base64; PostgreSQL stores metadata, not image bytes.

Gemini `CreateBatch` and Vertex `CreateBatchPredictionJob` commit dispatch
evidence only when the final creation request is handed to the HTTP transport.
Uploads, GCS writes, token requests, status polling, listing, cancellation and
deletion never create or overwrite the task snapshot. A successful submission
persists the allowlisted snapshot atomically in the nullable
`batch_image_jobs.outbound_metadata` JSONB column (migration 329), and
settlement copies it into `usage_logs.outbound_metadata`. A submission that
does not succeed writes no snapshot; a successful submission without a
committed snapshot records NULL with a structured diagnostic and never infers
identity from account settings or inbound headers. Legacy jobs and their
settlement rows remain NULL and are not backfilled.

Official setup references: [Gemini API keys](https://ai.google.dev/gemini-api/docs/api-key),
[Gemini Batch API](https://ai.google.dev/gemini-api/docs/batch-api),
[Gemini image generation](https://ai.google.dev/gemini-api/docs/image-generation)
and [Vertex batch inference](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/batch-inference).


Async image submissions also reserve a PostgreSQL unfinished-task record shared
with batch images and asynchronous videos for the same user. A 202 response
releases only the HTTP execution slot. The detached worker acquires its own
execution slot and marks its unfinished reservation uncertain before execution.
Only a successful response containing an actual image URL or base64 output
confirms provider completion. A timeout, transport failure, panic or empty output
can mark the local task failed while the upstream outcome remains unknown;
viewing or deleting that failed history does not release the unfinished-task
record. Image output followed by an object-storage failure still proves that
provider execution ended and releases capacity. Uncertain records have no TTL
and need confirmed evidence for reconciliation; see [GATEWAY_TASK_LIMITS.md](GATEWAY_TASK_LIMITS.md).

A process restart does not automatically replay in-process image workers.
Existing processing history is conservatively included in migration 300. Do not
interpret a local failure, result expiry or a task-history deletion as proof of
upstream completion.
