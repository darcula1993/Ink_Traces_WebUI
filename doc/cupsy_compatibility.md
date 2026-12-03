# Cupsy Seedance 2.5 & Seed Audio Compatibility

Verified against `https://cupsy.io` on 2026-08-22, updated on 2026-12-02 for
`seedance-2.5` / `seedance-2.5-moderated` `4k` resolution and `mp4`/`mov` output
format support, and `seed-audio-1.5` audio/video-alignment/subtitle/PCM support.
Secrets and signed URLs are intentionally omitted.

## Seed Audio 1.0

- Model id: `seed-audio-1.0`.
- Asynchronous endpoints: `POST /v1/audio/generations`, status and content at
  `/v1/audio/generations/{id}` and `/v1/audio/generations/{id}/content`.
- Output formats: `mp3` (default), `wav`, `ogg_opus`; sample rates: 8, 16, 24,
  32, 44.1, and 48 kHz; maximum generated duration: 120 seconds; maximum prompt
  length: 3,000 Unicode code points.
- Inputs are text-only, up to three ordered audio/speaker references, or one
  image reference. Audio and image references cannot be mixed, and video
  references are not supported.
- Custom `subtitle_format` is not supported on `seed-audio-1.0` and is never
  sent in `audio_config`.
- Generated audio remains a short-lived artifact at Cupsy and is downloaded to
  local task storage. It is not automatically imported into Cupsy Assets.

## Seed Audio 1.5 (2026-12-02)

Verified against Cupsy `/v1/models` and API Reference on 2026-12-02:

- Model id: `seed-audio-1.5` (coexists with `seed-audio-1.0` on Cupsy audio
  profiles; empty profile model setting remains `seed-audio-1.0` for backward
  compatibility).
- Asynchronous endpoints: `POST /v1/audio/generations`, status at
  `/v1/audio/generations/{id}`, audio content at `/v1/artifacts/{id}/content`
  (fallback `/v1/audio/generations/{id}/content`), and subtitle download at
  `subtitle_url` / subtitle artifact / `/v1/audio/generations/{id}/subtitle`.
- Prompt limit: up to 10,000 Unicode code points. Maximum generated duration:
  360 seconds.
- Output formats: `wav` (standalone default), `mp3`, `pcm` (`audio/pcm`), and
  `ogg_opus` (`audio/ogg`).
  - Sample rates: 8,000 / 16,000 / 24,000 / 32,000 / 44,100 / 48,000 Hz.
  - **OGG Opus constraint**: `ogg_opus` on `seed-audio-1.5` requires
    `sample_rate == 48000` (other sample rates are rejected with HTTP 400).
  - **Raw PCM handling**: completed `audio.pcm` outputs are persisted with MIME
    `audio/pcm`, registered into `生成历史/音频` via the server-trusted generated
    path (`origin='generated'` + `trusted_mime='audio/pcm'` + `.pcm`), skipping
    `ffprobe` metadata probing. Untrusted `.pcm` user uploads remain strictly
    rejected by container/magic detection.
- Reference rules:
  - Text-only (`reference_mode='none'`).
  - Image reference (`reference_mode='image'`): exactly 1 image; cannot be mixed
    with preset speaker, audio, or video references.
  - Audio / voice + optional video alignment (`reference_mode='audio'`): up to 6
    audio/speaker references total (preset speaker counts as 1) plus up to 1
    video reference (`{'video_url': 'asset://...'}`). Zero audio + 1 video is
    also accepted.
  - Video-only alignment (`reference_mode='video'`): 1 video reference
    (`.mp4` / `.mov` imported via Cupsy Assets, sent as `{'video_url': uri}`),
    optionally paired with a preset speaker; cannot be mixed with image
    references.
  - Reference ordering sent to Cupsy: preset `speaker` first (if set), followed
    by ordered `image_url` / `audio_url` / `video_url` entries.
- Subtitles (`enable_subtitle=true`):
  - `audio_config.subtitle_format` accepts `srt` (default) or `jsonl` and is
    sent **only** for `seed-audio-1.5` when `enable_subtitle` is true.
  - Subtitle download resolves `payload.subtitle_url` first (forwarding Cupsy
    `Authorization` header **only** when same-origin with the configured Cupsy
    endpoint), then a subtitle artifact in `payload.artifacts`, then
    `/v1/audio/generations/{id}/subtitle`.
  - Downloaded subtitles are streamed with a 10 MiB cap to `subtitle.srt` /
    `subtitle.jsonl` inside the task output directory, registered as
    `output_subtitle` (not imported into the global media library, cleaned up on
    permanent task purge), and exposed via `GET /api/tasks/{id}/subtitle` and
    `GET /api/canvas/media/{media_id}/subtitle` (with `?meta=1` silent check and
    `?download=1` attachment download, UTF-8 MIME + `X-Content-Type-Options: nosniff`).
  - HTTP 404 / 204 or empty subtitle responses (e.g. instrumental-only tracks)
    are treated as non-fatal and complete the audio task without a subtitle;
    HTTP 429 / 5xx / transport errors trigger worker retry. Raw external
    `subtitle_url` values are never persisted to task results or error strings.
- Billing & cost estimation: Cupsy documents two millisecond-based pricing tiers
  for `seed-audio-1.5` (with vs. without video reference), without published
  unit dollar rates; accordingly, cost estimates and the cost ledger continue to
  report `seed-audio-1.5` cost as unknown (`estimate_usd: null`, never `$0`).

## Model contract

`GET /v1/models` reports the following contract for `seedance-2.5`:

- `seedance-2.5`: standard model.
- `seedance-2.5-moderated`: the same declared capabilities with enhanced moderation.

| Capability | Cupsy behavior |
| --- | --- |
| Resolutions | `480p`, `720p`, `1080p`, `4k` (protocol value is lowercase `'4k'`; verified 2026-12-02, Cupsy `seedance-2.5` & `seedance-2.5-moderated` only; BytePlus Ark continues to reject `4k`) |
| Ratios | `16:9`, `4:3`, `1:1`, `3:4`, `9:16`, `21:9`, `adaptive` |
| Durations | Whole seconds from 4 through 30; default 5 |
| Content types | `text`, `image_url`, `video_url`, `audio_url` |
| Asset roles | `first_frame`, `last_frame`, `reference_image`, `reference_video`, `reference_audio` |
| `generate_audio` | Supported |
| `watermark` | Supported |
| `output_format` | Supported (`mp4` default, `mov` -> `video/quicktime`, verified 2026-12-02; sent on `POST /v1/videos`) |
| `seed` | Explicitly unsupported |
| `camera_fixed` | Explicitly unsupported |
| `duration=-1` | Passed through by explicit product choice; the provider may reject it with `422 validation_failed` |
| `frames` | Not declared; do not send |
| `return_last_frame` | Not declared; accepted but ignored in a live generation test |
| `callback_url` | Not declared; do not send |
| `priority` | Not declared; do not send |
| `execution_expires_after` | Not declared; do not send |

The customer pricing catalog version `2026-08-20-text-json-object` defines a
separate 1080p tier for both models, and the 2026-12-02 update adds the `4k`
tier (no 1080p promotional discount applies to `4k`):

- `480p` / `720p`: USD 10.70 (without video input) and USD 6.40 (with video
  input) per million completion tokens.
- `1080p`: USD 11.70 (without video input) and USD 7.00 (with video input) per
  million completion tokens.
- `4k` (verified 2026-12-02): USD 4.70 (without video input) and USD 2.90 (with
  video input) per million completion tokens. Official 4K pixel dimensions:
  `16:9` 3840×2160, `4:3` 3326×2494, `1:1` 2880×2880, `3:4` 2494×3326, `9:16`
  2160×3840, `21:9` 4398×1886.

The enhanced-moderation model (`seedance-2.5-moderated`) uses the same rates
and `4k` / `mov` capabilities as `seedance-2.5`. BytePlus Ark video endpoints
(`seedance-2.0` and `seedance-2.5`) do **not** enable `4k` and continue to
reject it with HTTP 400.

Completed `.mov` (`video/quicktime`) outputs are stored locally as `video.mov`
with MIME type `video/quicktime`, registered into `生成历史/视频` preserving the
`.mov` container and MIME type, and supported end-to-end by library preview,
download, cover thumbnail extraction, and canvas node write-back.

Unknown fields were not rejected ahead of an intentionally invalid ratio, so
acceptance alone does not prove that Cupsy honors them. The adapter therefore
sends only capabilities declared by `/v1/models`.

A live `480p`, four-second, no-audio generation with
`return_last_frame=true` completed successfully. Its final response contained
one `video/mp4` artifact and a video content URL, with no image artifact or last
frame URL. The content endpoint also returned only `video/mp4`. Cupsy therefore
accepts but does not honor this parameter as of the verification date.

Completed outputs are downloaded through `/v1/artifacts/{id}/content`, which
redirects to object storage. The task-specific video content proxy can transfer
large files very slowly despite continuing to return data, so it is retained
only as a compatibility fallback when the response has no artifact id. The
downloaded byte count is checked against the artifact's declared `size_bytes`
before a task is marked complete.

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
body must include both `type` and `source_url`. This deployment uses HTTPS on
the public IP. Reference images carrying a non-identity EXIF Orientation tag
(2..8) are baked upright into the staged Cupsy asset copy before import (keeping
JPEG/WebP compact and stripping non-RGB ICC profiles on RGB conversion), while
plain images keep zero-copy hard links and global library originals remain
untouched. Generated video results remain task outputs: they are downloaded to
local storage and are never imported into Cupsy Assets.

## Seedream 5.0 Pro images (2026-10-27)

The independent `cupsy` image endpoint uses `seedream-5.0-pro` and shares the
`providers.cupsy` account (`api_key`, `endpoint`, `request_timeout_seconds`) and the
`deployment.cupsy_source` public asset source with video and audio (config v2). The image
polling limit lives at `generation.image.cupsy.poll_max_attempts`.

The live `/v1/models` response and portal API reference confirm
`POST /v1/images/generations`, PNG/JPEG output, watermark control, and image
references through the `image` array of `asset://` URIs. The UI exposes 1K/2K
presets for 1:1, 4:3, 3:4, 16:9 and 9:16. Cupsy preset pixel dimensions are
mapped independently of Ark. Custom dimensions are enabled per the requested
integration, with the same multiple-of-16, pixel-count, and aspect-ratio checks
as the official Seedream endpoint. The public model listing enumerates presets
but does not document custom-size bounds; no paid live generation was run.

Auto size, background control and layer decomposition are not sent to this
endpoint.

HTTP 202 means generation continues remotely. Persist the exact body and a
unique idempotency key before submission, then replay them after Retry-After
to retrieve the final image response. Transport failures use that same key.
The worker releases its execution slot between requests and resumes polling
after restart. Local cancellation stops result retrieval; the public image API
does not document a remote cancellation operation.

Generated image bytes are saved locally without re-encoding; only thumbnails
are transformed. Generated outputs are never imported as Assets. Unit tests
mock generation, downloads, 202 replay and timeouts to avoid paid requests.
