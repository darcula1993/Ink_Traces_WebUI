// MOB-M4-CANVAS-20261203: phone canvas "light edit" helpers (scheme A §5). Pure functions so the node unit tests can
// cover them without a browser: the edit card's settings summary, the 添加参考 node candidates, and the viewport pan
// that keeps the selected node clear of the bottom edit card.

import { mobileModelName } from '../mobile/mobileShellHelpers.js'

const KIND_TEXT = { image: '图片', video: '视频', audio: '音频' }

function modelLabel(provider, model) {
  if (!model) return ''
  const item = provider?.models?.find?.(entry => entry?.id === model)
  return mobileModelName(item?.name || item?.label || model)
}

// Accessible summary on the settings button. The shared parameter sheet edits node.params.
export function mobileEditChips(node, { gen = null, provider = null } = {}) {
  if (!node || !['image', 'video', 'audio'].includes(node.type)) return []
  const params = node.params || {}
  const chips = []
  if (node.type === 'audio') {
    const model = gen?.audioParams?.model || params.model || provider?.model || ''
    chips.push({ key: 'model', label: modelLabel(provider, model) || '选择模型', title: '模型' })
    return chips
  }
  const model = node.type === 'video' ? (gen?.model || params.model || '') : (params.model || provider?.model || '')
  chips.push({ key: 'model', label: modelLabel(provider, model) || '选择模型', title: '模型' })
  const ratio = node.type === 'video' ? (gen?.ratio?.value || params.ratio || '16:9') : (params.ratio || '1:1')
  const ratioLabel = { adaptive: '自适应', auto: '自动', custom: '自定义' }[ratio] || ratio
  if (ratio) chips.push({ key: 'ratio', label: ratioLabel, title: '画幅' })
  if (node.type === 'video') chips.push({ key: 'duration', label: Number(params.duration) === -1 ? '自动时长' : `${params.duration ?? 5}s`, title: '时长' })
  else if (params.resolution) chips.push({ key: 'resolution', label: params.resolution, title: '分辨率' })
  return chips
}

// Nodes that can be offered in 添加参考 → 画布节点 for `targetId`. Every other node with a live media result is listed;
// those that cannot be connected keep their reason (type, cycle, reference limit) and are shown disabled, already
// connected ones are marked. `refusalOf(sourceId)` is the studio's connectionRefusal for the target.
export function referenceCandidates(nodes = [], edges = [], targetId, { hasResult = () => false, refusalOf = () => '', kindOf = node => node?.asset?.kind } = {}) {
  if (!targetId) return []
  const connected = new Set(edges.filter(edge => edge.target === targetId).map(edge => edge.source))
  return nodes
    .filter(node => node.id !== targetId && hasResult(node))
    .map(node => {
      const linked = connected.has(node.id)
      const reason = linked ? '' : String(refusalOf(node.id) || '').replace(/；未接入参考$/, '')
      const kind = kindOf(node)
      return { id: node.id, title: node.title || '未命名节点', kind, kindText: KIND_TEXT[kind] || '媒体', linked, reason, disabled: linked || !!reason }
    })
    .sort((a, b) => Number(a.disabled) - Number(b.disabled))
}

// Smallest pan (zoom unchanged unless the node cannot fit) that keeps `rect` (world units) inside the surface area
// above the edit card. `size` is the surface size in px; `cardHeight` the part of the surface covered by the card.
export function viewportAvoidingCard(viewport, rect, size, cardHeight, { margin = 12, minZoom = 0.2 } = {}) {
  if (!viewport || !rect || !size?.width || !size?.height) return viewport
  const availH = Math.max(1, size.height - cardHeight - 2 * margin), availW = Math.max(1, size.width - 2 * margin)
  let zoom = viewport.zoom
  const fit = Math.min(availW / Math.max(1, rect.width), availH / Math.max(1, rect.height))
  if (fit < zoom) zoom = Math.max(minZoom, fit)
  const scale = zoom / viewport.zoom
  // Keep the same screen point under the node's centre when zooming out, then pan into the free area.
  const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2
  let x = scale === 1 ? viewport.x : (cx * viewport.zoom + viewport.x) - cx * zoom
  let y = scale === 1 ? viewport.y : (cy * viewport.zoom + viewport.y) - cy * zoom
  const left = rect.x * zoom + x, right = left + rect.width * zoom, top = rect.y * zoom + y, bottom = top + rect.height * zoom
  if (left < margin) x += margin - left
  else if (right > margin + availW) x -= right - (margin + availW)
  if (top < margin) y += margin - top
  else if (bottom > margin + availH) y -= bottom - (margin + availH)
  return { x, y, zoom }
}
