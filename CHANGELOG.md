# Changelog

## 2.10.0 - 2026-12-23

### Canvas

- Group nodes into **shots**. Shots are numbered automatically and listed in the sidebar, where you can rename and reorder them. Sequence preview and package export follow the shot order.
- Delete a multi-selection together from the right-click menu or the properties panel, as well as with Delete or Backspace. One undo restores everything. Nodes that are generating are kept.
- Large canvases are easier to read. Below 40% zoom, nodes show only the title, thumbnail and status. Connections from heavily reused sources are dimmed until you select or hover over them. Zoom presets center on the selection, and the side panel lists failed, running and ungenerated nodes.
- Conflict messages now explain the cause and whether your edits can be recovered.

### Models and providers

- **Kling 4.5 Preview** through Kling's own API: text to video or first/last frame, 480p or 1080p, 3–45 seconds or automatic duration. Add a Kling video profile in Interface Management. It has not yet been verified with a real paid request.
- **Cupsy Seedance 2.6**: 720p, 1080p and 4K, MP4 or MOV, automatic or 4–30 seconds, with its own cost estimate.
- **Seedream 5.5 on BytePlus** adds a 4K preset and custom sizes up to 8,294,400 pixels. Larger images use the higher published price in the estimate.
- Seed Audio 1.5 is now estimated per output minute. Seed Audio 1.0 cost remains unknown.
- BytePlus video tasks are followed for the provider's full validity period. Cancelling a task also withdraws it from the BytePlus queue when it has not started, and warns when charges may still apply.
- Seedance 2.0 fast mode no longer offers 1080p, which BytePlus does not support.

### Coding assistants

- New **Agent API v1** with separate revocable tokens, per-media permissions and task limits. Repeating a request with the same ID and payload returns the original task.
- New optional [MCP server](mcp-server/README.md) for Codex, Claude Code and other stdio clients. Kling is not available through it.

### Library and media

- The Cupsy remote library lists the assets in the configured account, with preview, download and use as a reference.
- Splitting a video no longer copies the source's chapter track into each clip. Reference videos are also cleaned of chapters and overlong extra tracks before upload, without re-encoding. These tracks could make Cupsy reject a short clip as too long.
- Generated PNG and JPEG results used as references are sent unchanged.

### Interface

- Menus, dialogs, panels and new nodes open with short transitions, selected tabs slide into place, and finished images fade into focus. The reduced motion setting is respected.
- Phone and tablet Tasks pages have a refresh button.

### Packaging

- The public package now includes the configuration conversion scripts that the startup check refers to. Without them the published backend tests also stopped during collection.

### Upgrading from 2.9.0

This release changes the client, API and Worker. Package dependencies and the `config.json` format are unchanged. The first start adds two database tables for agent tokens. Back up the database first and restart the API and Worker together. See the [upgrade steps](INSTALL.md#from-290-to-2100), including what to do before returning to 2.9.0.

## 2.9.0 - 2026-12-13

### Mobile creation and review

- Keep the prompt, reference picker, settings, cost estimate and Generate button together. Model and output options open in a separate panel, with a summary for each setting. Collapse the composer to browse more results.
- Browse Create and Tasks in matching 80 px rows with 56 × 56 px thumbnails. Wide and tall images keep their full framing. A task with multiple images takes one row and shows the image count.
- Tap a thumbnail or prompt to review the result full screen. Swipe through images, inspect settings on demand, or tap Reuse to restore the inputs. Generation still requires an explicit action.
- Play audio directly from the list or tap the waveform for details. Video previews can fall back to the last frame if a thumbnail is unavailable.

### Editing on smaller screens

- The full-screen prompt editor keeps character mentions and editing controls accessible when the keyboard opens. Short landscape screens place results beside the composer.
- Open references in their own panel. Uploads continue after the panel closes, and the composer shows the selection.
- Use larger touch targets on the canvas, preview assets from the three-column library, and reach layer tools, usage and Trash from Me.
- Task details show recovery guidance and can take you to the setting that needs attention. Unknown results retain the possible-charge warning. Tablet previews, task actions and audio controls adapt to short landscape layouts.

### Upgrading from 2.8.0

This release changes the client and documentation. Rebuild and serve the new frontend assets. Server code, package dependencies, configuration and the database schema are unchanged.

## 2.8.0 - 2026-12-12

Mobile App V3 redesign & real-touch polish release: single-header portal architecture, slimmer unified creation dock with keyboard-safe `@` mentions, full-screen darkroom result viewer with cross-type reference handoff and 8-second trash undo, 3-column album Asset Library, zero-`<select>` opaque touch BottomSheets with swipe physics, responsive Cost Ledger & Me overview, plus 11 interactive fixes verified via real-touch E2E walkthroughs.

- **Single-Header Portal Architecture & Navigation (`MobileHeaderSlot`)**:
  - Eliminated double headers across phone Canvas, Asset Library, Task Center, and Layer Studio by mounting page-specific actions directly into the compact 48px app header while keeping accessible titles (`sr-only` on Canvas) and clean back navigation for pushed pages.
  - Upgraded `BottomSheet` with velocity-aware swipe-to-dismiss physics, opaque `--surface-2` body from frame 1 (animating backdrop `background-color` instead of parent `opacity`), and guaranteed safe-area bottom clearance.
- **Slimmer Unified Creation Dock & Composer**:
  - Compact 2-line prompt capsule with a dedicated 44px `@角色卡` button that expands into a full-width, single-header compose mode hiding the bottom tab bar, keeping the `@` mention tray inside `visualViewport` bounds above the virtual keyboard.
  - Streamlined reference strips for Image, Video (keyframe `⇄` swap + Omni rail), and Audio (mode-switch confirmation guard, mode buttons locked during active uploads to prevent races, widened `[AudioN]` chips with clear icon/delete spacing); added an inline "接口管理" shortcut when the active provider is unavailable.
  - Collapsed low-frequency options (`<details>`) by default unless a validation issue or deep-linked setting requires attention, with deterministic summary toggling.
- **Immersive Darkroom Result Stream & Cross-Type Handoffs**:
  - Single-image outputs span full width (`>340px`), active jobs show platinum code rain with live progress, and tapping opens a pure `#060608` darkroom viewer with tap-to-hide chrome, double-tap/pinch `2.0×` zoom with reset pill, expandable/copyable prompts, and audio `SRT` / `JSONL` subtitle downloads.
  - Added cross-type actions in the darkroom `…` menu (Image → Video first/last frame with accurate fallback toast, Video reference, Audio reference) and instant move-to-trash with a top-pinned opaque 8-second Undo toast that never obscures the bottom Generate CTA.
- **Asset Library, Task Center, Canvas Light Edit, Layer Studio & Me**:
  - **Library**: 3-column photo-album grid with unselected selection circles hidden until long-press multi-select, collapsible search, opaque zero-`<select>` upload sheet (properly aligned inline "新建文件夹"), darkroom `MediaPreview` without desktop sliders, and direct "用作参考去创作" handoff.
  - **Tasks**: Header-slot actions (`≥44px`), single-row unclipped 5-type filter chips, 56×56 media-typed rows with live progress, zero-`<select>` filter sheet, and an opaque `#060608` Task Detail modal with copy feedback and a 6-button single-row footer that fits cleanly at 390px.
  - **Canvas & Layer Studio**: Opaque `--surface-2` zero-`<select>` Canvas parameter sheet, swipe-down dismissible node edit card with explicit disabled reasons, single-`×` node list search & Undo; pushed Layer Studio with safe-bottom 44px controls.
  - **Me & Cost Ledger**: Added Studio Overview live metrics card on Me and responsive 2-column stats + mobile card list inside Cost Ledger (zero horizontal table scroll).
- **Interactive Fixes & Real-Touch Verification**:
  - Fixed Prompt Vault copy-banner card clipping (`PromptCollection`), duplicate WebKit search `×` icons across Canvas and Tasks, and video first-frame-occupied fallback toast wording.
  - Added a 7-flow real-touch CDP E2E suite (`390×844` and `430×932`) verified alongside 670 frontend unit tests and mobile/tablet/desktop regressions.

## 2.7.0 - 2026-12-03

UI quality release from the 12-03 desktop/mobile UI, color and interaction-flow audit: an app-style phone/tablet redesign (bottom tabs + unified creation stream), Scheme A "Titanium Refined" token system with solid docks and floating glass, canvas chain-building and shortcut fixes, Task Center failure recovery parity, phone task quick actions, Asset Library workflow upgrades, mobile/tablet touch sizing, plus reference-image EXIF orientation fixes.

- **App-Style Mobile & Tablet Redesign**:
  - Phones use five bottom tabs — Create / Canvas / Library / Tasks / Me (Create first, no home page); Image, Video and Audio merge into Create with a type segment; Library, Tasks and Me are full pages; Layer Studio opens from result details or Me.
  - Create shows the result stream (server order, running tasks on top) and a docked input (reference strip, prompt, parameter chips, cost, single Generate) on one screen; no Create/Results switch and no jump after submit; the prompt enters a compose mode above the keyboard; the dock collapses to one row while scrolling.
  - Full-screen result viewer with Reuse parameters / Use as reference / Decompose layers / Favorite / Save, Copy to folder and Move to trash in "…", swipe between outputs and pull down to close; failed tasks "fill back" without retrying; Task details on phone and tablet can add a result as a reference (limit-checked, never generates).
  - Phone canvas is light editing: bottom node edit card, "Add reference → pick node or asset" instead of dragging wires, add-node sheet that auto-wires without running, read-only groups/batch run/version compare, persistent fit control and a node list view.
  - Tablets (and touch devices up to 1024px) share one layout in both orientations: an 80px left rail (expandable on touch landscape), Create as input card above a 4-column result grid with the only Generate inside the card, Tasks list + docked detail, Library folder tree + grid, result detail with a 300px side panel; the canvas keeps full editing with one rail, a collapsible 320px properties panel, a 44px bottom dock and long-press-then-drag marquee.
  - Supersedes the 12-02 Create/Results tabs, the 12-02 tablet single-row header and the earlier tablet drawer-footer generate button.
- **Phone Task Quick Actions**:
  - "Failed" is its own view with a "Move all to trash (N)" action that covers every failed task, unloaded pages included (confirmed, batched, undoable); Failed and Trash never mix, and counts come from the server.
  - Long-press a row to start multi-select (check circles on rows, labeled bottom action bar); swipe left for Favorite / Trash; swipe between tasks in the detail view; 44px targets.
  - A single move to trash (swipe, "…" or the task detail button, on phone and tablet) happens at once with an 8-second Undo; bulk moves still confirm and permanent deletion still shows the impact preview; desktop keeps its confirmation.
  - Trashed tasks show a "Result in trash" placeholder instead of broken media (no hidden-media requests) and only offer Restore / Delete permanently; download, subtitles, locate, copy, decompose and reference actions are hidden until restored.
- **Scheme A "Titanium Refined" Visual System**:
  - Rebuilt design tokens as 5 surface levels (`#08080a / #131315 / #1c1c1e / #262628 / #313133`) and 4 text levels (`#f4f4f6 / #cacacd / #98989b / #6c6c6f`), all text tiers meeting WCAG AA on every surface; removed the purple cast from the gray ramp.
  - Docked chrome (header, canvas rails/topbar/properties, list columns, sidebars) is now solid with no `backdrop-filter`; glass is reserved for floating layers (modals, popovers, menus, drawers) at `saturate(118%)`, with `prefers-reduced-transparency` fallback; mobile/tablet `BottomSheet` uses an opaque surface.
  - Distinct visual languages for primary button (solid porcelain), selection (surface-4 + 2px indicator, no white outline), focus (2px solid ring) and hover; 8px control radius.
  - Converged hard-coded values site-wide: hex colors 1039→72 (semantic/port colors only), white rgba 1225→0, radius literals 654→31, font-size literals 741→23, nothing below 11px; replaced misleading `nexus-*` utilities with semantic names; unified `--font-sans` with Chinese fallbacks; neutralized the trash empty-state illustration.
  - Canvas media port colors (Image `#34D399`, Video `#7DD3F5`, Audio `#A47CF3`) and semantic status colors unchanged.
- **Canvas Interaction Flow**:
  - Shortcuts (undo/redo, copy/paste, delete) work whenever focus is not in a text field; Enter on a selected node edits its prompt; Shift+Enter in a prompt moves focus to the node's generate button (never generates).
  - Adding a downstream node from a node with results places it to the right and wires it as reference 1; dragging an output port to empty space opens a create-node menu. Wiring never triggers generation.
  - New generation nodes prefer the most recently used provider on the same canvas (falling back to the per-type last choice); first/last-frame mode no longer auto-creates node groups; audio reference badge overlap fixed; phones auto-fit the canvas on entry without overwriting the saved viewport; stage focus ring only for keyboard navigation.
- **Task Center & Standalone Pages**:
  - Failure details share the canvas decoding: Chinese reasons, quick fixes that prefill corrected parameters on the target page (never auto-submit), "reuse parameters (confirm)" and "back to canvas node"; restore/move-to-trash toasts with View/Undo.
  - Single-row desktop toolbar, compact audio result rows, lighter phone result cards with actions in "…"/long-press, chip filters, 44px detail actions; Layer Studio supports Ctrl/⌘+Z / Shift+Z / Y.
  - Standalone Image/Video/Audio generate buttons sit at the bottom of the right parameter column next to the cost estimate ("生成图片/生成视频/生成音频", with a "前往接口管理" shortcut when the provider is unavailable); the canvas hides the duplicate header library/prompt entries; header mode switch is a single Tab stop.
- **Global Asset Library**:
  - One-click upload into the current folder with auto-select; layered Esc; "加入角色卡…" for single and batch selections and "设为角色声音…" for audio via existing character APIs; reference pickers hide management actions.
  - Folder tree reordered (All → Root with user folders → Generation History → Character Cards) with the character-card entry merged into the tree; wider folder column, single-line names with tooltips on desktop.
- **Mobile & Tablet Touch Sizing**:
  - Fixed specificity conflicts that shrank mobile menus/actions to 28px (now 44–48px); tooltips only on keyboard focus on touch devices; 390px prompt headers no longer wrap; touch devices use the tablet layout up to 1024px; tablet header, dock and drawers meet 40–44px targets; long-press menus use bottom sheets. Sub-44px targets across audited flows dropped from 586 to 344 (sub-40px from 524 to 70).
- **Reference Image EXIF Orientation**:
  - Applied EXIF orientation across uploads, thumbnails (with stale-cache self-healing), workspace conversion, Ark/Cupsy reference preparation, layer decomposition and PNG info; Cupsy baked formats preserved under profile scope and non-RGB ICC profiles dropped.
- **Fixes & Tests**:
  - Cost ledger closes reliably on Esc right after saving/clearing a budget threshold.
  - Canvas double-click focus measures the surface content box; Shift/Ctrl/⌘ clicks no longer count toward a double-click focus.
  - Repaired 80+ pre-existing canvas/UI browser-test failures (scoped node selectors, updated stale assertions, deterministic waits) plus the character-library context-menu spec; Tailwind no longer scans `client/tests`, removing a build-time CSS warning.

## 2.6.1 - 2026-12-03

Scene-aware Seedance 2.5 video edit auto-duration linkage, nested `角色卡` submenu in `@` prompt mentions, and full `@` character-card parity across standalone Image, Video, and Audio subpages.

- **Scene-Aware Video Ratio & Auto-Duration Linkage**:
  - Kept ordinary reference and video-extend (`extend`) guardrails / task-type switches focused on `ratio: 'adaptive'` without overriding user-selected seconds.
  - Updated Seedance 2.5 video-edit (`edit`) flows across Canvas properties, standalone Desktop/Mobile Video, and downstream **Edit Video** node creation to set both `ratio: 'adaptive'` and `duration: -1` (`Auto`), with targeted guardrail actions (`一键切换为自动画幅与时长` / `一键切换为自动时长`) and deterministic `duration_must_be_auto` error quick-fix decoding.
- **`@` Mention `角色卡` Submenu**:
  - Grouped all character cards into a single collapsible **「角色卡」** submenu item inside the `@` dropdown instead of flattening them alongside reference assets at the top level—supporting desktop hover/click/`ArrowRight` side flyouts (auto-flipping near viewport edges), narrow/mobile inline drill-down with a `返回` header, and instant filtered submenu expansion when typing character queries.
- **Unified `@` Character Cards Across Standalone Image, Video & Audio Subpages**:
  - Synced global character-card loading, live library-change refresh, `@` submenu selection, and `@角色卡` quick buttons across standalone Desktop, Mobile, and Fullscreen Prompt Editors for Image, Video, and Audio.
  - Attached character reference images and voice clips via zero-copy canonical `/api/canvas/media/<id>` direct library references with per-mode rules (Image: images + description; Video Reference: images + voice + description; Video Keyframe: up to 2 images without voice; Audio: voice-only with speaker offset & model cap enforcement) and structured `【人物】` / `【物件】` prompt blocks matching Canvas.

## 2.6.0 - 2026-12-03

Full-stack Cupsy `seed-audio-1.5` integration with video-track synchronization and SRT/JSONL subtitle downloads, Pure Studio Monochrome darkroom visual upgrade, Cupsy Seedance 2.5 `4K` + `MOV` support, and responsive Mobile & Tablet V2 workspaces with PWA support.

- **Cupsy `seed-audio-1.5`, Video Timing Sync (`video_url`), PCM & Subtitle Downloads**:
  - Added full-stack `seed-audio-1.5` support across standalone Audio, Mobile Audio, Canvas Audio nodes, and Task Center—unlocking 10,000-character prompts, 360-second duration limit, up to 6 audio/speaker references plus 1 MP4/MOV video timing reference (`video_url`, including video-only timing sync without audio refs), `wav` / `mp3` / `pcm` / `ogg_opus` (`48 kHz` locked on `seed-audio-1.5`), and `subtitle_format` (`srt` / `jsonl`) while keeping `seed-audio-1.0` validation contracts strictly intact.
  - Added same-origin-authenticated streaming subtitle downloads (`<= 10 MiB`, non-fatal on remote 404/204, signed URLs never persisted) with `GET /api/tasks/<id>/subtitle` and `GET /api/canvas/media/<id>/subtitle` (`?meta=1` / `?download=1`, synced with library deletion `410` and trash `409`), Task Center `SRT` / `JSONL` badges & download buttons, and Canvas toolbar/panel subtitle actions.
  - Added trusted generated `.pcm` library registration and non-playable PCM download cards in Task Detail, Compare Modal, and Canvas previews while rejecting untrusted direct `.pcm` / `.ogg` / `.webm` uploads and spoofed MIME reference files.
  - Opened video-to-audio reference ports and connections on the Canvas with full JS/Python submit-contract parity and non-destructive over-limit indicators when switching back to `seed-audio-1.0`.
- **Pure Studio Monochrome Darkroom Visual System**:
  - Upgraded the full workspace from Obsidian & Amber to Pure Studio Monochrome: pure neutral `#08080a` studio ground with zero color cast, frosted titanium-white active/selected capsules (`rgba(255, 255, 255, 0.12–0.16)`), porcelain-silver primary CTAs (`#ffffff → #e4e4e7` with `#09090b` text), platinum-silver generating code rain, monochrome Ink-Trace launch reveal, and refreshed `BrandMark`, `favicon.svg`, and PWA icons (`#08080a`).
  - Preserved Canvas media port color coding (Image `#34D399`, Video `#7DD3F5`, Audio `#A47CF3`), semantic task status colors, and `#060608` neutral media review stages; fixed audio waveform centering across desktop/mobile task cards, detail player, and compare modal.
- **Cupsy Seedance 2.5 `4K` Resolution & `MOV` Output Format**:
  - Enabled `4k` resolution and `mov` (`video/quicktime`) output format exclusively for Cupsy `seedance-2.5` and `seedance-2.5-moderated` (keeping BytePlus Ark and `seedance-2.0` strictly guarded against `4k`), with official 4K token pricing (`US$4.70 / 1M` without video input, `US$2.90 / 1M` with video input) verified across frontend and backend estimators.
  - Wired `.mov` storage, global library registration, `ffmpeg` thumbnailing, preview/download, trash lifecycle, and Canvas writeback end-to-end.
- **Mobile (`<768px`) & Tablet (`768–1023px`) V2 Adaptation & PWA**:
  - Added single-codebase mobile and tablet layouts with PWA manifest (`manifest.webmanifest`, `icon-192.png`, `icon-512.png`), safe-area tokens, 48px compact mobile header, 5-tab bottom navigation, and slide-up `BottomSheet` drawers.
  - Redesigned mobile Image, Video, and Audio tools with Composer / Results tabs, zero native `<select>` touch parameter sheets, horizontal reference strips, and compact single-row result filters; upgraded mobile Layer Studio to an interactive decomposition & per-layer toggle/export workbench.
  - Added Canvas touch gestures (single-finger pan, pinch-to-zoom, long-press context menu), bottom node editing sheet, mobile Node List view, and collapsible floating drawers on tablets (`768–1023px`), with zero regressions across desktop resolutions.

## 2.5.4 - 2026-12-02

Added the Cupsy video task-type selector (`omni_reference_task_type`) and adaptive aspect-ratio guardrail to the standalone Video subpage for full parity with Canvas video nodes.

- **Standalone Video Task Type (`omni_reference_task_type`)**:
  - Added the Cupsy-only **任务类型** selector (`auto` / `reference` / `edit` / `extend`) to the standalone Video properties panel (automatically hidden for BytePlus Ark, disabled in keyframe mode, and auto-switching aspect ratio to `adaptive` when selecting `extend`).
  - Wired `omni_reference_task_type` across workspace persistence (defaulting legacy tabs to `auto`), JSON & multipart `POST /api/video/generate` submissions, and historical task parameter reuse.
- **Standalone Video Adaptive Ratio Guardrail**:
  - Added the inline `adaptive` aspect-ratio guardrail warning and one-click switch button to the standalone Video panel whenever video references are used with `extend`, `edit`, or Seedance 2.5 on a non-adaptive ratio.

## 2.5.3 - 2026-11-23

Zero-copy direct global library references across standalone Image, Video, and Audio subpages — eliminating full-file downloads, duplicate uploads, and server-side PNG re-encoding when inserting library assets as references.

- **Instant Library Reference Insertion Across All Standalone Tools**:
  - Updated Image, Video (Keyframe & Omni Reference for images, videos, and audio), and Audio standalone subpages to insert canonical `/api/canvas/media/<id>` references synchronously from the Global Asset Library without downloading original files or re-uploading through `/api/workspace/assets/*`, `/api/upload_video`, or `/api/cupsy/assets`.
  - Switched reference cards and `@` mention menus to reuse cached server-generated `/thumbnail` previews instead of decoding full-resolution originals; guarded library video reference removal so it never triggers `DELETE /api/upload_video`.
- **Direct Server-Side Media Resolution, Hard-Linking & Lightweight Metadata**:
  - Extended `POST /api/generate`, `POST /api/video/generate` (BytePlus Ark and Cupsy), and `POST /api/audio/generate` to resolve canonical `/api/canvas/media/<id>` URLs directly on disk—using zero-copy hard links (`os.link`) for PNGs, staged reference videos, and Cupsy `provider_assets`, preserving exact mixed ordering with local uploads via `upload:<idx>` and `cupsy:<id>` slots, and cleaning up staged files or leaving zero orphaned `provider_assets` on validation errors.
  - Added `GET /api/canvas/media/<media_id>/metadata` backed by header-only LRU caching to populate non-blocking Alpha (`α`) and dimension metadata for Image tool references without downloading image bytes.
  - Enforced strict canonical URL, media kind, MIME, deleted (`410`), trashed (`409`), and missing (`404`) guards across all direct library reference paths.

## 2.5.2 - 2026-11-23

Automatic prompt, generation-parameter, and interface-binding restoration when switching historical versions on canvas generation nodes, with legacy task fallback and snapshot security hardening.

- **Automatic Version Snapshot Capture & Persistence**:
  - Captured each generation node's submission-time snapshot (`canvas_node_snapshot`: original canvas prompt including `@ImageN` and collapsible `@Character` mentions, node generation parameters, and `providerSelection`) inside task creation without forwarding it to external providers.
  - Persisted per-version snapshots under a sibling `node.versionSnapshots[assetId]` map across writeback, `task-sync`, and stale-save merges while keeping `node.asset` and `node.candidates` strictly pure media metadata, ensuring snapshots remain available even after task trash is emptied.
  - Added `POST /api/canvas/workflows/<workflow_id>/version-snapshots` to reconstruct sanitized snapshots from `media.source_task_id → tasks` for pre-existing historical versions created prior to `v2.5.2`.
- **One-Step Atomic Version Switch, Undo & Previews**:
  - Switching versions in either the **Version History** popover (`CanvasVersionPopover`) or the **Side-by-Side Compare** modal (`CanvasVersionCompareModal`) automatically restores that version's prompt, generation parameters, and interface selection in a single undoable step (`Ctrl/Cmd+Z` restores the previous version, prompt/draft, and parameters together).
  - Preserved original `providerSelection` when a historical version's profile was disabled or deleted so existing validation prompts the user instead of silently switching accounts.
  - Added compact parameter chips and 2-line prompt previews to both the Version History popover and the Side-by-Side Compare modal.
- **Validation, Sanitization & Isolation Guardrails**:
  - Rejected signed URLs, secret tokens, and raw provider endpoint identifiers inside `versionSnapshots` on write (`HTTP 400`), with defense-in-depth read/writeback/fallback masking.
  - Enforced the 100-snapshot per-node cap and `createdAt` length bound on both server and client, and stripped `versionSnapshots` when exporting templates, cleaning deleted assets, duplicating nodes, or pasting across workflows.

## 2.5.1 - 2026-11-22

Managed character-card library subfolders (`角色卡/<name>`), automatic placement & startup migration, and two-mode character deletion with impact preview.

- **Managed `角色卡 / <name>` Folder Tree**:
  - Added a fixed top-level system folder **`角色卡`** (`system_key='characters'`) alongside `生成历史` while keeping the pre-seeded user `角色` folder untouched.
  - Creating or renaming a character card automatically creates or renames its managed subfolder `角色卡/<name>` (blocking `/` and `\` in character names); manual drag/move/rename/delete/subfolder creation inside `角色卡` is guarded (`409 folder_character_managed`) in both the Global Library and Canvas sidebar tree, and duplicate uploads matching character-folder items disable 「移到当前文件夹」 while preserving 「定位」.
- **Automatic Media Placement, Hard-Link Protection & Startup Migration**:
  - Direct character image/voice uploads land directly in `角色卡/<name>`; media picked from root or normal user folders moves into `角色卡/<name>` preserving `media_id` and canvas references; media from `生成历史` or another character card is hard-link copied as an independent library item (zero extra disk space, idempotent within the same character, surviving task trash emptying).
  - Removing a single image, clearing voice, or replacing voice returns the unlinked media item to library root without deleting files or breaking canvas references.
  - Added idempotent startup migration (`ensure_character_folders`) that organizes existing character cards and their media into `角色卡/<name>` while safely skipping any missing legacy files on disk.
- **Character Deletion Preview & Optional Permanent Media Delete**:
  - Added `GET /api/characters/<id>/delete-preview` and extended `DELETE /api/characters/<id>?delete_media=1`: by default deleting a character preserves its media (moving items back to library root) and removes the empty subfolder; checking **「同时彻底删除该角色文件夹下的素材」** previews affected canvases/groups and performs a crash-safe two-phase deletion with canvas revision sync.

## 2.5.0 - 2026-11-22

Cinema Obsidian & Amber darkroom theme, unified 14px smoked Liquid Glass architecture, Ink-Trace launch ritual, zero-flash mode navigation, and comprehensive real-device UI polish.

- **Obsidian & Amber Cinema Darkroom Theme**:
  - Replaced the pale gray-green palette with a deep obsidian ground (`#050507`), crisp high-contrast near-white typography (`#F5F5F7`), molten amber gold primary actions (`#F59E0B` / `#D97706` with `#0A0602` dark ink), and jade-emerald image reference ports (`#34D399`) clearly separated from amber selection/focus states.
  - Upgraded the canvas generating overlay (`CodeRainCanvas`) to molten amber digital rain, refreshed `BrandMark`, empty-state illustrations, login smoked-bronze ambient wash, and `favicon.svg`, and differentiated completed (`emerald`) vs. processing (`amber`) task status badges.
  - Kept all media previews and review stages strictly neutral (`#060608`) with zero color cast.
- **Unified `14px` Rounded Smoked Liquid Glass System**:
  - Unified the top navigation bar, canvas left icon rail / topbar / floating & pinned drawers / right properties panel / bottom controls, standalone Image / Video / Audio 3-column workspaces, Layer Studio 6-block grid, Global Task Center, and all modal dialogs onto consistent `14px` rounded smoked-obsidian translucent glass surfaces (`8px` breathing gutters, crisp 1px warm specular top rim, single-layer modal glass with blur-free dark backdrops, and solid fallbacks under `prefers-reduced-transparency`).
  - Kept canvas node cards and task list cards free of `backdrop-filter` to preserve smooth 60fps pan/zoom/scroll performance.
- **Ink-Trace Launch Ritual (`LaunchSplash`)**:
  - Added a pitch-obsidian darkroom boot reveal featuring viewfinder corner locks, animated molten-amber SVG ink-trace drawing, wordmark glide-in, and light sweep on first-tab cold open and login transitions while preloading the workspace in parallel underneath (skippable via click or `Esc`/`Enter`/`Space`, zero artificial delay on same-tab refresh, and full `prefers-reduced-motion` support).
- **Zero-Flash Top-Nav Switching & 19 Real-Device Polish Fixes**:
  - Eliminated stale-card, empty-state, 8-card skeleton, Suspense text, and canvas/layer loading flashes during fast top-nav switching (`TaskGallery` scope gate + 180ms delayed skeleton, static core route imports, silent session restore).
  - Aligned 44px panel headers pixel-for-pixel across Image, Video, Audio, and Layer workspaces; fixed Layer Studio 5.0 Pro dock cost clipping, 1280px pinned bar & right-panel drag overflow, `ProviderSettings` `Esc`/loading/revision handling, floating drawer top alignment, resizer jump prevention, and modal/menu keyboard dismiss ergonomics.

## 2.4.2 - 2026-11-22

Video asset node toolbar & non-destructive video splitting, canvas media upload progress HUD, unified right properties panels, Global Task Center trash consolidation, and HTTPS workspace proxy template protection.

- **Video Asset Node Toolbar & Non-Destructive Video Split**:
  - Added a 5-action floating toolbar above selected video asset nodes (**Video Split**, **Download**, **Preview**, **Version History**, **More**) plus a matching **Video Split** entry in the node context menu, without changing existing video generation node toolbars.
  - Added `CanvasVideoSplitDialog` with embedded video playback (`±0.1s` fine-tuning), interactive visual timeline, **Timeline Cut Points** mode (add at playhead, manual seconds input, drag/delete markers), and **Equal Duration** mode (custom seconds, `3s`/`5s`/`10s`/`15s` & `2`/`3`/`4` equal-part presets, auto-merging `<0.2s` trailing remainder, up to 20 segments).
  - Added `POST /api/canvas/media/<media_id>/split` (`server/video_split.py`) using `ffmpeg`/`ffprobe` (`-protocol_whitelist file`, same-origin & local-path guards) for frame-accurate re-encoding into independent `save_as` library items (keeping user folders; routing system-folder/root sources to library root), with pre-save size checks, atomic rollback on mid-save failures, deduplicated `items` responses, zero original modification, and one-step undoable canvas placement to the right of the source node.
- **Canvas Upload Progress HUD**: Added a live floating upload progress indicator (`.cv-upload-progress`) backed by real Axios `onUploadProgress` telemetry showing file count, bytes transferred, and percentage when dragging/dropping, pasting, uploading, or replacing media on the canvas.
- **Unified Right Properties Panels**: Extracted shared `client/src/components/properties/` primitives to unify right-hand parameter panels across Canvas and standalone Image, Video, and Audio tools (44px neutral icon header, 36px single-column controls with prefix icons, unified copy, collapsible Advanced drawer, pinned compact Cost Estimate footer) and aligned the Layer Studio right panel to Linear tokens.
- **Consolidated Trash in Global Task Center**: Hid per-page Trash tabs on standalone Image, Video, and Audio sub-pages (`TaskGallery allowTrash=false` by default) while guiding users to the top-level **Task Center → Trash** view for restoration and permanent deletion.
- **HTTPS Full-Workspace Proxy Guard**: Hardened `deploy/configure_public_source.py` (`resolve_template()`) to automatically select or preserve `nanobanana-workspace.conf.template` whenever `public_base_url` matches `cupsy_source.base_url` or an existing managed workspace proxy is installed, preventing `start.sh` from reverting full-site HTTPS to 404.

## 2.4.1 - 2026-11-21

Storage garbage collection and completed deletion compaction (`STORAGE-GC-COMPACT-20261121`).

- **Completed Deletion Compaction**: Added idempotent `compact_completed_deletions()` (run on deletion completion and in Worker maintenance) to compact `completed=1` `canvas_workflows.document` records into minimal node provenance stubs (`id`/`type`/`title`/`task.id`) and strip bloated fields from `canvas_deletions.manifest` while preserving Cost Ledger attribution, Generation History provenance, `removed_library_ids`, and `cleanup_assets=False` retention obligations; never touches `completed=0` pending deletions.
- **Deleted Layer Project Compaction**: Added `compact_deleted_layer_projects()` to clear orphaned `layer_projects.document` and unreferenced `layer_revisions` after deletion while strictly preserving `layer_revisions` referenced by any surviving task.
- **Orphan & Workspace Disk GC**: Extended `cleanup_orphans()` and `cleanup_workspace_assets_all()` to reclaim orphaned `output/layer/<task_id>/` directories, soft-deleted/unreferenced `workspace_assets/layer_projects/<id>/` directories, unreferenced `workspace_assets/cupsy_assets/` files and emptied subdirectories, orphaned `workspace_assets/<state_key>/` directories without active `workspace_state` rows, and emptied legacy `canvas_assets/` subdirectories while strictly protecting `canvas_assets/media/`, active references, grace windows, and symlink boundaries.

## 2.4.0 - 2026-11-21

End-to-end reliability fixes, short-drama canvas productivity upgrades, scene asset export packaging, read-only sequence playback preview, and cost/history observability.

- **Wave 1 · Reliability & Trust Foundations**:
  - Added Seedance video-reference/extend `ratio=adaptive` inline guardrail with one-click switch, expandable/copyable sanitized error display, and strict allowlisted Chinese parameter fix hints (never recommending retries on `result_unknown`, 5xx, or network failures).
  - Added explicit Ark `capability_model` declaration (Seedream 5.5 / 5.0 Pro) in Interface Management with zero-cost preflight auto-scroll and accurate 5.5 pricing/1.5K capability unlocking, plus human-readable profile names in Cost Ledger instead of raw `ep-***`.
  - Fixed standalone Image tool profile switching to sanitize incompatible parameters immediately, surface validation errors right above the Generate button, remove duplicate model displays, and display 3-decimal USD cost estimates.
  - Upgraded Layer Studio with Ark profile selection (frozen revision per task), automatic canvas project Cost Ledger attribution when launched from canvas, default `max_images` lowered from `30` to `12` with range cost estimate, session project restoration, fixed save-to-library radio alignment, and one-click return of saved composites back to the source canvas.
  - Added browser URL route persistence (`?project=...&canvas=...`) so refreshes and multi-tab sessions preserve active canvases, plus high-frequency UI fixes (narrow 1:1 cost badge visibility, auto-collapsing floating rail on new canvas focus, incremental node naming & port-aware placement, non-blocking toast placement, duplicate copy cleanup).
- **Wave 2 · Canvas & Short-Drama Creation Productivity**:
  - Collapsed leading `@character` prompt blocks into a compact 1-line badge strip inside node cards while keeping submitted plaintext byte-identical and expandable inline or in the full editor; added one-step image selection when creating new Character Cards.
  - Added 2–4 candidate side-by-side Version Comparison Modal (linked image zoom; muted-by-default synced video playback with per-column mute & scrub) plus node/version 「定稿」 badges and sidebar 「仅看定稿」 filtering.
  - Added one-click 「延长此视频」 / 「编辑此视频」 follow-up video node actions (auto-wired with `ratio=adaptive` for extensions, never auto-submitting paid tasks) and durable user-saved Node Group Structural Templates (`/api/canvas/templates`, zero bundled creative presets, explicit warnings on disabled/deleted provider bindings without auto-switching accounts).
- **Wave 3 · Delivery Packaging, Read-Only Playback & Cost Observability**:
  - Added one-click Scene Export Pack (`POST /api/canvas/workflows/<wid>/export-pack[/preview]` + top-bar dialog): streaming `ZIP_STORED` media archive renamed by shot sequence plus sanitized `shotlist.csv` / `shotlist.json` (zero credentials, signed URLs, `ep-` IDs, or host paths; no transcoding or compositing).
  - Added a read-only in-browser Shot Sequence Playback Preview modal (`CanvasSequencePreviewModal`) for sequential playback of selected/finalized video nodes with optional single-audio overlay (no editing, trimming, subtitles, or video export).
  - Added fine-grained processing stage signals (`uploading` → `queued` → `generating` → `downloading`), 30-day local P50 duration hints (`GET /api/tasks/duration-stats`), and canvas active-task parallel counts without fake progress bars.
  - Added top-bar Cost Ledger shortcut, per-project soft budget warning thresholds (`GET/PUT /api/cost-ledger/budget`, non-blocking yellow warnings with unknown costs itemized separately), and read-only Project/Canvas/Finalized filters with sanitized hover provenance in Global Library 「生成历史」.

## 2.3.1 - 2026-11-21

Unified provider profile equality and documentation refresh.

- **Equalized Provider Profiles**: Removed the legacy "system default" (`系统默认` / `（默认）`) distinction between config-imported and user-created provider profiles across the API and WebUI; all profiles now share uniform naming, sorting, key-sync defaults, and save/delete copy while preserving tombstone protection against re-import or `config.json` credential fallback after deletion.
- **Renamed Default Toggle**: Renamed the per-type first-preselection switch in Interface Management to **「默认配置」**, allowing any enabled profile of each media type to serve as the default choice when no last-used selection is stored.
- **Documentation Refresh**: Updated `doc/development.md` to reflect v2.3.x capabilities (Global Task Center, unified provider management, Layer Studio library bridge, and Micro-Ink Precision visual assets).

## 2.3.0 - 2026-11-21

Full-site desktop IDE layout unification, unified web provider management, global aggregated task center, bidirectional Layer Studio integration, canvas workflow upgrades, and a refined visual identity.

- **Full-Bleed Desktop IDE Layout**: Unified the 48px header and left rails across Canvas, Image, Layer, Video, Audio, and Global Task Center (`left: 0`, 48px Layer rail, removed legacy Liquid Glass surfaces and fragmented 2560px local zoom), aligned standalone tool forms to 36px single-column Linear controls, unified modal radii (`8px / 10px`), and fixed tooltip viewport clamping.
- **Global Aggregated Task Center & Unified Trash**: Added a top-level Task Center aggregating image, video, audio, and layer tasks with server-side pagination, search, filters, favorites/groups, and a unified Trash view with cross-type delete preview and v2.2.0 generation-history lifecycle protection.
- **Unified Provider Management**: Imported default `config.json` providers into database-backed provider profiles editable in the WebUI without restarts (with same-provider API key sync, safe soft-delete for custom and default profiles, image/video/audio grouping, zero-cost static configuration precheck, standalone tool profile selection, 3-decimal USD estimates, and extended `ep-` endpoint ID redaction in errors).
- **Canvas Workflow Upgrades**: Added single-node task cancellation in canvas properties and task panel, cross-canvas copy/paste and one-click duplicate canvas, homogeneous multi-select batch parameter editing (undoable), single reference removal and lightbox preview, audio node toolbar, expanded prompt `@character` insertion, task-to-canvas node locate, ledger `#taskId` jump, blank-canvas context menu actions, and fixed floating rail resizer and full-height prompt panel list.
- **Layer Studio ↔ Global Library & Canvas Bridge**: Pick source images directly from the global library (hard-link isolated without re-upload), send canvas image nodes directly to Layer Studio without auto-running paid decomposition, save composites or individual layers back to the global library, and replaced native `window.confirm` with in-app dialogs.
- **Global Library, Projects & Character Cards**: Drag-and-drop media onto folders (copies from generation history while keeping originals; moves uploads), 6-way sorting with resolution/duration metadata, read-only reference inspection dialog, bulk project deletion with active-task safety and card counts/timestamps, and a redesigned Character Card profile sheet with search, kind filter, unsaved-change guard, unified save, and image lightbox.
- **Visual Identity & Micro-Ink Precision Assets**: Added bespoke `<BrandMark />` SVG and favicon suite, subtle feathered dark ink-wash ambient texture for login, architectural fine-line empty-state SVGs, organic audio waveforms, viewfinder waiting slots and distinct trashed vs. deleted hatched placeholders, unified dark transparency checkerboard tokens, canvas file-drop overlay, and refreshed README banner and workspace screenshot.

## 2.2.0 - 2026-11-20

- Results in generation history follow their tasks into and out of the trash. Permanent deletion previews affected references and removes the history entries. Copies in other folders remain available.
- Copy a generation result to another folder while keeping its original in history. Copies use hard links when supported.
- Canvas generation and group runs submit library references by ID. The server snapshots inputs and preserves the existing provider payload.
- Recover staged library files after an interrupted delete and return a deleted status when a media read races with removal.
- The first start updates the SQLite media table to allow independent copies of the same content. Back up the database before upgrading.

## 2.1.0 - 2026-11-18

Canvas layout redesign (inspired by ImagineArt's node canvas), performance work and a one-click trash.

- **Right properties panel**: interface, model and generation parameters move from the floating panel under the node to a fixed panel on the right. Single column, full-width controls, an "Advanced" group (custom size, background, watermark) and a sticky cost estimate with the Generate button; selecting several nodes shows "Run selected".
- **Prompt inside the node card**: a fixed-height text area (14px, scrolls inside, never grows past the card) editable at any zoom, with a tool row: prompt library, @character cards (lists character cards only), expand to a large editor, cost estimate and a Generate button on every generation card.
- **Typed reference ports**: generation nodes list their inputs on the left by type (image circle, video square, audio diamond); one empty port appears after the used ones until the model limit; the port number is the reference order and matches @图片N; over-limit references are marked and can be removed in one step (undoable). Port names appear on selection, hover or while dragging.
- **Left icon rail** with pop-out panels (project/canvas, library, character cards, prompt library, this canvas's tasks) that can be pinned; minimap, undo/redo and zoom in the bottom-left corner.
- **Node toolbar** above the selected image or video node: edit, rotate, annotate, download, preview, version history (now a popover; removed from the right panel), and for video capture current/last frame. Results are saved as new library items.
- Nodes can be resized from the bottom-right corner (media keeps its aspect; double-click resets). New video nodes default to 480p.
- **Empty trash**: the image, video and audio task centres can empty their trash in one step (per type, with a count in the confirmation). Library files are never deleted; tasks that are still cancelling or running are skipped.
- **Performance**: node cards no longer re-render while another node is dragged; zoom styles are scoped; long task and sidebar media lists are windowed; search is debounced and fetched once; the annotation tool and other heavy parts load on demand; sidebar video thumbnails no longer load the video itself.
- Fixes: the version-history button did nothing on generation nodes; the prompt editor could extend outside the node; known flaky browser tests fixed.

## 2.0.2 - 2026-11-17

- Library rules: the "生成历史" folder and its 图片/视频/音频 sub-folders only accept generation results (uploads cannot be moved in; generation results can be moved out); folder names may not contain "/" and may not repeat among siblings (case-insensitive; existing folders are left as they are).
- Rename library items from the library dialog and the canvas sidebar.
- Uploading content that is already in the library (sidebar and library dialog) tells you which folder it is in, with "locate" and "move here".
- The canvas sidebar, node menu and version list use the library's "move to folder" dialog: it preselects the item's current folder and disables "生成历史" for uploads.
- Deleted placeholders on canvas nodes can be replaced from the library as well as by uploading.
- The sidebar refreshes when a generation finishes; uploading with a folder selected puts the file in that folder; a non-empty folder's delete action is disabled with the reason.
- Dialogs submit with Enter, focus the name field when opened and return focus when closed; success notices for deletes and renames; folder paths shown as "parent / child"; accessibility fixes for the folder tree and menus.
- Cost ledger wording now matches what is estimated (image, layer and video estimated; audio unknown).

## 2.0.1 - 2026-11-17

- The 2.0.0 package was missing `scripts/migrate-library-global.py`, which the upgrade from 1.x needs. It is now included. No other changes.

## 2.0.0 - 2026-11-17

Breaking: the asset library model changes and existing data is migrated (see "Upgrading").

- **One global library**: every project shares a single library. Uploads and all generation results are managed there and organised only by sub-folders. The per-project library, the "this project / all projects" switch and tags are removed (existing tags are deleted).
- **Generation results live in the library**: every successful result is added automatically to the fixed "生成历史" folder, split into 图片 / 视频 / 音频 (hard links, no extra disk space). These system folders cannot be renamed, moved or deleted; results inside them can be moved or deleted. Default folders 音效 / 角色 / 场景 / 物品 / 风格 are created once. "Add to local assets" is replaced by "Show in library" and "Move to folder".
- **Canvases reference the library directly**: nodes store library ids instead of per-canvas copies. Pasted, captured-frame, edited and directly uploaded files go into the library. Deleting a library item shows a "deleted" placeholder on nodes that used it, removes it from references, and the task card shows "result deleted"; deleting tasks, emptying the trash, cleanup or deleting a project/canvas never deletes library files.
- **Library tools**: folder tree with sub-folders, move/rename, upload to a chosen folder (or create one on the spot), global asset groups, server-side select-all, delete preview listing affected canvases, a notice with "locate" / "move here" when an upload already exists in the library.
- Character cards reference library images; legacy tool uploads (and BMP/TIFF converted to PNG) are registered in the library.
- Fixes: the API no longer fails to boot when the API and Worker add a new column at the same time; ledger wording; sidebar refresh after generation; several focus and layout fixes.

### Upgrading from 1.x
Stop the API and Worker, then run `python3 scripts/migrate-library-global.py --db tasks.db --make-backup <dir>`, review the dry run, apply with `--apply --backup-dir <dir>` and check with `--verify`. Copies held only by already-deleted canvases/projects are removed. Keep the backup until you have checked the new library; `--new-since` exports anything added after the migration if you need to roll back.

## 1.9.2 - 2026-11-16

- Add generation results to local assets: from the generation history (single or multi-select), a canvas node's right-click menu or its version list (current or all versions), and task cards, batch selection or task details. The result is kept as an independent copy (a hard link on the same disk, so no extra space) with no project ownership, like uploads; deleting the task, emptying the trash or cleaning a project keeps it, and deleting it keeps the task output and canvas. Adding the same result again does not create a second copy, and identical files share one local asset. Tags already on the result are carried over; the add dialog lets you pick tags and create a new tag on the spot. Tagging directly in the generation history is replaced by this flow.
- Tag pickers can create a new tag on the spot.
- The character library is now called "角色卡" everywhere, separate from the "角色" folder category in local assets.

## 1.9.1 - 2026-11-15

- Fix: upgrading to 1.9.0 could leave the API down on first start because the API and the Worker added the new task column at the same time ("duplicate column name: stage"). Start-up now tolerates the column already added by the other process; other migration errors still stop start-up.

## 1.9.0 - 2026-11-15

- Run a whole node group: the group bar gets "运行组内全部". A confirmation lists the nodes in upstream order with per-node estimates (unknown prices listed separately, never zero) and marks nodes that will be re-run. The server then submits independent nodes together and each downstream node only after its upstream succeeds, using the new upstream result, so the run continues with the page closed. A normal failure blocks only its downstream; an unknown result stops the whole group without resubmitting. If a recalculated estimate exceeds the confirmed amount (or becomes unknown) the run pauses for a new confirmation. Cancelling stops only nodes not yet submitted. Manually editing a member node or its upstream during a run blocks that branch; single-node generation and retry of member nodes are refused while the run is active.
- Generation nodes show the latest task number, elapsed time and estimated cost; clicking the task number opens it in the task center.
- Video and audio nodes show a server-reported "下载写回" stage while the result is being downloaded.
- Media preview pages through node versions or group media with ←/→, shows n/N and downloads the local file.
- Server-side write-back now rebinds @ image numbers in downstream prompts the same way the browser does, so results are the same with the page open or closed.
- Estimates: the Seedream 5.5 / 5.0 Pro decision follows the node's interface model on both sides; reference-video seconds are matched to the right file; ledger amounts use three decimals.
- Canvas audio submissions are checked against the saved node and refused before any upload if they differ; result names drop Unicode bidirectional controls and avoid Windows reserved names; the legacy audio tool now defaults to 48 kHz.
- Provider error messages no longer expose endpoint IDs (shown as ep-***).

## 1.8.0 - 2026-11-14

- Image and layer cost estimates from the official BytePlus price list: canvas image nodes show "预估 $x USD" with the model, output size, pixel tier and reference-image price on hover; the layer tool shows the per-layer price before submission and the ledger prices each output layer by its actual size. Seedream 5.5 layers below 921,600 pixels are counted at the lowest tier and marked as derived. Unknown prices are never shown as zero. Small amounts show three decimals.
- Signed provider URLs are no longer sent to the browser: task lists and details, canvas documents and layer projects show only the host (layer `source_url` fields are restored server-side on save; user text containing URLs is kept as typed). Copy actions copy the local result link.
- Deleting a local asset lists the affected projects and canvases (with node counts) first and highlights references from other projects. Uploads made from a character are labelled with the character in All projects.
- Canvas: "Fit all nodes" now fits every node; unsaved input is sent when the page is closed or hidden; leaving after a failed save warns again; if the server rejects the final save, the next visit offers to restore or discard the local draft, merged field by field so finished results are never lost. New nodes land in view and selected; panels no longer cover focus targets or the prompt library.
- Canvas feedback: completion notices dismiss themselves, carry the task number and no longer cover the cost or generate button; node-group rename commits on Enter and the group bar stays usable at low zoom; larger connection hit areas; video progress shows stages instead of a fixed 50%; previews fit the window by default; per-type placeholders and consistent model names.
- Library and legacy tools: folder menus are no longer clipped; dialogs trap focus and return it on Esc (nested dialogs close one at a time); native confirms replaced; tags shown on cards; legacy task search matches substrings and model names; the layer studio shows the loaded source and lists the project immediately (marked 未分解 until decomposed); the cost ledger shows failed and cancelled tasks as not billed, with project/canvas and submit time.
- Each browser tab remembers its own project and canvas; new tabs open the most recent canvas.
- Consistent danger buttons and notice placement across the app.

## 1.7.0 - 2026-11-14

- Character library (Asset library → Characters, shared across all projects): each character has a text description, up to 8 reference images and an optional voice reference (WAV/MP3, up to 30 s). Images and audio are local assets referenced by the character, not copies; uploads made in the character library also appear in Local assets. Right-click an image node and choose "Add to character" to add a result.
- Choosing a character from the @ menu in a node prompt imports its images (and, for video and audio nodes, its voice reference) as ordinary references and writes a visible, editable 【人物】 block at the top of the prompt, following the Seedance 2.5 prompt guide (one line per character, multiple references declared as one person, voice usage stated, "not interchangeable" note for several characters). The character's name is inserted at the caret. Nothing is expanded or hidden at submit time.
- Nodes that used a character show when it has been updated (one click to sync) or deleted.
- Permanently deleting a local asset used by a character lists the affected characters first and then removes it from them.
- Fixed: prompts submitted with references reached the provider with Windows line endings; line breaks are now normalised for all generation routes.

## 1.6.0 - 2026-11-14

- Generation results are now written into the canvas by the server when a task finishes. A canvas open in two windows no longer reports "updated in another window" when a result arrives; edits made meanwhile are kept, and genuine edits in both windows still raise a conflict. Downstream "upstream updated" markers and reference ids are saved with the result.
- Video frame capture: "Capture last frame" and "Capture current frame" on video nodes create an image asset node (full resolution) next to the video, ready to start the next shot.
- Project cost ledger (Project menu → Cost (estimates)): estimated costs by canvas, node, type and date for canvas and legacy-tool tasks. Tasks without price data are counted as unknown and never as zero; failed, cancelled, result-unknown and in-progress tasks are listed separately. Estimates only, not actual charges.
- Long-task notifications: an in-page notice when a task succeeds, fails, is cancelled or has an unknown result (click to jump to the node), an unread count in the tab title while in the background, and optional system notifications (asked in-page first; can be turned off). While the tab is hidden the canvas checks task status every 30 seconds.
- Prompt library in canvas nodes: search and insert saved prompts at the caret, or save the current prompt; shared with the legacy tools.
- Test suite: all previously quarantined browser tests fixed (outdated assertions and shared fixture state).

## 1.5.2 - 2026-11-14

- Clicking an asset node now pans the canvas when needed so the node and its panel below are both visible, the same as generation nodes. Double-click still centres and zooms in.

## 1.5.1 - 2026-11-14

- Fixed: the prompt box in the image tool had collapsed to one or two lines; it fills its panel again.
- Fixed: the image output settings could be cut off at the top (only options from "Custom size" down were visible), notably on smaller or Retina-scaled screens. The panel now always stays inside the visible canvas, scrolling inside only when the canvas itself is too short.
- The node input panel now always sits directly below its node instead of jumping to the side or above.

## 1.5.0 - 2026-11-14

- Paste from the clipboard onto the canvas: images, videos and audio (including screenshots) become asset nodes at the pointer. Without files, Ctrl+V still pastes copied canvas nodes; plain text is ignored. Pasting inside text fields works as usual.
- Connect nodes by dragging from an output port and releasing over the target node (anywhere on it) or its input; releasing on empty canvas or pressing Escape cancels. Click-to-connect still works.
- Delete or Backspace removes the selected nodes (or the selected connection) in one undoable step; nodes that are generating are skipped with a notice.
- Double-clicking a node smoothly centres it and zooms to 300% (less if it would not fit). Maximum canvas zoom is now 800%. Reduced-motion settings jump without animation.
- The node menu has a "Preview" entry for images, video and audio; video and audio asset nodes now play inside the node.
- The image output settings panel shows every option at once without inner scrolling.
- When the generate button is disabled, hovering it explains why.
- Fixed: after deleting a reference's asset node and connecting a new image, `@图片1` stayed bound to the removed image and the generate button stayed disabled. A reference whose image was removed now points to the image at the same position (with a notice, undoable).
- Dropping or pasting several files adds all nodes at once after uploading, as one undo step.

## 1.4.0 - 2026-11-14

- Prompt references now use the `@图片1` / `@视频1` / `@音频1` form (per media type, in reference order), matching the Seedance 2.5 prompt guide. References behave as one unit: Backspace/Delete removes the whole reference, arrow keys and clicks never stop inside it, double-click selects it, and undo still works. Valid references are highlighted green, broken ones amber; hovering a reference previews its thumbnail. The old `[Image1]` form is no longer recognised and is treated as plain text.
- Reordering references still renumbers them in the prompt and now says so (undoable).
- Audio nodes expose voice (Vivi, Mindy, Kian, Jess, Opal or automatic), format (MP3/WAV/OGG Opus), sample rate and subtitles; length is decided by the content (up to 120 s).
- Canvas generation results are named "node name_task id" (with _2, _3… for extra images) in the asset library, cross-canvas import and downloads. Files on disk and older results keep their names.
- Duplicating a generation node keeps its references and upstream connections (not its results or stale marker).
- Refreshing returns to the last project and canvas.
- New projects ask for a name; the name dialogs accept Enter and Escape; long project names no longer squeeze the canvas name.
- Newly added nodes find free space instead of overlapping other nodes or groups.
- The "upstream updated" marker clears when the upstream returns to the original version.
- Fixed: remote asset cards overlapped their ID and status text; the last row was hidden behind the pager at 2560px.
- Fixed: the node-overlap hint blocked the connection ports beneath it.
- Fixed: progress updates saved the canvas on every tick, which could make a second open window report a conflict and leave a node stuck as generating.
- Keyframe groups show "尾帧" once both frames are set; asset library dates use local time like the task center.

## 1.3.2 - 2026-11-14

- Fixed: a canvas could stop saving while a generation was running, and permanently after a generation failed (task progress was sent with the document). Affected canvases save normally again.
- Audio asset nodes keep the note icon on the same line as the file name.
- On screens 2200px and wider the top bar now lines up with the sidebar and canvas edges.

## 1.3.1 - 2026-11-14

- Audio asset nodes stack the file name above the play button instead of overlapping it.
- The sidebar project name uses the free width next to the canvas name before truncating (full name still on hover).

## 1.3.0 - 2026-11-14

- Image and video nodes now follow the real aspect ratio of their result (or the chosen ratio before generation); connections, tidy layout, selection, dragging and node groups use the new sizes. Opening an older canvas whose nodes now overlap shows a one-time hint to tidy the canvas (undoable); nodes are never moved automatically.
- Themed audio and video player on nodes and in asset previews, keyboard accessible.
- The node panel places itself below, right, left or above the node to avoid covering other nodes and stays in view while panning and zooming.
- Video parameter pills always show ratio, resolution and duration in full.
- Panning or zooming the canvas no longer marks it as unsaved.
- At low zoom, nodes show only their icon and title, and titles stay readable.
- Batch-adding assets lays nodes out by their real sizes without overlaps.
- Themed dropdowns replace native selects in the asset library and provider settings; folders use compact rows; empty folders have no expand arrow; the library grid adapts to large screens.
- Screens 2200px and wider scale the whole shell (top bars, toolbars, sidebar, dialogs) consistently.
- The provider setting formerly called "default for this generation type" is now "initial preselection for new nodes": it only applies when you have not picked a provider for that node type yet.

## 1.2.0 - 2026-11-14

- New design language: restrained neutral near-black base with green used only as an accent (focus, selection, primary actions, generating state); glass effects limited to floating panels and menus.
- Unified button system (primary, secondary, ghost, danger, icon) with consistent sizing and subtle hover, press and focus states.
- Readable canvas zoom: locating a node zooms to 100%, fit-all never goes below 75%, node text is at least 12px; failed and generating nodes show their state directly on the node.
- Node panel parameters are a single row of compact pills with themed dropdowns and a round generate button; the panel is now fully opaque.
- Sidebar node rows show thumbnails or type icons with status dots; the assets tab shows the asset count; the more-actions menu is grouped.
- Layouts adapt to 1280×800 through 2560×1440 screens; the asset library grid scrolls independently with pagination always visible.

## 1.1.1 - 2026-11-13

- Canvas status alerts now sit above the bottom toolbar and can be dismissed, so they no longer cover node titles.
- Node status messages wrap up to three lines and show the full text on hover or focus.

## 1.1.0 - 2026-11-13

- Every image, video and audio generation node now chooses its own provider. The project-level default provider and the "inherit project default" option were removed; new nodes preselect the provider you last chose for that node type (BytePlus first, Cupsy for audio). Generating from a node without a provider is rejected with a clear message.

## 1.0.1 - 2026-11-13

- Layer decomposition now always uses the BytePlus image model (`generation.image.byteplus.model`); the separate `generation.layer` config section was removed. Existing v2 configs that still contain an empty `generation.layer` section can be cleaned with `scripts/config-drop-layer.py --apply`.

## 1.0.0 - 2026-11-13

First major release.

- Project → canvas → node workspace: multiple canvases per project, draggable image, video and audio generation nodes, explicit reference wiring (including video to video).
- Image and video generation through BytePlus Ark (Seedream 5.5 / Seedance) and Cupsy; audio generation through Cupsy (Seed Audio).
- Interface management: multiple named provider configurations, per-node selection with project defaults, immutable revisions for submitted tasks.
- Layer studio on BytePlus Ark Seedream 5.5: 2–100 layers, optional OCR, version restore and export.
- Asset library with asset groups and local assets, including select-all and permanent delete.
- Task center backed by real server-side tasks: search, pagination, favorites, trash and bulk download.
- Duplicate-billing protection: requests with an unknown provider outcome are never replayed automatically.
- Prompt Vault and fullscreen prompt editor.
- Configuration uses the `config.json` v2 format (`config_version: 2`): accounts under `providers.byteplus` / `providers.cupsy`, per-capability models under `generation`, deployment settings under `deployment`. The server only reads v2 and refuses to start on an invalid or older file; `scripts/migrate-config-v2.py` converts a pre-release v1 file (dry run by default).
