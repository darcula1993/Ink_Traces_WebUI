// MOB-M2-STREAM-20261203: pure helpers of the phone creation stream (scheme A, spec §4.1).
// Results of one tool type above, the input dock below; no 创作/结果 tabs. Node-testable — nothing
// here fetches, submits or retries a task.
import React from 'react'
import { ACTIVE_STATUSES, serverItem } from '../../gallery/taskModel.js'
import { mobileModelName } from '../mobileShellHelpers.js'

export const STREAM_PAGE_SIZE = 30
export const STREAM_POLL_DELAY = 4000
export const STREAM_KINDS = Object.freeze(['image', 'video', 'audio'])

export function streamKind(kind) {
  return STREAM_KINDS.includes(kind) ? kind : 'image'
}

// Server order is kept within each list; in-flight tasks (their own server-sorted query) are pinned
// on top and removed from the recent list so a task never shows twice.
export function mergeStreamTasks(activeTasks = [], recentTasks = []) {
  const seen = new Set()
  const out = []
  for (const task of activeTasks) {
    const id = Number(task?.id)
    if (!Number.isFinite(id) || seen.has(id)) continue
    if (!ACTIVE_STATUSES.has(task.status || 'pending')) continue
    seen.add(id)
    out.push(task)
  }
  for (const task of recentTasks) {
    const id = Number(task?.id)
    if (!Number.isFinite(id) || seen.has(id)) continue
    seen.add(id)
    out.push(task)
  }
  return out
}

// Viewable outputs of one task, in output order (deleted outputs are skipped). Each entry carries
// what the detail viewer and its actions need: display URL, library media id, kind and a name.
export function streamOutputs(item) {
  if (!item) return []
  const kind = item.type === 'video' || item.type === 'audio' ? item.type : 'image'
  const outputs = Array.isArray(item.outputs) ? item.outputs : []
  const list = []
  outputs.forEach((output, index) => {
    if (!output || output.deleted || !output.url) return
    list.push({
      index,
      kind,
      url: output.url,
      mediaId: output.media?.id || null,
      thumbnail: kind === 'image' ? (output.media?.thumbnailUrl || output.url) : (kind === 'video' ? item.poster || null : null),
      name: output.media?.name || `task-${item.taskId}-${kind}-${index + 1}`,
    })
  })
  if (!list.length) {
    // Legacy tasks without media entries: fall back to the plain result fields.
    if (kind === 'image') (item.images || []).forEach((url, index) => url && list.push({ index, kind, url, mediaId: null, thumbnail: url, name: `task-${item.taskId}-image-${index + 1}` }))
    if (kind === 'video' && item.video) list.push({ index: 0, kind, url: item.video, mediaId: null, thumbnail: item.poster || null, name: `task-${item.taskId}-video` })
    if (kind === 'audio' && item.audio) list.push({ index: 0, kind, url: item.audio, mediaId: null, thumbnail: null, name: `task-${item.taskId}-audio` })
  }
  return list
}

// Card shape of a task in the stream.
export function streamCardState(item) {
  if (!item) return 'empty'
  if (ACTIVE_STATUSES.has(item.status)) return 'running'
  if (item.status === 'failed') return 'failed'
  if (item.status === 'cancelled') return 'cancelled'
  if (item.resultDeleted) return 'deleted'
  return streamOutputs(item).length ? 'done' : 'empty'
}

export function toStreamItems(tasks) {
  return (tasks || []).map(task => serverItem(task))
}

// Wrap-free index step for the detail viewer (swipe left = next, right = previous).
export function stepIndex(index, delta, total) {
  if (!total) return 0
  const next = index + delta
  if (next < 0 || next >= total) return index
  return next
}

// Horizontal swipe → -1 / 0 / +1 (next). Vertical-dominant drags are ignored.
export function swipeDirection(dx, dy, threshold = 48) {
  if (!Number.isFinite(dx) || Math.abs(dx) < threshold) return 0
  if (Math.abs(dy) > Math.abs(dx)) return 0
  return dx < 0 ? 1 : -1
}

// Deterministic pseudo-waveform bar heights (0..1) for the compact audio row; no audio decoding.
export function waveformBars(seed, count = 36) {
  let value = (Math.abs(Number(seed) || 1) * 2654435761) % 4294967296
  const bars = []
  for (let i = 0; i < count; i += 1) {
    value = (value * 1664525 + 1013904223) % 4294967296
    const base = 0.28 + (value / 4294967296) * 0.62
    const envelope = 0.65 + 0.35 * Math.sin((i / count) * Math.PI)
    bars.push(Math.round(base * envelope * 100) / 100)
  }
  return bars
}

// Until App.jsx wires the stream props, read mode / onReuseTask / refreshToken from the TaskGallery
// element App already passes as `resultsView` (safe degrade; returns {} when absent).
export function findGalleryProps(node, depth = 0) {
  if (!node || depth > 4) return {}
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findGalleryProps(child, depth + 1)
      if (found.mode) return found
    }
    return {}
  }
  if (!React.isValidElement(node)) return {}
  const props = node.props || {}
  if (typeof props.mode === 'string' && ('onReuseTask' in props || 'refreshToken' in props)) {
    return { mode: props.mode, onReuseTask: props.onReuseTask, refreshToken: props.refreshToken }
  }
  return findGalleryProps(props.children, depth + 1)
}

export const STREAM_KIND_LABELS = Object.freeze({ image: '图片', video: '视频', audio: '音频' })

// MOB-M3-TABLET-20261203: phone dock collapses to one row while the stream is scrolled down; it
// re-expands only at the top (or when tapped — handled by the shell). Scrolling up keeps it collapsed.
export const DOCK_COLLAPSE_AFTER = 48
export function nextDockCollapsed(collapsed, top, previousTop) {
  const current = Number.isFinite(top) ? top : 0
  const previous = Number.isFinite(previousTop) ? previousTop : 0
  if (current <= 8) return false
  if (current > DOCK_COLLAPSE_AFTER && current - previous > 4) return true
  return Boolean(collapsed)
}

// Pull-down-to-close of the phone review: a mostly vertical downward drag past the threshold.
export function pullDismiss(dx, dy, threshold = 96) {
  if (!Number.isFinite(dy) || dy < threshold) return false
  return Math.abs(dy) > Math.abs(Number(dx) || 0) * 1.2
}

// The library entry of one viewable output (for 「复制到文件夹」), or null when it is not in the library.
export function outputLibraryMedia(item, output) {
  if (!item || !output?.mediaId) return null
  const media = (item.libraryMedia || []).find(entry => entry?.id === output.mediaId)
  return media || { id: output.mediaId, kind: output.kind }
}

// Clamp pinch / double-tap image review zoom within [min, max].
export function clampZoom(value, min = 1, max = 3) {
  const num = Number(value)
  if (!Number.isFinite(num)) return min
  return Math.min(max, Math.max(min, Math.round(num * 100) / 100))
}

// The image uses object-fit: contain. Do not pan a letterboxed axis past the
// edges of the visible photo, even when the phone is held sideways.
export function reviewPan(stage, image, zoom, x, y) {
  if (!image?.naturalWidth || !image.naturalHeight || !stage || zoom <= 1) return { x: 0, y: 0 }
  const fit = Math.min(stage.width / image.naturalWidth, stage.height / image.naturalHeight)
  const clamp = (value, size, viewport) => {
    const bound = Math.max(0, (size * fit * zoom - viewport) / 2)
    return bound ? Math.max(-bound, Math.min(bound, value)) : 0
  }
  return {
    x: clamp(x, image.naturalWidth, stage.width),
    y: clamp(y, image.naturalHeight, stage.height),
  }
}

// Compact single-line spec chips for darkroom review metadata bar (model · ratio/resolution/duration).
export function streamMetaChips(item) {
  if (!item) return []
  const params = item.params || {}
  const chips = []
  const model = params.model || params.model_name || ''
  if (model) chips.push(mobileModelName(model))
  const ratio = params.aspect_ratio === 'auto'
    ? '自动'
    : params.aspect_ratio === 'custom'
      ? (params.custom_width && params.custom_height ? `${params.custom_width}×${params.custom_height}` : '自定义')
      : (params.aspect_ratio || params.ratio || '')
  if (ratio) chips.push(String(ratio))
  const res = params.resolution || params.size || ''
  if (res) chips.push(String(res).toUpperCase() === '4K' ? '4K' : String(res))
  if (params.duration === -1) chips.push('自动时长')
  else if (params.duration) chips.push(`${params.duration}s`)
  if (item.type === 'audio' && params.output_format) chips.push(String(params.output_format).toUpperCase())
  return chips
}
