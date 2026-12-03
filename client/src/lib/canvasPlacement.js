import {nodeGeometry} from '../components/canvas/canvasGeometry.js'
import {groupBounds} from './canvasGroups.js'

// V140 #5: a newly added node starts at the requested point and moves to the
// nearest free slot (right first, then the next rows) so it never lands on an
// existing node or node group. Existing nodes are never moved.
const GAP = 40
const intersects = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
export function occupiedRects(document) {
  const nodes = document?.nodes || []
  return [
    ...nodes.map(node => ({ x: node.x, y: node.y, ...nodeGeometry(node) })),
    ...(document?.groups || []).map(group => groupBounds(group, nodes)).filter(Boolean),
  ]
}
export function freeNodePosition(document, node, start, { gap = GAP, columns = 12, rows = 40 } = {}) {
  const size = nodeGeometry(node), rects = occupiedRects(document)
  const blocked = point => rects.some(rect => intersects({ x: point.x - gap / 2, y: point.y - gap / 2, width: size.width + gap, height: size.height + gap }, rect))
  if (!blocked(start)) return { x: start.x, y: start.y }
  const stepX = size.width + gap, stepY = size.height + gap
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    if (!row && !column) continue
    const point = { x: start.x + column * stepX, y: start.y + row * stepY }
    if (!blocked(point)) return point
  }
  const rightEdge = rects.length ? Math.max(...rects.map(rect => rect.x + rect.width)) + gap : start.x
  return { x: Math.max(start.x, Math.round(rightEdge)), y: start.y }
}

// V2-REAL-USE F9: place a newly added asset node without overlapping any existing node OR node group.
export function freeAssetNodePosition(document, nodes, candidate, origin, { target = false, gap = 24 } = {}) {
  const size = nodeGeometry(candidate)
  const rects = [
    ...nodes.map(node => ({ x: node.x, y: node.y, ...nodeGeometry(node) })),
    ...(document?.groups || []).map(group => groupBounds(group, nodes)).filter(Boolean),
  ]
  const findBlocker = (x, y) => rects.find(rect => intersects({ x: x - gap / 2, y: y - gap / 2, width: size.width + gap, height: size.height + gap }, rect))
  let x = origin.x, y = origin.y
  for (let guard = 0; guard < 600; guard++) {
    const blocker = findBlocker(x, y)
    if (!blocker) return { x, y }
    if (target) y = blocker.y + blocker.height + gap
    else x = blocker.x + blocker.width + gap
  }
  return freeNodePosition({ nodes, groups: document?.groups || [] }, candidate, { x, y }, { gap })
}

// FIX-B2-20261114 #3: a node added from the toolbar must land inside the visible area. Search free slots
// inside `visible` (world rect) nearest to `start`; when the visible area has no free slot, fall back to
// freeNodePosition (the caller then pans to the node).
export function freeNodePositionInView(document, node, start, visible, { gap = GAP, step = 40 } = {}) {
  const size = nodeGeometry(node), rects = occupiedRects(document)
  const blocked = point => rects.some(rect => intersects({ x: point.x - gap / 2, y: point.y - gap / 2, width: size.width + gap, height: size.height + gap }, rect))
  const inside = point => point.x >= visible.x && point.y >= visible.y && point.x + size.width <= visible.x + visible.width && point.y + size.height <= visible.y + visible.height
  if (!blocked(start) && inside(start)) return { x: start.x, y: start.y }
  const unit = Math.max(step, Math.min(size.width, size.height) / 4), candidates = []
  for (let y = visible.y; y + size.height <= visible.y + visible.height; y += unit)
    for (let x = visible.x; x + size.width <= visible.x + visible.width; x += unit) candidates.push({ x, y })
  if (candidates.length > 20000) return freeNodePosition(document, node, start)
  candidates.sort((a, b) => Math.hypot(a.x - start.x, a.y - start.y) - Math.hypot(b.x - start.x, b.y - start.y))
  const found = candidates.find(point => !blocked(point))
  return found ? { x: Math.round(found.x), y: Math.round(found.y) } : freeNodePosition(document, node, start)
}

// UI-W1-CANVAS-20261203 #3: the smallest viewport change that keeps every rect (world units) visible — pan only when
// they fit at the current zoom, otherwise zoom out (never in) and centre them. `size` is the surface size in px.
export function viewportShowing(viewport, rects, size, { margin = 40, bottom = 96, minZoom = .2 } = {}) {
  if (!rects?.length || !size?.width || !size?.height) return viewport
  const minX = Math.min(...rects.map(r => r.x)), minY = Math.min(...rects.map(r => r.y))
  const maxX = Math.max(...rects.map(r => r.x + r.width)), maxY = Math.max(...rects.map(r => r.y + r.height))
  const availW = Math.max(1, size.width - 2 * margin), availH = Math.max(1, size.height - margin - bottom)
  const fitZoom = Math.min(availW / Math.max(1, maxX - minX), availH / Math.max(1, maxY - minY))
  if (fitZoom < viewport.zoom) {
    const zoom = Math.max(minZoom, fitZoom)
    return { zoom, x: margin + (availW - (maxX - minX) * zoom) / 2 - minX * zoom, y: margin + (availH - (maxY - minY) * zoom) / 2 - minY * zoom }
  }
  const zoom = viewport.zoom, axis = (offset, min, max, avail) => {
    const start = min * zoom + offset, end = max * zoom + offset
    return start < margin ? offset + margin - start : end > margin + avail ? offset + margin + avail - end : offset
  }
  return { zoom, x: axis(viewport.x, minX, maxX, availW), y: axis(viewport.y, minY, maxY, availH) }
}
