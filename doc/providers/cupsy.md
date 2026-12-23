# Cupsy: Seedance, Seedream and Seed Audio

Reference for the Cupsy adapter (`https://cupsy.io`): model limits, prices, request
rules and how references reach the provider. Secrets and signed URLs are omitted.

| Topic | Last checked | Basis |
| --- | --- | --- |
| Seedream 5.0 Pro | 2026-10-27 | `/v1/models`, portal API reference |
| Seedance 2.5 and 2.5 Moderated | 2026-12-02; automatic duration 2026-12-19 | `/v1/models`, pricing catalog, one live 480p test |
| Seed Audio 1.0 | 2026-08-22 | API reference |
| Seed Audio 1.5 | 2026-12-02 | `/v1/models`, API reference |
| Seedance 2.6 | 2026-12-19 | `/v1/models`, [API reference](https://cupsy.io/portal/api-reference) |
| Asset listing | 2026-12-22 | One read-only `GET /v1/assets` request |

Automated tests use simulated provider responses. Apart from the live test noted
under [Seedance 2.5](#seedance-25), no paid generation was run for this page.

All models share one account (`providers.cupsy`: key, endpoint, 120 second request
timeout) and one public [reference source](#asset-contract).

## Video at a glance

| Capability | Seedance 2.5, 2.5 Moderated | Seedance 2.6 |
| --- | --- | --- |
| Model ID | `seedance-2.5` (default), `seedance-2.5-moderated` | `seedance-2.6` |
| Resolution | `480p`, `720p`, `1080p`, `4k` | `720p` (default), `1080p`, `4k` |
| Duration | Automatic (`-1`) or 4–30 whole seconds; the form starts at 5 | Automatic (default) or 4–30 whole seconds |
| Ratio | `adaptive`, `16:9`, `4:3`, `1:1`, `3:4`, `9:16`, `21:9` | Same; `adaptive` is the default |
| Format | `mp4` (default), `mov` | `mp4` (default), `mov` |
| References | 30 images, 10 videos, 10 audio files | Same, and video and audio must each total 30 seconds or less |
| Generated audio | On by default | Off by default |
| Watermark | Declared by Cupsy, never requested by Ink Traces | Optional, off by default |

Prices are USD per million completion tokens, without / with video input:

| Resolution | Seedance 2.5, 2.5 Moderated | Seedance 2.6 | 2.6 reserved tokens |
| --- | ---: | ---: | ---: |
| `480p` | 10.70 / 6.40 | — | — |
| `720p` | 10.70 / 6.40 | 11.70 / 7.00 | 1,300,000 |
| `1080p` | 11.70 / 7.00 | 12.80 / 7.70 | 3,000,000 |
| `4k` | 4.70 / 2.90 | 5.20 / 3.20 | 12,000,000 |

A reservation is a provider limit, not a measure of consumption. Cupsy publishes no
token formula. Ink Traces estimates
`(output seconds + input video seconds) × width × height × 24 / 1024`. Automatic
duration gives a 4–30 second range, adaptive framing uses 16:9, an unreadable video
counts as 5 seconds, and total video input is clamped to 4–30 seconds. Five seconds
of 4K 16:9 on 2.6 without video input is 972,000 tokens, or USD 5.0544. Actual
charges come from Cupsy.

4K pixel sizes: `16:9` 3840×2160, `4:3` 3326×2494, `1:1` 2880×2880, `3:4` 2494×3326,
`9:16` 2160×3840, `21:9` 4398×1886.

Request rules for both families:

- `video_mode` is `keyframe` (optional first and last images) or `reference` (mixed media).
- In reference mode `omni_reference_task_type` is `auto` (default), `reference`, `edit`
  or `extend`. Editing requires `ratio=adaptive` and `duration=-1`.
- Asset roles are `first_frame`, `last_frame`, `reference_image`, `reference_video`
  and `reference_audio`.
- `fast`, `seed`, `camera_fixed`, `frames`, `return_last_frame`, `callback_url`,
  `priority` and `execution_expires_after` are not sent. Cupsy accepts some unknown
  fields without honoring them, so the adapter sends only declared capabilities.

## Seedance 2.6

Use platform v2.10.0 or later and, for MCP, client 0.2.0 or later. On the
video page or a video node, choose Cupsy and then Seedance 2.6. Compatible settings
are kept when you switch models; a previous 480p selection becomes 720p.

To discover options without submitting, use the authenticated platform route
`GET /api/video/provider` and read
`providers.cupsy.model_capabilities["seedance-2.6"]`. Agent clients can use
`list_models` and [estimate_cost](../../mcp-server/README.md#4-先做无费用验证).

Local video and audio durations must be readable. Repeated references count each time.

Example JSON for **one billable task** using a logged-in Ink Traces session at
`POST /api/video/generate`. The Worker submits to Cupsy `POST /v1/videos`.
If the response is lost, check the task list before considering another submission.

```json
{
  "provider": "cupsy",
  "model": "seedance-2.6",
  "prompt": "Slow camera pan across a quiet harbor at sunrise",
  "duration": 5,
  "ratio": "16:9",
  "resolution": "720p",
  "output_format": "mp4",
  "generate_audio": false
}
```

## Seedance 2.5

`seedance-2.5-moderated` has the same capabilities and rates as `seedance-2.5`, with
enhanced moderation.

In a live `480p`, four-second, silent generation, `return_last_frame=true` was
accepted but returned only one `video/mp4` artifact and no last frame.

Completed `.mov` files keep their container and `video/quicktime` type in the library,
preview, download and canvas.

## Video downloads

Completed outputs are downloaded through `/v1/artifacts/{id}/content`, which redirects
to object storage. The task-specific content proxy can be very slow, so it is used only
when the response has no artifact ID. The byte count is checked against the declared
`size_bytes` before a task is marked complete.

## Seed Audio

| Capability | Seed Audio 1.0 | Seed Audio 1.5 |
| --- | --- | --- |
| Model ID | `seed-audio-1.0` (default) | `seed-audio-1.5` |
| Prompt | 3,000 Unicode code points | 10,000 Unicode code points |
| Longest output | 120 seconds | 360 seconds |
| Formats | `mp3` (default), `wav`, `ogg_opus` | `wav` (default), `mp3`, `pcm`, `ogg_opus` (48 kHz only) |
| Sample rates | 8, 16, 24, 32, 44.1 and 48 kHz | Same |
| References | Up to 3 audio files or voices, or 1 image | Up to 6 audio files or voices plus 1 MP4/MOV video, or 1 image |
| Subtitles | Not supported | `srt` (default) or `jsonl`, when `enable_subtitle` is true |
| Price (USD per output minute) | Unknown | 0.15, or 0.90 with a video reference |

- A preset voice counts as one audio reference and is sent first. Images cannot be
  mixed with voices, audio or video. On 1.5 a video can be used without audio.
- Cupsy bills 1.5 in two tiers, with and without a video reference, but publishes no
  unit price. Estimates use the BytePlus list price. Before a run they show the maximum
  (6 minutes, or the length of the reference video); afterwards they use the actual
  output length. 1.0 has no published price and stays unknown rather than zero.
- Submit with `POST /v1/audio/generations` and poll `/v1/audio/generations/{id}`.
  Audio comes from `/v1/artifacts/{id}/content`, then
  `/v1/audio/generations/{id}/content`.
- Subtitles come from `subtitle_url`, then a subtitle artifact, then
  `/v1/audio/generations/{id}/subtitle`. The `Authorization` header is sent only to
  the configured Cupsy origin. Files are capped at 10 MiB, and external URLs are never
  stored.
- An empty, 204 or 404 subtitle response completes the task without subtitles. HTTP
  429, 5xx and transport errors are retried.
- Raw PCM output is stored as `audio/pcm`. PCM uploads from users are rejected.

## Asset contract

All Cupsy generation references are durable Assets. The application does not
send Base64 or direct HTTPS references in a video request.

Observed lifecycle:

1. `POST /v1/assets` returns `202`, `status=pending`, an `asset_...` id,
   `asset://asset_...` URI, and an import task id.
2. `GET /v1/assets/{id}` returns `status=active`, `usable=true`, MIME type, and
   size after Cupsy has fetched the source URL.
3. `GET /v1/assets/{id}/content` returns a temporary `307` redirect.
4. `DELETE /v1/assets/{id}` returns the Asset with `status=deleted`.

The source URL must be publicly reachable over HTTP or HTTPS and the create
body must include both `type` and `source_url`. Configure the
[public origin](../../INSTALL.md#5-optional-https-for-public-sources) before using references.
Images with an EXIF rotation tag are baked upright in the copy sent to Cupsy. Library
originals are untouched. Generated results are saved locally and never imported into
Cupsy Assets.

`GET /v1/assets` returns every asset visible to the API key, newest first, as
`{object, data}`. Each item has `id`, `type`, `status`, `usable`, `mime_type`,
`size_bytes`, `asset_uri`, `created_at` and `updated_at` (epoch seconds). There is no
name and no paging: `limit=25` still returned every item. The client keeps sending
`limit` and `offset` and follows `has_more` in case paging is added.

The Cupsy remote page merges this list with local records by asset id, so assets
uploaded elsewhere also appear. Interface profiles that share an endpoint and key count
as one account. An asset may be referenced when the current key can see its id, even if
it was uploaded through another profile or an older key. If that cannot be confirmed,
the request is refused before a task is created. Assets without a local file are proxied
through the backend and stored locally, without a new upload, the first time they are
referenced.

List and content reads run in background threads with one attempt and an overall
time limit. A request thread waits only briefly, at most three wait at once, and
the page shows local records while a slow account is still being read. An asset is
marked deleted locally only after Cupsy confirms the deletion, or after the account
that owns it reports that the asset no longer exists.

## Seedream 5.0 Pro images

| Capability | Behavior |
| --- | --- |
| Model | `seedream-5.0-pro`, fixed |
| Presets | 1K and 2K for 1:1, 4:3, 3:4, 16:9 and 9:16, with Cupsy's own pixel sizes |
| Custom size | Multiples of 16, 921,600–4,624,220 pixels, aspect ratio 1:16–16:1. Cupsy does not document these bounds. |
| References | Up to 10, sent as `asset://` URIs in the `image` array |
| Output | PNG or JPEG, optional watermark |
| Price | USD 0.045 per image, or 0.09 above 2,610,000 pixels. The first reference is free, then 0.003 each. |
| Not available | Automatic size, background control, layer decomposition |

`POST /v1/images/generations` may return HTTP 202 while generation continues. The exact
body and a unique idempotency key are saved before submission and replayed after
`Retry-After` to retrieve the result. Transport failures use the same key. The Worker
releases its slot between requests and resumes after a restart. The polling limit is
`generation.image.cupsy.poll_max_attempts`. Local cancellation stops result retrieval;
the public image API documents no remote cancellation.

Image bytes are saved without re-encoding. Only thumbnails are transformed.
