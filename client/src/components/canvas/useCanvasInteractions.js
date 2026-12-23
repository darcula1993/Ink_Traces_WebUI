import { useCallback, useEffect, useRef, useState } from 'react'
import { nodeGeometry, nodeEditorViewport, sameViewport } from './canvasGeometry'
import {
  MIN_ZOOM,
  MAX_ZOOM,
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_MOVE_LIMIT,
  DOUBLE_TAP_DELAY_MS,
  DOUBLE_TAP_MAX_DIST,
  createTouchGestureState,
  touchPointerDown,
  touchPointerMove,
  touchPointerUp,
  touchPointerCancel,
  touchTriggerLongPress,
} from './canvasTouchGestures'

const isTouchEvent = event => event?.pointerType === 'touch'
export const hasSelectModifier = event => Boolean(event?.shiftKey || event?.ctrlKey || event?.metaKey)

export default function useCanvasInteractions({
  rootRef,
  docRef,
  edit,
  drag,
  space,
  tool,
  blocked,
  minZoom = MIN_ZOOM,
  maxZoom = MAX_ZOOM,
  onContextMenu,
  onNodeMenu,
  onGestureStart,
  onGestureEnd,
  onGestureCancel,
  onNodeDouble,
  touchMarquee = false,
}) {
  const [selectedIds, setSelectedIds] = useState([])
  const idsRef = useRef([])
  const lastNodeClick = useRef(null)
  const [marquee, setMarquee] = useState(null)

  // Touch gesture state (only used when event.pointerType === 'touch'; mouse/pen stays 100% untouched).
  const touchRef = useRef(createTouchGestureState())
  const touchNodeDragRef = useRef(null)
  const longPressTimerRef = useRef(null)
  const blockedRef = useRef(blocked)
  blockedRef.current = blocked
  const onNodeMenuRef = useRef(onNodeMenu)
  onNodeMenuRef.current = onNodeMenu
  const onGestureCancelRef = useRef(onGestureCancel)
  onGestureCancelRef.current = onGestureCancel

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current != null) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }, [])

  useEffect(() => () => clearLongPressTimer(), [clearLongPressTimer])

  // MOB-M3-TABLET-CANVAS-20261203: on tablets a one-finger long press on blank canvas (no movement) switches that
  // finger to marquee selection; a plain drag still pans and two fingers still pinch. Phone/desktop: off.
  const surfaceHoldRef = useRef(null)
  const clearSurfaceHold = useCallback(() => {
    if (surfaceHoldRef.current) {
      clearTimeout(surfaceHoldRef.current.timer)
      surfaceHoldRef.current = null
    }
  }, [])
  useEffect(() => () => clearSurfaceHold(), [clearSurfaceHold])

  function armSurfaceHold(event) {
    clearSurfaceHold()
    const hold = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, timer: null }
    hold.timer = setTimeout(() => {
      if (surfaceHoldRef.current !== hold) return
      surfaceHoldRef.current = null
      const touch = touchRef.current
      if (blockedRef.current || tool === 'pan' || space.current || touch.pointers.size !== 1 || !touch.pointers.has(hold.pointerId) || touch.moved) return
      const rect = rootRef.current?.getBoundingClientRect()
      if (!rect) return
      touchRef.current = createTouchGestureState()
      drag.current = { type: 'marquee', touch: true, pointerId: hold.pointerId, startX: hold.x, startY: hold.y, rect, view: docRef.current.viewport, base: [] }
      choose([])
      setMarquee({ left: hold.x - rect.left, top: hold.y - rect.top, width: 0, height: 0 })
    }, LONG_PRESS_DELAY_MS)
    surfaceHoldRef.current = hold
  }

  function endTouchMarquee() {
    drag.current = null
    setMarquee(null)
  }

  const choose = useCallback(ids => {
    idsRef.current = ids
    setSelectedIds(ids)
  }, [])

  const selectSingle = useCallback((id, append = false) => {
    choose(id ? (append ? [...new Set([...idsRef.current, id])] : [id]) : [])
  }, [choose])

  function captureTouchPointer(pointerId) {
    try {
      rootRef.current?.setPointerCapture?.(pointerId)
    } catch {
      /* capture is optional on synthetic or released pointers */
    }
  }

  function armLongPress(nodeId) {
    clearLongPressTimer()
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null
      if (blockedRef.current) return
      const { state, action } = touchTriggerLongPress(touchRef.current)
      touchRef.current = state
      if (action.type !== 'longpress') return
      const meta = touchNodeDragRef.current
      touchNodeDragRef.current = null
      onGestureCancelRef.current?.()
      if (docRef.current.nodes.some(n => n.id === action.nodeId)) {
        const synthetic = {
          type: 'longpress',
          clientX: action.point.x,
          clientY: action.point.y,
          target: meta?.target || null,
          preventDefault() {},
          stopPropagation() {},
        }
        onNodeMenuRef.current?.(action.nodeId, synthetic)
      }
    }, LONG_PRESS_DELAY_MS)
  }

  function startTouchPointer(event, target, node = null, options = {}) {
    if (blocked) return
    event.stopPropagation()
    event.preventDefault()
    rootRef.current?.focus?.({ preventScroll: true })
    captureTouchPointer(event.pointerId)
    // A second finger ends a touch marquee (selection kept) and starts a normal touch gesture.
    if (drag.current?.touch) endTouchMarquee()
    clearSurfaceHold()

    const effectiveTarget = target === 'node' && node && tool !== 'pan' && !space.current ? 'node' : 'surface'
    const { state, action } = touchPointerDown(
      touchRef.current,
      { id: event.pointerId, x: event.clientX, y: event.clientY },
      { target: effectiveTarget, nodeId: effectiveTarget === 'node' ? node.id : null, viewport: docRef.current.viewport },
    )
    touchRef.current = state
    if (touchMarquee && action.type === 'pan-start' && state.pointers.size === 1) armSurfaceHold(event)

    if (action.type === 'node-down') {
      if (!idsRef.current.includes(node.id)) selectSingle(node.id)
      onGestureStart?.()
      const positions = new Map(
        docRef.current.nodes
          .filter(n => idsRef.current.includes(n.id))
          .map(n => [n.id, { x: n.x, y: n.y }]),
      )
      touchNodeDragRef.current = {
        nodeId: node.id,
        positions,
        zoom: docRef.current.viewport.zoom,
        activate: options.activate,
        target: event.target,
      }
      armLongPress(node.id)
    } else if (action.type === 'pinch-start') {
      clearLongPressTimer()
      if (action.cancelNode && touchNodeDragRef.current) {
        touchNodeDragRef.current = null
        onGestureCancel?.()
      }
    }
  }

  function startNode(event, node, options = {}) {
    if (blocked) return
    if (isTouchEvent(event)) {
      startTouchPointer(event, 'node', node, options)
      return
    }
    if (event.button === 1 || event.button === 2 || tool === 'pan' || space.current) {
      startSurface(event, node.id)
      return
    }
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    rootRef.current.focus({ preventScroll: true })
    if (event.shiftKey) selectSingle(node.id, true)
    else if (!idsRef.current.includes(node.id)) selectSingle(node.id)
    onGestureStart?.()
    const positions = new Map(
      docRef.current.nodes
        .filter(n => idsRef.current.includes(n.id))
        .map(n => [n.id, { x: n.x, y: n.y }]),
    )
    drag.current = {
      type: 'nodes',
      nodeId: node.id,
      positions,
      startX: event.clientX,
      startY: event.clientY,
      zoom: docRef.current.viewport.zoom,
      activate: options.activate,
      modified: hasSelectModifier(event),
    }
    rootRef.current.setPointerCapture(event.pointerId)
  }

  function startSurface(event, nodeId = null) {
    if (blocked) return
    if (isTouchEvent(event)) {
      startTouchPointer(event, 'surface', null)
      return
    }
    if (![0, 1, 2].includes(event.button)) return
    event.preventDefault()
    event.stopPropagation()
    rootRef.current.focus({ preventScroll: true })
    const rect = rootRef.current.getBoundingClientRect()
    const view = docRef.current.viewport
    if (event.button === 2 || event.button === 1 || tool === 'pan' || space.current) {
      drag.current = {
        type: 'pan',
        ...view,
        startX: event.clientX,
        startY: event.clientY,
        right: event.button === 2,
        nodeId,
        target: event.target,
        moved: false,
      }
    } else {
      drag.current = {
        type: 'marquee',
        startX: event.clientX,
        startY: event.clientY,
        rect,
        view,
        base: event.shiftKey ? [...idsRef.current] : [],
      }
      if (!event.shiftKey) choose([])
    }
    rootRef.current.setPointerCapture(event.pointerId)
  }

  function move(event) {
    const touchMarqueeDrag = isTouchEvent(event) && drag.current?.touch
    if (touchMarqueeDrag && event.pointerId !== drag.current.pointerId) return
    if (isTouchEvent(event) && !touchMarqueeDrag) {
      const hold = surfaceHoldRef.current
      if (hold && hold.pointerId === event.pointerId && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > LONG_PRESS_MOVE_LIMIT) clearSurfaceHold()
      if (touchRef.current.pointers.size === 0) return
      const rect = rootRef.current?.getBoundingClientRect() || null
      const { state, action } = touchPointerMove(
        touchRef.current,
        { id: event.pointerId, x: event.clientX, y: event.clientY },
        { rect, minZoom, maxZoom },
      )
      touchRef.current = state
      if (action.type === 'cancel-longpress') {
        clearLongPressTimer()
      } else if (action.type === 'pan-move' || action.type === 'pinch-move') {
        edit(current => ({ ...current, viewport: action.viewport }), { history: false })
      } else if (action.type === 'node-move') {
        if (action.cancelLongPress) clearLongPressTimer()
        const meta = touchNodeDragRef.current
        if (!meta) return
        edit(
          current => ({
            ...current,
            nodes: current.nodes.map(node =>
              meta.positions.has(node.id)
                ? {
                    ...node,
                    x: meta.positions.get(node.id).x + action.dx / meta.zoom,
                    y: meta.positions.get(node.id).y + action.dy / meta.zoom,
                  }
                : node,
            ),
          }),
          { history: false },
        )
      }
      return
    }

    const state = drag.current
    if (!state) return
    const dx = event.clientX - state.startX
    const dy = event.clientY - state.startY
    if (state.type === 'pan') {
      if (Math.hypot(dx, dy) < 4 && !state.moved) return
      state.moved = true
      edit(current => ({ ...current, viewport: { ...current.viewport, x: state.x + dx, y: state.y + dy } }))
    } else if (state.type === 'nodes') {
      if (Math.hypot(dx, dy) < 4 && !state.moved) return
      state.moved = true
      edit(
        current => ({
          ...current,
          nodes: current.nodes.map(node =>
            state.positions.has(node.id)
              ? {
                  ...node,
                  x: state.positions.get(node.id).x + dx / state.zoom,
                  y: state.positions.get(node.id).y + dy / state.zoom,
                }
              : node,
          ),
        }),
        { history: false },
      )
    } else if (Math.hypot(dx, dy) > 3) {
      const left = Math.min(state.startX, event.clientX) - state.rect.left
      const top = Math.min(state.startY, event.clientY) - state.rect.top
      const width = Math.abs(dx)
      const height = Math.abs(dy)
      const x = (left - state.view.x) / state.view.zoom
      const y = (top - state.view.y) / state.view.zoom
      setMarquee({ left, top, width, height })
      const hits = docRef.current.nodes
        .filter(
          n =>
            n.x + nodeGeometry(n).width >= x &&
            n.x <= x + width / state.view.zoom &&
            n.y + nodeGeometry(n).height >= y &&
            n.y <= y + height / state.view.zoom,
        )
        .map(n => n.id)
      choose([...new Set([...state.base, ...hits])])
    }
  }

  function end(event) {
    if (isTouchEvent(event) && drag.current?.touch) {
      if (event.pointerId === drag.current.pointerId) endTouchMarquee()
      return
    }
    if (isTouchEvent(event)) {
      if (surfaceHoldRef.current?.pointerId === event.pointerId) clearSurfaceHold()
      if (touchRef.current.pointers.size === 0) return
      const { state, action } = touchPointerUp(touchRef.current, event.pointerId, {
        currentViewport: docRef.current.viewport,
      })
      touchRef.current = state

      if (action.type === 'node-end') {
        clearLongPressTimer()
        const meta = touchNodeDragRef.current
        touchNodeDragRef.current = null
        onGestureEnd?.()
        if (action.tap && meta?.activate) {
          meta.activate()
          lastNodeClick.current = null
          return
        }
        if (action.tap) {
          const last = lastNodeClick.current
          const closeEnough =
            last?.id === action.nodeId &&
            event.timeStamp - last.time < DOUBLE_TAP_DELAY_MS &&
            Math.hypot(event.clientX - (last.x ?? event.clientX), event.clientY - (last.y ?? event.clientY)) <=
              DOUBLE_TAP_MAX_DIST
          if (closeEnough) {
            if (onNodeDouble) onNodeDouble(action.nodeId)
            else locate(action.nodeId)
            lastNodeClick.current = null
          } else {
            lastNodeClick.current = { id: action.nodeId, time: event.timeStamp, x: event.clientX, y: event.clientY }
          }
        } else {
          lastNodeClick.current = null
        }
      } else if (action.type === 'pan-end') {
        if (action.tap) {
          choose([])
        }
        lastNodeClick.current = null
      } else if (action.type === 'pinch-end' || action.type === 'longpress-end') {
        lastNodeClick.current = null
      }
      return
    }

    const state = drag.current
    if (state && (state.type === 'nodes' || (state.type === 'pan' && state.moved))) move(event)
    drag.current = null
    setMarquee(null)
    if (state?.type === 'nodes') onGestureEnd?.()
    if (state?.type === 'nodes' && !state.moved && state.activate) {
      state.activate()
      lastNodeClick.current = null
      return
    }
    if (state?.type === 'nodes' && !state.moved && (state.modified || hasSelectModifier(event))) {
      // 修饰键点击（Shift/Ctrl/Meta）是多选操作，不参与双击判定：既不作为第一击，也不作为第二击。
      lastNodeClick.current = null
      if (idsRef.current.length === 1) reveal(state.nodeId)
    } else if (state?.type === 'nodes' && !state.moved) {
      const last = lastNodeClick.current
      if (last?.id === state.nodeId && event.timeStamp - last.time < 400) {
        if (onNodeDouble) onNodeDouble(state.nodeId)
        else locate(state.nodeId)
        lastNodeClick.current = null
      } else {
        lastNodeClick.current = { id: state.nodeId, time: event.timeStamp }
        if (idsRef.current.length === 1) reveal(state.nodeId)
      }
    } else lastNodeClick.current = null
    if (state?.right && !state.moved) {
      const synthetic = {
        clientX: state.startX,
        clientY: state.startY,
        target: state.target,
        preventDefault() {},
        stopPropagation() {},
      }
      if (state.nodeId && docRef.current.nodes.some(n => n.id === state.nodeId)) onNodeMenu(state.nodeId, synthetic)
      else if (!state.nodeId) onContextMenu(synthetic)
    }
  }

  function reveal(id, center = false) {
    if (drag.current || touchRef.current.pointers.size > 0 || idsRef.current.length !== 1 || idsRef.current[0] !== id) return
    const node = docRef.current.nodes.find(n => n.id === id)
    const root = rootRef.current
    if (!node || !root) return
    // World coordinates start inside the surface border: frame against the inner size (as focusZoom does), not the outer box.
    const next = nodeEditorViewport(node, docRef.current.viewport, { width: root.clientWidth, height: root.clientHeight }, center, docRef.current.nodes)
    if (sameViewport(docRef.current.viewport, next)) return
    edit(current => ({ ...current, viewport: next }), { history: false, transient: true })
  }

  function locate(id) {
    const node = docRef.current.nodes.find(n => n.id === id)
    if (!node) return
    rootRef.current.focus({ preventScroll: true })
    selectSingle(id)
    reveal(id, true)
  }

  function cancel(event = null) {
    clearSurfaceHold()
    if (event && isTouchEvent(event) && drag.current?.touch) {
      endTouchMarquee()
      return
    }
    if (event && isTouchEvent(event)) {
      if (touchRef.current.pointers.size === 0) return
      const { state, action } = touchPointerCancel(touchRef.current, event.pointerId, {
        currentViewport: docRef.current.viewport,
      })
      touchRef.current = state
      if (action.type === 'cancel-all') {
        clearLongPressTimer()
        if (action.cancelNode && touchNodeDragRef.current) {
          touchNodeDragRef.current = null
          onGestureCancel?.()
        }
      }
      return
    }
    clearLongPressTimer()
    const hadTouchNode = touchRef.current.mode === 'node' && !!touchNodeDragRef.current
    touchRef.current = createTouchGestureState()
    touchNodeDragRef.current = null
    if (hadTouchNode || drag.current?.type === 'nodes') onGestureCancel?.()
    drag.current = null
    setMarquee(null)
  }

  return {
    selectedIds,
    choose,
    selected: selectedIds.length === 1 ? selectedIds[0] : null,
    selectSingle,
    startNode,
    startSurface,
    move,
    end,
    marquee,
    locate,
    reveal,
    cancel,
    hasActiveTouch: () => touchRef.current.pointers.size > 0,
    isTouchDraggingNodes: () => touchRef.current.mode === 'node' && touchRef.current.moved,
  }
}
