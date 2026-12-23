# Ink Traces WebUI

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-2ea44f?style=flat-square" alt="License: MIT" />
  <img src="https://img.shields.io/badge/version-2.10.0-1f6feb?style=flat-square" alt="Version 2.10.0" />
  <img src="https://img.shields.io/badge/stack-React%2018%20%2B%20Flask%20%2B%20SQLite-24292f?style=flat-square" alt="Tech Stack: React 18 + Flask + SQLite" />
  <img src="https://img.shields.io/badge/python-3.10%2B-3776ab?style=flat-square" alt="Python 3.10+" />
  <img src="https://img.shields.io/badge/node-18%2B-339933?style=flat-square" alt="Node.js 18+" />
</p>

<p align="center">
  <strong>A self-hosted workspace for generating images, video and audio, and editing layers. Organize your work by project, canvas and node.</strong>
</p>

<p align="center">
  English · <a href="./doc/README.md">中文</a> · <a href="./CHANGELOG.md">Changelog</a> · <a href="./INSTALL.md">Installation Guide</a>
</p>

<p align="center">
  <img src="./Banner.png" alt="Ink Traces WebUI Banner" width="100%" />
</p>

<p align="center">
  <img src="./screenshot.png" alt="Ink Traces WebUI Workspace Screenshot" width="100%" />
</p>

## Getting started

[Install and configure](INSTALL.md) · [Upgrade from 2.9.0](INSTALL.md#from-290-to-2100) · [Supported providers](#supported-providers) · [Layer Studio](doc/layer-studio.md)

Ink Traces organizes work into **projects, canvases and nodes**. A project can hold several canvases. Each image, video or audio node has its own prompt, provider profile, settings and references. You can also use the standalone tools without setting up a canvas.

## Quick Start

Use Python 3.10+, Node.js 18 or 20+, npm, `ffmpeg` and `ffprobe`. The shell scripts use `setsid` and `lsof`. On a fresh checkout, run the following from the repository root.

```bash
python3 -m venv .venv
. .venv/bin/activate
./setup.sh
```

Setup creates `config.json` if missing. Configure sign-in before allowing network access. Add a provider profile in **Interface Management** after startup, or set initial credentials in `config.json` before the first launch. Keep that file and the SQLite database private.

Check that the configured ports are free. The startup script can terminate processes on those ports. On shared hosts, read the [service instructions](INSTALL.md#4-start-and-stop) first.

```bash
python3 server/config_v2.py check
./start.sh
```

Open <http://localhost:4545> on the host with the default UI port. Check the estimate before generating. Provider calls can incur charges.

## Create and review on a phone

| Tab | What you can do |
|---|---|
| Create | Choose image, video or audio. Write a prompt or open the prompt library. Open **References** to add media or **Settings** to choose a model and output options. Tap the estimate for details. |
| Canvas | Tap a node to edit its prompt and settings. Use **Add reference** to choose another node, then run the selected node when ready. |
| Library | Tap a thumbnail to preview it. Long-press to select several assets in the three-column gallery. |
| Tasks | Search, filter, review and reuse tasks. Some errors offer a shortcut to the relevant setting. |
| Me | Open provider profiles, usage, Trash and Layer Studio. |

Create and Tasks share **80 px rows and 56 × 56 px previews**. Collapse the composer to see more rows. Each task occupies one row, including tasks with several images. Tap the thumbnail or prompt to review full screen. Swipe between images, double-tap or pinch to zoom and tap to hide the controls. Use the play button to listen to audio or tap the waveform to open details.

Reuse restores inputs and leaves generation up to you. You can also send a result to another tool as a reference, save a file or download available subtitles. The full-screen editor keeps `@` suggestions above the keyboard. In short landscape views the results sit beside the composer. Tablets use a navigation rail, an input card above the results and a split task list and detail view.

## Canvas workflow

1. **Set up a shot.** Pick a project and canvas. Pin the sidebar, navigate with the minimap and edit prompts directly on cards. Use the right panel to set the model and output options. Each new node prefers the most recently used provider on the canvas when it supports that media type.
2. **Add references.** Connect an upstream result or choose assets from the library. References follow port order, including the first and last video frames. Type `@` for media and character cards. A compact character badge keeps the full text in the submitted prompt.
3. **Run explicitly.** Connecting nodes leaves them idle. Generate one node, run a selection or confirm a node group. The Worker runs the group in dependency order. Save a group as a reusable structure. Video Extend and Edit create downstream nodes. Cupsy Seedance 2.5 and 2.6 video editing uses adaptive framing and automatic duration.
4. **Review versions.** Compare two to four existing versions side by side with linked image zoom or synchronized video playback. Mark a version as final and filter for finalized shots. Undo and redo canvas changes or return to the project and canvas through its URL. Group nodes into numbered **shots** and reorder them in the sidebar.
5. **Export.** Preview a sequence in shot order in the browser with an optional audio track. Export a ZIP with numbered media and sanitized `shotlist.csv` and `shotlist.json` files. Sequence preview does not render an edited movie.

## Media and task history

- **Library.** Upload, paste or capture a frame once. Canvases reference files by ID. Folders organize the shared library. Selecting an asset group adds its current members in order. The sidebar supports multiselect, drag and drop, and batch operations.
- **Editing.** Crop, rotate, flip or annotate images and save a new PNG. Split videos at chosen times or into equal segments. Character and prop cards can store descriptions and up to eight images. A character can also have a voice clip of up to 30 seconds. [Layer Studio](doc/layer-studio.md) supports optional OCR, revision recovery and full-resolution PNG, JPEG and ZIP export.
- **History.** Successful results appear under Generation History. Filter by project, canvas or final status. Copy a result to a regular folder to keep an independent library item backed by a hard link.
- **Trash.** Moving a task to Trash hides its history items. Restoring it brings them back. On touch devices, a single move offers **Undo** for about eight seconds. Permanent deletion previews affected references and removes the history originals. Independent copies survive.

## Providers and costs

Manage multiple BytePlus Ark, Cupsy and Kling profiles without restarting the services. You can check a configuration without running a generation, choose a default profile for each media type and sync key changes across profiles for the same provider. Submitted tasks retain their configuration revision. Deleting a profile prevents its reuse for new submissions.

Check the estimated USD amount before you submit. The project ledger separates unknown amounts and supports a non-blocking budget warning. Long tasks show stages and, when available, a median duration from the last 30 days. If the result is unknown (`result_unknown`), check the provider before trying again. The app does not replay the request automatically.

## Connect a coding assistant

The [MCP setup guide](mcp-server/README.md) covers Codex, Claude Code and other stdio clients. Install the server on the client machine and issue a separate revocable token for each client in **Interface Management → Agent 令牌**. Start with read access. Enable each paid media type separately and set a task limit. An unchanged request ID and payload on the same token return the original task. This requires a sign-in protected platform running v2.10.0 or later.

## Supported Providers

| Capability | BytePlus Ark | Cupsy | Notes |
|---|---|---|---|
| **Image** | `Seedream 5.5`, `Seedream 5.0 Pro` | `Seedream 5.0 Pro` | Reference images, presets & custom sizes, 3-decimal USD estimate. Ark 5.5 supports a 4K preset and custom sizes up to 8,294,400 pixels |
| **Video** | `Seedance 2.0`, `Seedance 2.5` (`ep-…` endpoint ID) | `Seedance 2.5`, `Seedance 2.5 Moderated`, [`Seedance 2.6`](doc/providers/cupsy.md#seedance-26) | Image, video and audio references or first/last frames. Cupsy 2.6 supports 720p, 1080p and 4K, MP4 or MOV, auto or 4–30 seconds. Existing models retain 480p. |
| **Audio** | — | `Seed Audio 1.0`, `Seed Audio 1.5` | MP3 / WAV / OGG Opus / PCM (1.5), up to 360 s & 10k chars (1.5), up to 6 audio/speaker refs + 1 MP4/MOV video timing ref (`video_url`), SRT/JSONL subtitle download. 1.5 is estimated per output minute; 1.0 cost is shown as Unknown |
| **Layer Decomposition** | `Seedream 5.5` (uses BytePlus image model) | — | 2–100 editable layers, optional OCR, composite PNG/JPEG & ZIP export |

> **Provider setup notes**
> - **Kling** 4.5 Preview (video) uses Kling's own API: text to video or first/last frame, 480p or 1080p, 3–45 seconds or auto, MP4, with sound. Add a Kling video profile with your API key in **Interface Management**; there is no `config.json` entry.
> - For an Ark image endpoint, specify the underlying model in the profile so the app can apply the right size options and cost estimate.
> - **BytePlus Seedance 2.5** requires your own Ark console endpoint ID (`ep-…`), configurable in the Web UI (**Interface Management**) or `providers.byteplus.endpoint_ids.seedance_2_5`.
> - **Cupsy** fetches reference media from a public HTTP(S) origin (`deployment.cupsy_source.base_url`, HTTPS recommended). See [doc/providers/cupsy.md](doc/providers/cupsy.md).

## Architecture & Project Layout

Ink Traces runs as a single-host stack with a **React 18 + Vite + Tailwind CSS** SPA (`client/`), a **Flask + Gunicorn** HTTP API plus an independent multi-pool background **Worker** (`server/`), backed by **SQLite (WAL)** and local media files using streaming I/O and hard-linked snapshots. See [doc/performance.md](doc/performance.md) for runtime performance details.

| Path | Contents |
|---|---|
| `client/` | React 18 + Vite + Tailwind CSS frontend (canvas, library, layer studio, task center) |
| `server/` | Flask API, independent task worker, SQLite storage, provider adapters, backend tests |
| `mcp-server/` | Optional Python stdio server for external clients, with a separate installation and environment |
| `deploy/` | Nginx / Certbot / HTTPS helper scripts and templates |
| `scripts/` | Credential scanner (`secret-scan.sh`), 1.x → 2.0 library migration and the shot rollback tool (`strip-canvas-shots.py`) |
| `doc/` | Chinese README and topic guides (`layer-studio.md`, `providers/cupsy.md`, `performance.md`) |
| `config.json.example` | Configuration template (`config_version: 2`) |
| `setup.sh` `start.sh` `stop.sh` `clean.sh` | Installation, service lifecycle, and cache cleanup scripts |

## Development & Testing

Run [tests and build checks](INSTALL.md#8-run-the-tests-mock-providers-no-paid-requests) in a clean checkout without a real configuration. Tests use mock providers. See [maintenance](INSTALL.md#9-maintenance) for the difference between cache cleanup and stored data maintenance. Run `bash scripts/secret-scan.sh` on staged changes before committing.

## License

Released under the **MIT License** — see [LICENSE](LICENSE) for details.
