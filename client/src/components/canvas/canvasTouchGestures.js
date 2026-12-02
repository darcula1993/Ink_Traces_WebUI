// MOBILE-CANVAS-20261202: Pure math & pointer state machine for canvas touch gestures.
// No React, no DOM dependencies — directly unit-tested via node:test.

export const MIN_ZOOM = 0.2
export const MAX_ZOOM = 8
export const TOUCH_PAN_THRESHOLD = 4
export const TOUCH_NODE_DRAG_THRESHOLD = 10
export const LONG_PRESS_DELAY_MS = 480
export const LONG_PRESS_MOVE_LIMIT = 10
export const DOUBLE_TAP_DELAY_MS = 400
export const DOUBLE_TAP_MAX_DIST = 36

export function clampZoom(zoom, minZoom = MIN_ZOOM, maxZoom = MAX_ZOOM) {
  const min = Number.isFinite(minZoom) && minZoom > 0 ? minZoom : MIN_ZOOM
  const max = Number.isFinite(maxZoom) && maxZoom >= min ? maxZoom : Math.max(min, MAX_ZOOM)
  const numeric = Number(zoom)
  if (!Number.isFinite(numeric)) return Math.min(max, Math.max(min, 1))
  return Math.min(max, Math.max(min, numeric))
}

export function touchDistance(a, b) {
  if (!a || !b) return 0
  return Math.hypot((b.x || 0) - (a.x || 0), (b.y || 0) - (a.y || 0))
}

export function touchMidpoint(a, b) {
  if (!a && !b) return { x: 0, y: 0 }
  if (!a) return { x: b.x || 0, y: b.y || 0 }
  if (!b) return { x: a.x || 0, y: a.y || 0 }
  return { x: ((a.x || 0) + (b.x || 0)) / 2, y: ((a.y || 0) + (b.y || 0)) / 2 }
}

export function clientToSurface(point, rect = null) {
  const left = Number(rect?.left) || 0
  const top = Number(rect?.top) || 0
  return { x: (point?.x || 0) - left, y: (point?.y || 0) - top }
}

/**
 * Compute new canvas viewport for a 2-finger pinch + simultaneous midpoint pan.
 * Preserves world-space point under the initial pinch center (moving it to the current midpoint),
 * even when zoom is clamped against minZoom / maxZoom.
 */
export function computePinchViewport({
  startViewport,
  startA,
  startB,
  currentA,
  currentB,
  rect = null,
  minZoom = MIN_ZOOM,
  maxZoom = MAX_ZOOM,
}) {
  const baseZoom = clampZoom(startViewport?.zoom ?? 1, minZoom, maxZoom)
  const baseX = Number(startViewport?.x) || 0
  const baseY = Number(startViewport?.y) || 0

  const startMid = clientToSurface(touchMidpoint(startA, startB), rect)
  const currentMid = clientToSurface(touchMidpoint(currentA, currentB), rect)

  const startDist = touchDistance(startA, startB)
  const currentDist = touchDistance(currentA, currentB)
  const factor = startDist > 1e-6 && currentDist > 0 ? currentDist / startDist : 1
  const nextZoom = clampZoom(baseZoom * factor, minZoom, maxZoom)

  // World coordinate anchored under the initial pinch midpoint
  const worldX = (startMid.x - baseX) / baseZoom
  const worldY = (startMid.y - baseY) / baseZoom

  return {
    ...(startViewport || {}),
    zoom: nextZoom,
    x: currentMid.x - worldX * nextZoom,
    y: currentMid.y - worldY * nextZoom,
  }
}

export function computePanViewport({ startViewport, startPoint, currentPoint }) {
  const baseX = Number(startViewport?.x) || 0
  const baseY = Number(startViewport?.y) || 0
  const dx = (currentPoint?.x || 0) - (startPoint?.x || 0)
  const dy = (currentPoint?.y || 0) - (startPoint?.y || 0)
  return {
    ...(startViewport || {}),
    zoom: Number.isFinite(startViewport?.zoom) ? startViewport.zoom : 1,
    x: baseX + dx,
    y: baseY + dy,
  }
}

export function shouldCancelLongPress(startPoint, currentPoint, limit = LONG_PRESS_MOVE_LIMIT) {
  if (!startPoint || !currentPoint) return false
  return touchDistance(startPoint, currentPoint) >= limit
}

export function createTouchGestureState() {
  return {
    mode: 'idle', // 'idle' | 'pan' | 'node' | 'pinch' | 'longpress'
    pointers: new Map(), // pointerId -> { id, x, y, startX, startY }
    nodeId: null,
    startViewport: null,
    panOrigin: null,
    pinchIds: null,
    pinchStartA: null,
    pinchStartB: null,
    nodeOrigin: null,
    moved: false,
    longPressArmed: false,
    wasPinch: false,
  }
}

function clonePointers(pointers) {
  return new Map(pointers)
}

export function touchPointerDown(state, pointer, { target = 'surface', nodeId = null, viewport = null } = {}) {
  const current = state || createTouchGestureState()
  const pointers = clonePointers(current.pointers)
  const entry = {
    id: pointer.id,
    x: Number(pointer.x) || 0,
    y: Number(pointer.y) || 0,
    startX: Number(pointer.x) || 0,
    startY: Number(pointer.y) || 0,
  }
  pointers.set(entry.id, entry)

  if (pointers.size === 1) {
    if (target === 'node' && nodeId) {
      return {
        state: {
          mode: 'node',
          pointers,
          nodeId,
          startViewport: viewport ? { ...viewport } : null,
          panOrigin: null,
          pinchIds: null,
          pinchStartA: null,
          pinchStartB: null,
          nodeOrigin: { x: entry.x, y: entry.y },
          moved: false,
          longPressArmed: true,
          wasPinch: false,
        },
        action: { type: 'node-down', nodeId, point: { x: entry.x, y: entry.y } },
      }
    }
    return {
      state: {
        mode: 'pan',
        pointers,
        nodeId: null,
        startViewport: viewport ? { ...viewport } : null,
        panOrigin: { x: entry.x, y: entry.y },
        pinchIds: null,
        pinchStartA: null,
        pinchStartB: null,
        nodeOrigin: null,
        moved: false,
        longPressArmed: false,
        wasPinch: false,
      },
      action: { type: 'pan-start' },
    }
  }

  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]
    const cancelNode = current.mode === 'node'
    const cancelLongPress = current.longPressArmed
    const anchorViewport = viewport ? { ...viewport } : current.startViewport ? { ...current.startViewport } : { x: 0, y: 0, zoom: 1 }
    return {
      state: {
        mode: 'pinch',
        pointers,
        nodeId: null,
        startViewport: anchorViewport,
        panOrigin: null,
        pinchIds: [a.id, b.id],
        pinchStartA: { x: a.x, y: a.y },
        pinchStartB: { x: b.x, y: b.y },
        nodeOrigin: null,
        moved: true,
        longPressArmed: false,
        wasPinch: true,
      },
      action: { type: 'pinch-start', cancelNode, cancelLongPress },
    }
  }

  // 3+ fingers: retain active pinch / mode while recording the extra pointer.
  return {
    state: { ...current, pointers },
    action: { type: 'none' },
  }
}

export function touchPointerMove(
  state,
  pointer,
  {
    rect = null,
    minZoom = MIN_ZOOM,
    maxZoom = MAX_ZOOM,
    panThreshold = TOUCH_PAN_THRESHOLD,
    nodeDragThreshold = TOUCH_NODE_DRAG_THRESHOLD,
    longPressMoveLimit = LONG_PRESS_MOVE_LIMIT,
  } = {},
) {
  if (!state || !state.pointers.has(pointer.id)) {
    return { state: state || createTouchGestureState(), action: { type: 'none' } }
  }
  const pointers = clonePointers(state.pointers)
  const prev = pointers.get(pointer.id)
  const x = Number(pointer.x) || 0
  const y = Number(pointer.y) || 0
  pointers.set(pointer.id, { ...prev, x, y })

  if (state.mode === 'longpress') {
    return { state: { ...state, pointers }, action: { type: 'none' } }
  }

  if (state.mode === 'pinch' && Array.isArray(state.pinchIds)) {
    const [idA, idB] = state.pinchIds
    const curA = pointers.get(idA)
    const curB = pointers.get(idB)
    if (!curA || !curB) {
      return { state: { ...state, pointers }, action: { type: 'none' } }
    }
    const viewport = computePinchViewport({
      startViewport: state.startViewport,
      startA: state.pinchStartA,
      startB: state.pinchStartB,
      currentA: curA,
      currentB: curB,
      rect,
      minZoom,
      maxZoom,
    })
    return {
      state: { ...state, pointers, moved: true },
      action: { type: 'pinch-move', viewport },
    }
  }

  if (state.mode === 'pan' && state.panOrigin) {
    const dist = touchDistance(state.panOrigin, { x, y })
    if (!state.moved && dist < panThreshold) {
      return { state: { ...state, pointers }, action: { type: 'none' } }
    }
    const viewport = computePanViewport({
      startViewport: state.startViewport,
      startPoint: state.panOrigin,
      currentPoint: { x, y },
    })
    return {
      state: { ...state, pointers, moved: true },
      action: { type: 'pan-move', viewport },
    }
  }

  if (state.mode === 'node' && state.nodeOrigin) {
    const dx = x - state.nodeOrigin.x
    const dy = y - state.nodeOrigin.y
    const dist = Math.hypot(dx, dy)
    const crossedLongPress = state.longPressArmed && shouldCancelLongPress(state.nodeOrigin, { x, y }, longPressMoveLimit)
    if (!state.moved && dist < nodeDragThreshold) {
      return {
        state: { ...state, pointers, longPressArmed: crossedLongPress ? false : state.longPressArmed },
        action: crossedLongPress ? { type: 'cancel-longpress' } : { type: 'none' },
      }
    }
    return {
      state: { ...state, pointers, moved: true, longPressArmed: false },
      action: { type: 'node-move', nodeId: state.nodeId, dx, dy, cancelLongPress: state.longPressArmed },
    }
  }

  return { state: { ...state, pointers }, action: { type: 'none' } }
}

export function touchTriggerLongPress(state) {
  if (!state || state.mode !== 'node' || !state.longPressArmed || state.moved || state.pointers.size !== 1) {
    return { state: state || createTouchGestureState(), action: { type: 'none' } }
  }
  const only = [...state.pointers.values()][0]
  return {
    state: { ...state, mode: 'longpress', longPressArmed: false },
    action: {
      type: 'longpress',
      nodeId: state.nodeId,
      point: only ? { x: only.x, y: only.y } : state.nodeOrigin || { x: 0, y: 0 },
    },
  }
}

export function touchPointerUp(state, pointerId, { currentViewport = null } = {}) {
  if (!state || !state.pointers.has(pointerId)) {
    return { state: state || createTouchGestureState(), action: { type: 'none' } }
  }
  const pointers = clonePointers(state.pointers)
  pointers.delete(pointerId)

  if (pointers.size >= 2) {
    if (state.mode === 'pinch' && Array.isArray(state.pinchIds) && state.pinchIds.includes(pointerId)) {
      const [a, b] = [...pointers.values()]
      const anchorViewport = currentViewport ? { ...currentViewport } : state.startViewport
      return {
        state: {
          ...state,
          pointers,
          startViewport: anchorViewport ? { ...anchorViewport } : null,
          pinchIds: [a.id, b.id],
          pinchStartA: { x: a.x, y: a.y },
          pinchStartB: { x: b.x, y: b.y },
        },
        action: { type: 'pinch-reanchor' },
      }
    }
    return { state: { ...state, pointers }, action: { type: 'none' } }
  }

  if (pointers.size === 1) {
    const remaining = [...pointers.values()][0]
    if (state.mode === 'pinch') {
      const anchorViewport = currentViewport ? { ...currentViewport } : state.startViewport
      return {
        state: {
          mode: 'pan',
          pointers,
          nodeId: null,
          startViewport: anchorViewport ? { ...anchorViewport } : null,
          panOrigin: { x: remaining.x, y: remaining.y },
          pinchIds: null,
          pinchStartA: null,
          pinchStartB: null,
          nodeOrigin: null,
          moved: true,
          longPressArmed: false,
          wasPinch: true,
        },
        action: { type: 'pinch-to-pan' },
      }
    }
    return { state: { ...state, pointers }, action: { type: 'none' } }
  }

  // Last finger lifted
  const idle = createTouchGestureState()
  if (state.mode === 'node') {
    return {
      state: idle,
      action: {
        type: 'node-end',
        nodeId: state.nodeId,
        moved: state.moved,
        tap: !state.moved,
        cancelLongPress: state.longPressArmed,
      },
    }
  }
  if (state.mode === 'pan') {
    return {
      state: idle,
      action: {
        type: 'pan-end',
        moved: state.moved,
        tap: !state.moved && !state.wasPinch,
        wasPinch: state.wasPinch,
      },
    }
  }
  if (state.mode === 'pinch') {
    return { state: idle, action: { type: 'pinch-end' } }
  }
  if (state.mode === 'longpress') {
    return { state: idle, action: { type: 'longpress-end', nodeId: state.nodeId } }
  }
  return { state: idle, action: { type: 'none' } }
}

export function touchPointerCancel(state, pointerId = null, { currentViewport = null } = {}) {
  const current = state || createTouchGestureState()
  if (pointerId == null || !current.pointers.has(pointerId) || current.pointers.size <= 1) {
    return {
      state: createTouchGestureState(),
      action: {
        type: 'cancel-all',
        cancelNode: current.mode === 'node',
        cancelLongPress: current.longPressArmed,
      },
    }
  }
  return touchPointerUp(current, pointerId, { currentViewport })
}
