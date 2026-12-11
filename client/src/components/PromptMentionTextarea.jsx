import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ReactDOM from 'react-dom'
import { AudioLines, ChevronLeft, ChevronRight, Film, Image as ImageIcon, UserRound } from 'lucide-react'
import { referenceTokenRanges, referenceDeletionRange } from '../lib/referenceMedia.js'
import { arrowSelection, snapSelection, referenceAt } from '../lib/referenceCaret.js'

const MENU_WIDTH = 288
const SUBMENU_WIDTH = 272
const MENU_MAX_HEIGHT = 280
const CHARACTER_GROUP_KEYWORDS = ['角色卡', 'character', 'role']

function isCoarsePointerDevice() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches)
}

function isNarrowViewport() {
  return typeof window !== 'undefined' && window.innerWidth < 768
}

function isCompactMentionViewport() {
  return isNarrowViewport() || isCoarsePointerDevice()
}

function itemMatchesMentionQuery(item, query) {
  if (!query) return true
  return (
    String(item.label || '').toLowerCase().includes(query)
    || String(item.alias || '').toLowerCase().includes(query)
    || String(item.name || '').toLowerCase().includes(query)
  )
}

function queryMatchesCharacterGroup(query) {
  if (!query) return false
  return CHARACTER_GROUP_KEYWORDS.some(word => word.includes(query))
}

export function findPromptMention(value, cursor) {
  const safeValue = String(value || '')
  const safeCursor = Math.max(0, Math.min(Number(cursor) || 0, safeValue.length))
  const atIndex = safeValue.lastIndexOf('@', safeCursor - 1)
  if (atIndex < 0) return null

  const candidate = safeValue.slice(atIndex, safeCursor)
  // V140 #15: Chinese queries (@图 / @图片1 / @视频) as well as the English alias.
  // CHARACTER-LIBRARY-20261114 C: character names may also mix digits, _, - and · (e.g. @林2号).
  const match = candidate.match(/^@([a-zA-Z0-9_\-·\u4e00-\u9fff]*)$/)
  if (!match) return null
  return { start: atIndex, end: safeCursor, query: match[1].toLowerCase() }
}

export function insertPromptMention(value, mention, token) {
  const safeValue = String(value || '')
  if (!mention || !token) return { value: safeValue, cursor: mention?.end || 0 }
  const nextValue = `${safeValue.slice(0, mention.start)}${token}${safeValue.slice(mention.end)}`
  return { value: nextValue, cursor: mention.start + token.length }
}

function caretViewportPosition(textarea) {
  const style = window.getComputedStyle(textarea)
  const rect = textarea.getBoundingClientRect()
  const mirror = document.createElement('div')
  const copiedProperties = [
    'boxSizing', 'borderLeftWidth', 'borderRightWidth', 'borderTopWidth', 'borderBottomWidth',
    'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'letterSpacing', 'lineHeight',
    'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'textAlign', 'textIndent',
    'textTransform', 'wordSpacing', 'tabSize',
  ]

  mirror.style.position = 'fixed'
  mirror.style.left = `${rect.left}px`
  mirror.style.top = `${rect.top}px`
  mirror.style.width = `${rect.width}px`
  mirror.style.height = `${rect.height}px`
  mirror.style.visibility = 'hidden'
  mirror.style.overflow = 'hidden'
  mirror.style.whiteSpace = 'pre-wrap'
  mirror.style.wordWrap = 'break-word'
  copiedProperties.forEach(property => { mirror.style[property] = style[property] })
  mirror.textContent = textarea.value.slice(0, textarea.selectionStart)

  const marker = document.createElement('span')
  marker.textContent = textarea.value.slice(textarea.selectionStart) || '.'
  mirror.appendChild(marker)
  document.body.appendChild(mirror)

  const markerRect = marker.getBoundingClientRect()
  const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5
  const position = {
    left: markerRect.left - textarea.scrollLeft,
    top: markerRect.top - textarea.scrollTop,
    lineHeight,
  }
  mirror.remove()
  return position
}

// Text index of the reference token under a viewport point, via a mirror of the textarea's text layout.
function tokenAtPoint(textarea, ranges, clientX, clientY) {
  if (!ranges.length) return null
  const style = window.getComputedStyle(textarea), rect = textarea.getBoundingClientRect()
  const mirror = document.createElement('div')
  for (const property of ['boxSizing', 'borderLeftWidth', 'borderRightWidth', 'borderTopWidth', 'borderBottomWidth', 'borderStyle', 'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'letterSpacing', 'lineHeight', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'textAlign', 'textIndent', 'textTransform', 'wordSpacing', 'tabSize', 'overflowWrap', 'wordBreak']) mirror.style[property] = style[property]
  Object.assign(mirror.style, { position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, visibility: 'hidden', overflowX: 'hidden', overflowY: textarea.scrollHeight > textarea.clientHeight ? 'scroll' : 'hidden', whiteSpace: 'pre-wrap', wordWrap: 'break-word', borderColor: 'transparent' })
  const value = textarea.value, spans = []
  let cursor = 0
  for (const range of ranges) {
    mirror.appendChild(document.createTextNode(value.slice(cursor, range.start)))
    const span = document.createElement('span'); span.textContent = value.slice(range.start, range.end); mirror.appendChild(span); spans.push([span, range]); cursor = range.end
  }
  mirror.appendChild(document.createTextNode(value.slice(cursor) || ' '))
  document.body.appendChild(mirror)
  mirror.scrollTop = textarea.scrollTop
  let hit = null
  for (const [span, range] of spans) if ([...span.getClientRects()].some(box => clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom)) { hit = { range, box: span.getBoundingClientRect() }; break }
  mirror.remove()
  return hit
}

// V140 #18: a mirror layer above the textarea tints valid references green and stale ones amber.
// It copies the textarea's font, padding, wrapping and scroll, is aria-hidden and never takes pointer
// events, so typing, IME, selection and screen readers keep working on the textarea itself.
const MIRROR_PROPERTIES = ['boxSizing', 'borderLeftWidth', 'borderRightWidth', 'borderTopWidth', 'borderBottomWidth', 'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariantLigatures', 'letterSpacing', 'lineHeight', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'textAlign', 'textIndent', 'textTransform', 'wordSpacing', 'tabSize', 'overflowWrap', 'wordBreak', 'whiteSpace']
function ReferenceHighlight({ textareaRef, value, tokenState }) {
  const layerRef = useRef(null), [box, setBox] = useState(null)
  const ranges = useMemo(() => referenceTokenRanges(value), [value])
  useLayoutEffect(() => {
    const textarea = textareaRef.current
    if (!textarea || !ranges.length) return undefined
    const sync = () => {
      const style = window.getComputedStyle(textarea), copied = {}
      for (const property of MIRROR_PROPERTIES) copied[property] = style[property]
      const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
      const scrollbar = Math.max(0, textarea.offsetWidth - textarea.clientWidth - borders)
      setBox({ ...copied, left: textarea.offsetLeft, top: textarea.offsetTop, width: textarea.offsetWidth - scrollbar, height: textarea.offsetHeight })
      if (layerRef.current) layerRef.current.scrollTop = textarea.scrollTop
    }
    sync()
    const scroll = () => { if (layerRef.current) layerRef.current.scrollTop = textarea.scrollTop }
    const observer = new ResizeObserver(sync)
    observer.observe(textarea)
    textarea.addEventListener('scroll', scroll)
    return () => { observer.disconnect(); textarea.removeEventListener('scroll', scroll) }
  }, [textareaRef, ranges])
  useLayoutEffect(() => { if (layerRef.current && textareaRef.current) layerRef.current.scrollTop = textareaRef.current.scrollTop })
  if (!ranges.length || !box) return null
  const parts = []
  let cursor = 0
  for (const range of ranges) {
    parts.push(value.slice(cursor, range.start))
    parts.push(<mark key={range.start} className={`prompt-reference-token is-${tokenState(range.token)}`}>{value.slice(range.start, range.end)}</mark>)
    cursor = range.end
  }
  parts.push(`${value.slice(cursor)}\u200b`)
  const { left, top, width, height, ...font } = box
  return <div ref={layerRef} aria-hidden="true" className="prompt-reference-highlight" data-testid="prompt-reference-highlight" style={{ ...font, position: 'absolute', left, top, width, height, overflow: 'hidden', pointerEvents: 'none', color: 'transparent', borderStyle: 'solid', borderColor: 'transparent', background: 'transparent', margin: 0, zIndex: 1 }}>{parts}</div>
}

function MentionThumbnail({ item }) {
  if ((item.type === 'image' || item.type === 'character') && item.preview) {
    return <img src={item.preview} alt="" className="size-full object-cover" />
  }
  if (item.type === 'video' && item.thumbnail) {
    return <img src={item.thumbnail} alt="" className="size-full object-cover" />
  }
  if (item.type === 'video') return <Film size={16} />
  if (item.type === 'audio') return <AudioLines size={16} />
  if (item.type === 'character') return <UserRound size={16} />
  return <ImageIcon size={16} />
}

export default function PromptMentionTextarea({
  value,
  onValueChange,
  onMentionSelect,
  mentionItems = [],
  wrapperClassName = '',
  menuClassName = '',
  className = '',
  onKeyDown,
  onChange,
  referenceTokenState,
  filterMentionItems,
  isCharactersOnlyMention,
  onBlur,
  ...textareaProps
}) {
  const textareaRef = useRef(null), dismissedMention = useRef(null), composing = useRef(false), inserting = useRef(false)
  const groupButtonRef = useRef(null)
  const touchGestureRef = useRef(null)
  const recentTouchActionRef = useRef(0)
  const menuId = useId(), submenuId = useId()
  const [mention, setMention] = useState(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [submenuOpen, setSubmenuOpen] = useState(false)
  const [subActiveIndex, setSubActiveIndex] = useState(0)
  const [menuPosition, setMenuPosition] = useState({ left: 8, top: 8, width: MENU_WIDTH, maxHeight: MENU_MAX_HEIGHT, compact: false })
  const [submenuPosition, setSubmenuPosition] = useState({ left: 8, top: 8, inline: false, side: 'right', maxHeight: MENU_MAX_HEIGHT })
  // V140 #12: hovering a reference (or putting the caret on it) previews the referenced item on desktop only.
  // MOBILE-APP-V3: disabled on coarse pointer (touch) devices to prevent lingering [role="tooltip"] overlays.
  const [peek, setPeek] = useState(null), peekFrame = useRef(0), peekId = useId()
  const itemsByToken = useMemo(() => new Map(mentionItems.map(item => [item.token, item])), [mentionItems])
  const showPeek = (range, anchor, source) => {
    if (isCoarsePointerDevice()) { setPeek(null); return }
    if (!range) { setPeek(current => current?.source === source ? null : current); return }
    const item = itemsByToken.get(range.token)
    setPeek({ source, token: range.token, item, left: Math.max(8, Math.min(anchor.left, window.innerWidth - 248)), top: anchor.top })
  }
  const peekAtCaret = textarea => {
    if (isCoarsePointerDevice()) { setPeek(null); return }
    if (!textarea || textarea.selectionStart !== textarea.selectionEnd) { showPeek(null, null, 'caret'); return }
    const range = referenceTokenRanges(textarea.value).find(item => textarea.selectionStart > item.start && textarea.selectionStart <= item.end)
    if (!range) { showPeek(null, null, 'caret'); return }
    const caret = caretViewportPosition(textarea)
    showPeek(range, { left: caret.left, top: caret.top + caret.lineHeight + 6 }, 'caret')
  }

  // CARD-PROMPT-RESIZE-20261118: an optional per-mention filter (the card's @角色卡 button lists character cards only).
  const scopedItems = useMemo(() => mention && filterMentionItems ? filterMentionItems(mentionItems, mention) : mentionItems, [mention, mentionItems, filterMentionItems])
  const directCharactersOnly = useMemo(() => Boolean(mention && isCharactersOnlyMention?.(mention)), [mention, isCharactersOnlyMention])
  const query = (mention?.query || '').trim().toLowerCase()

  const { refItems, charItems, topEntries, groupMatchesQuery } = useMemo(() => {
    const refs = []
    const chars = []
    for (const item of scopedItems) {
      if (item?.type === 'character') chars.push(item)
      else if (item) refs.push(item)
    }
    const gMatch = queryMatchesCharacterGroup(query)
    const matchedRefs = query ? refs.filter(item => itemMatchesMentionQuery(item, query)) : refs
    const matchedChars = !query || gMatch ? chars : chars.filter(item => itemMatchesMentionQuery(item, query))
    const entries = directCharactersOnly
      ? matchedChars.map(item => ({ kind: 'item', item }))
      : [
          ...matchedRefs.map(item => ({ kind: 'item', item })),
          ...(matchedChars.length > 0 ? [{ kind: 'character-group', id: '__character-group__', label: '角色卡', count: matchedChars.length }] : []),
        ]
    return { refItems: matchedRefs, charItems: matchedChars, topEntries: entries, groupMatchesQuery: gMatch }
  }, [scopedItems, query, directCharactersOnly])

  const autoOpenSubmenu = Boolean(!directCharactersOnly && query && charItems.length > 0 && (refItems.length === 0 || groupMatchesQuery))
  const isSubmenuOpen = !directCharactersOnly && charItems.length > 0 && (submenuOpen || autoOpenSubmenu)

  useEffect(() => {
    if (!mention) {
      setSubmenuOpen(false)
      setSubActiveIndex(0)
      return
    }
    if (!query) {
      setSubmenuOpen(false)
    }
    setActiveIndex(0)
    setSubActiveIndex(0)
  }, [mention?.start, query, directCharactersOnly])

  useEffect(() => {
    if (activeIndex >= topEntries.length && topEntries.length > 0) setActiveIndex(0)
  }, [activeIndex, topEntries.length])

  useEffect(() => {
    if (subActiveIndex >= charItems.length && charItems.length > 0) setSubActiveIndex(0)
  }, [subActiveIndex, charItems.length])

  const updateMention = (nextValue, cursor) => {
    // While an asynchronous insert is pending (and right after it), selection events must not reopen the menu.
    if (inserting.current) { setMention(null); return }
    if(dismissedMention.current===`${nextValue}\u0000${cursor}`){setMention(null);return}
    dismissedMention.current=null
    let nextMention = findPromptMention(nextValue, cursor)
    // A complete reference (just inserted or typed out) does not reopen the menu.
    if (nextMention?.query && mentionItems.some(item => item.type !== 'character' && item.label.toLowerCase() === nextMention.query)) nextMention = null
    // Ordinary Chinese text after @ (not a reference query) does not open an empty menu.
    const hasCharacters = mentionItems.some(item => item?.type === 'character')
    if (
      nextMention?.query
      && (/[\u4e00-\u9fff]/.test(nextMention.query) || !/^[a-zA-Z]*\d*$/.test(nextMention.query))
      && !(hasCharacters && queryMatchesCharacterGroup(nextMention.query))
      && !mentionItems.some(item => [item.label, item.alias, item.name].some(text => String(text || '').toLowerCase().includes(nextMention.query)))
    ) nextMention = null
    // A repeated select event for the same query keeps the highlighted option.
    if (nextMention && mention && nextMention.start === mention.start && nextMention.query === mention.query) return
    setMention(nextMention)
    setActiveIndex(0)
    setSubmenuOpen(false)
    setSubActiveIndex(0)
  }

  const updateMenuPosition = () => {
    const textarea = textareaRef.current
    if (!textarea || !mention) return
    const caret = caretViewportPosition(textarea)
    const rowCount = isSubmenuOpen && submenuPosition.inline ? charItems.length + 1 : topEntries.length
    const estimatedHeight = Math.min(MENU_MAX_HEIGHT, Math.max(54, rowCount * 52 + 8))

    const narrow = isNarrowViewport()
    const compact = isCompactMentionViewport()
    const vv = compact ? window.visualViewport : null
    const vpTop = vv ? vv.offsetTop : 0
    const vpLeft = vv ? vv.offsetLeft : 0
    const vpWidth = vv ? vv.width : window.innerWidth
    const vpHeight = vv ? vv.height : window.innerHeight
    const vpBottom = vpTop + vpHeight
    const margin = narrow ? 12 : 8

    if (compact) {
      const rect = textarea.getBoundingClientRect()
      const maxAllowedWidth = Math.max(200, Math.round(vpWidth - margin * 2))
      const width = narrow
        ? Math.min(maxAllowedWidth, Math.max(220, Math.round(rect.width)))
        : Math.min(MENU_WIDTH, maxAllowedWidth)
      const desiredLeft = narrow ? Math.round(rect.left) : caret.left
      const left = Math.max(vpLeft + margin, Math.min(desiredLeft, vpLeft + vpWidth - width - margin))

      const belowTop = caret.top + caret.lineHeight + 6
      const aboveBottom = caret.top - 6
      const spaceBelow = Math.floor(vpBottom - belowTop - margin)
      const spaceAbove = Math.floor(aboveBottom - (vpTop + margin))
      const preferBelow = spaceBelow >= Math.min(estimatedHeight, 148) || spaceBelow >= spaceAbove
      const available = Math.max(96, preferBelow ? spaceBelow : spaceAbove)
      const maxHeight = Math.min(MENU_MAX_HEIGHT, available)
      const boxHeight = Math.min(estimatedHeight, maxHeight)
      const rawTop = preferBelow ? belowTop : aboveBottom - boxHeight
      const top = Math.max(vpTop + margin, Math.min(rawTop, vpBottom - boxHeight - margin))

      setMenuPosition({ left, top, width, maxHeight, compact: narrow })
      return
    }

    const below = caret.top + caret.lineHeight + 6
    const top = below + estimatedHeight <= window.innerHeight - 8
      ? below
      : Math.max(8, caret.top - estimatedHeight - 6)
    const left = Math.max(8, Math.min(caret.left, window.innerWidth - MENU_WIDTH - 8))
    setMenuPosition({ left, top, width: MENU_WIDTH, maxHeight: MENU_MAX_HEIGHT, compact: false })
  }

  useLayoutEffect(() => {
    if (!mention) return undefined
    updateMenuPosition()
    const vv = window.visualViewport
    window.addEventListener('resize', updateMenuPosition)
    window.addEventListener('scroll', updateMenuPosition, true)
    vv?.addEventListener('resize', updateMenuPosition)
    vv?.addEventListener('scroll', updateMenuPosition)
    return () => {
      window.removeEventListener('resize', updateMenuPosition)
      window.removeEventListener('scroll', updateMenuPosition, true)
      vv?.removeEventListener('resize', updateMenuPosition)
      vv?.removeEventListener('scroll', updateMenuPosition)
    }
  }, [mention, topEntries.length, isSubmenuOpen, charItems.length])

  useLayoutEffect(() => {
    if (!mention || !isSubmenuOpen) return
    const narrow = isNarrowViewport()
    const compact = isCompactMentionViewport()
    const vv = compact ? window.visualViewport : null
    const vw = vv ? vv.width : window.innerWidth
    const vh = vv ? vv.height : window.innerHeight
    const vpTop = vv ? vv.offsetTop : 0
    const rightLeft = menuPosition.left + menuPosition.width + 4
    const leftLeft = menuPosition.left - SUBMENU_WIDTH - 4
    const canPlaceRight = rightLeft + SUBMENU_WIDTH <= vw - 8
    const canPlaceLeft = leftLeft >= 8
    const inline = narrow || vw < 600 || (!canPlaceRight && !canPlaceLeft)
    if (inline) {
      setSubmenuPosition({ left: menuPosition.left, top: menuPosition.top, inline: true, side: 'inline', maxHeight: menuPosition.maxHeight })
      return
    }
    const anchorTop = groupButtonRef.current ? groupButtonRef.current.getBoundingClientRect().top - 4 : menuPosition.top
    const maxHeight = Math.min(MENU_MAX_HEIGHT, Math.max(120, Math.floor(vh - 16)))
    const estimatedHeight = Math.min(maxHeight, Math.max(54, charItems.length * 52 + 8))
    const top = Math.max(vpTop + 8, Math.min(anchorTop, vpTop + vh - estimatedHeight - 8))
    setSubmenuPosition({
      left: canPlaceRight ? rightLeft : leftLeft,
      top,
      inline: false,
      side: canPlaceRight ? 'right' : 'left',
      maxHeight,
    })
  }, [mention, isSubmenuOpen, menuPosition.left, menuPosition.top, menuPosition.width, menuPosition.maxHeight, charItems.length])

  const selectItem = item => {
    if (!mention) return
    const handled = onMentionSelect?.(item, mention)
    if (handled === false) return
    if (handled && typeof handled === 'object' && handled.handled) {
      setMention(null)
      setSubmenuOpen(false)
      inserting.current = true
      requestAnimationFrame(() => {
        textareaRef.current?.focus()
        if (Number.isInteger(handled.cursor)) textareaRef.current?.setSelectionRange(handled.cursor, handled.cursor)
        requestAnimationFrame(() => { inserting.current = false; setMention(null) })
      })
      return
    }
    // CHARACTER-LIBRARY-20261114 C: an asynchronous handler writes the text itself (one edit with its
    // references) and resolves to the caret position, or null when nothing was inserted.
    if (handled && typeof handled.then === 'function') {
      setMention(null)
      setSubmenuOpen(false)
      inserting.current = true
      const finish = cursor => requestAnimationFrame(() => {
        textareaRef.current?.focus()
        if (Number.isInteger(cursor)) textareaRef.current?.setSelectionRange(cursor, cursor)
        requestAnimationFrame(() => { inserting.current = false; setMention(null) })
      })
      handled.then(finish, () => finish(null))
      return
    }
    const inserted = insertPromptMention(value, mention, item.token)
    onValueChange(inserted.value)
    setMention(null)
    setSubmenuOpen(false)
    requestAnimationFrame(() => {
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(inserted.cursor, inserted.cursor)
    })
  }

  // Safe tap/click handlers: prevent focus steal on mouse and avoid triggering during touch scroll.
  const makeOptionHandlers = action => ({
    onMouseDown: event => {
      if (Date.now() - recentTouchActionRef.current < 450) {
        event.preventDefault()
        return
      }
      event.preventDefault()
      action()
    },
    onTouchStart: event => {
      const touch = event.touches?.[0]
      if (!touch) return
      touchGestureRef.current = { x: touch.clientX, y: touch.clientY, moved: false }
    },
    onTouchMove: event => {
      const state = touchGestureRef.current
      const touch = event.touches?.[0]
      if (!state || !touch) return
      if (Math.hypot(touch.clientX - state.x, touch.clientY - state.y) > 8) {
        state.moved = true
      }
    },
    onTouchEnd: event => {
      const state = touchGestureRef.current
      touchGestureRef.current = null
      if (!state || state.moved) return
      recentTouchActionRef.current = Date.now()
      if (event.cancelable) event.preventDefault()
      action()
    },
    onTouchCancel: () => {
      touchGestureRef.current = null
    },
  })

  const handleChange = event => {
    onChange?.(event)
    onValueChange(event.target.value)
    updateMention(event.target.value, event.target.selectionStart)
  }

  const isComposing = event => composing.current || event.nativeEvent?.isComposing || event.key === 'Process'
  // V140 #17: after clicks, Ctrl+arrows, ↑/↓ etc. a caret inside a reference snaps to its nearest boundary.
  const snapCaret = textarea => {
    if (!textarea) return
    const next = snapSelection(textarea.value, textarea.selectionStart, textarea.selectionEnd)
    if (next.start !== textarea.selectionStart || next.end !== textarea.selectionEnd) textarea.setSelectionRange(next.start, next.end, textarea.selectionDirection)
  }
  const handleKeyDown = event => {
    if (mention) {
      if (event.key === 'Escape') {
        dismissedMention.current=`${event.currentTarget.value}\u0000${event.currentTarget.selectionStart}`
        event.preventDefault()
        event.stopPropagation()
        setMention(null)
        setSubmenuOpen(false)
        return
      }
      if (isSubmenuOpen && charItems.length) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          setSubmenuOpen(false)
          return
        }
        if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
          event.preventDefault()
          const direction = event.key === 'ArrowDown' ? 1 : -1
          setSubActiveIndex(index => (index + direction + charItems.length) % charItems.length)
          return
        }
        if (['Enter', 'Tab'].includes(event.key)) {
          event.preventDefault()
          selectItem(charItems[subActiveIndex] || charItems[0])
          return
        }
      }
      if (!isSubmenuOpen && topEntries.length) {
        if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
          event.preventDefault()
          const direction = event.key === 'ArrowDown' ? 1 : -1
          setActiveIndex(index => (index + direction + topEntries.length) % topEntries.length)
          return
        }
        const currentEntry = topEntries[activeIndex] || topEntries[0]
        if (event.key === 'ArrowRight' && currentEntry?.kind === 'character-group') {
          event.preventDefault()
          setSubmenuOpen(true)
          setSubActiveIndex(0)
          return
        }
        if (['Enter', 'Tab'].includes(event.key)) {
          event.preventDefault()
          if (currentEntry?.kind === 'character-group') {
            setSubmenuOpen(true)
            setSubActiveIndex(0)
            return
          }
          if (currentEntry?.item) selectItem(currentEntry.item)
          return
        }
      }
    }
    if (!isComposing(event) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const textarea = event.currentTarget, range = referenceDeletionRange(textarea.value, textarea.selectionStart, textarea.selectionEnd, event.key)
      // Select the whole reference and let the browser delete it natively (native undo keeps working).
      if (range) textarea.setSelectionRange(range.start, range.end, event.key === 'Backspace' ? 'backward' : 'forward')
      // ←/→ jump over a whole reference; Shift+←/→ extend over it. Selection only, the text is unchanged.
      const jump = arrowSelection(textarea.value, textarea.selectionStart, textarea.selectionEnd, textarea.selectionDirection, event.key, event.shiftKey)
      if (jump) { event.preventDefault(); textarea.setSelectionRange(jump.start, jump.end, jump.direction) }
    }
    onKeyDown?.(event)
  }

  const renderItemOption = (item, index, selected, onHover) => (
    <button
      key={item.id || item.token}
      type="button"
      role="option"
      aria-selected={selected}
      className="prompt-mention-option"
      onMouseEnter={onHover}
      {...makeOptionHandlers(() => selectItem(item))}
    >
      <span className={`prompt-mention-thumbnail prompt-mention-thumbnail-${item.type}`}>
        <MentionThumbnail item={item} />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block font-mono text-xs font-semibold text-fg-1">{item.label}</span>
        <span className="block truncate text-xs text-fg-3">{item.name || item.label}</span>
      </span>
      <span className="font-mono text-xs text-accent">
        {item.type === 'character' ? (item.kind === 'prop' ? '物件卡' : '角色卡') : item.token}
      </span>
    </button>
  )

  const menu = mention && ReactDOM.createPortal(
    <>
      <div
        id={menuId}
        role="listbox"
        aria-label={directCharactersOnly ? '角色卡' : '参考素材'}
        data-testid="prompt-mention-menu"
        className={`prompt-mention-menu ${menuClassName}`}
        style={{
          left: menuPosition.left,
          top: menuPosition.top,
          width: menuPosition.width,
          maxWidth: menuPosition.compact ? 'calc(100vw - 24px)' : undefined,
          maxHeight: menuPosition.maxHeight,
        }}
      >
        {isSubmenuOpen && submenuPosition.inline ? (
          <div data-testid="prompt-mention-character-submenu" role="listbox" aria-label="角色卡">
            <button
              type="button"
              data-testid="prompt-mention-character-back"
              className="prompt-mention-submenu-back"
              {...makeOptionHandlers(() => setSubmenuOpen(false))}
            >
              <ChevronLeft size={14} aria-hidden="true" />
              <span>返回 · 角色卡（{charItems.length}）</span>
            </button>
            {charItems.map((item, index) => renderItemOption(
              item,
              index,
              index === subActiveIndex,
              () => setSubActiveIndex(index),
            ))}
          </div>
        ) : topEntries.length ? topEntries.map((entry, index) => {
          if (entry.kind === 'character-group') {
            const active = index === activeIndex || isSubmenuOpen
            return (
              <button
                key={entry.id}
                ref={groupButtonRef}
                type="button"
                role="option"
                aria-selected={active}
                aria-haspopup="listbox"
                aria-expanded={isSubmenuOpen}
                aria-controls={isSubmenuOpen ? submenuId : undefined}
                data-testid="prompt-mention-character-group"
                className={`prompt-mention-option prompt-mention-group-option ${isSubmenuOpen ? 'is-submenu-open' : ''}`}
                onMouseEnter={() => {
                  if (isCoarsePointerDevice()) return
                  setActiveIndex(index)
                  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
                  const canSideFlyout = vw >= 600 && (
                    menuPosition.left + menuPosition.width + SUBMENU_WIDTH + 12 <= vw
                    || menuPosition.left - SUBMENU_WIDTH - 12 >= 8
                  )
                  if (canSideFlyout) {
                    setSubmenuOpen(true)
                    setSubActiveIndex(0)
                  }
                }}
                {...makeOptionHandlers(() => {
                  setActiveIndex(index)
                  setSubmenuOpen(true)
                  setSubActiveIndex(0)
                })}
              >
                <span className="prompt-mention-thumbnail prompt-mention-thumbnail-character">
                  <UserRound size={16} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block font-mono text-xs font-semibold text-fg-1">角色卡</span>
                  <span className="block truncate text-xs text-fg-3">{entry.count} 张角色卡 · 展开选择</span>
                </span>
                <span className="prompt-mention-group-chevron" aria-hidden="true">
                  <span className="prompt-mention-group-count">{entry.count}</span>
                  <ChevronRight size={14} />
                </span>
              </button>
            )
          }
          return renderItemOption(
            entry.item,
            index,
            index === activeIndex && !isSubmenuOpen,
            () => {
              setActiveIndex(index)
              if (!autoOpenSubmenu) setSubmenuOpen(false)
            },
          )
        }) : (
          <div className="px-3 py-4 text-center text-xs text-fg-3">
            {directCharactersOnly
              ? '暂无可用角色卡'
              : (mentionItems.length ? '没有匹配的参考素材或角色卡' : '暂无参考素材或角色卡')}
          </div>
        )}
      </div>
      {isSubmenuOpen && !submenuPosition.inline && (
        <div
          id={submenuId}
          role="listbox"
          aria-label="角色卡"
          data-testid="prompt-mention-character-submenu"
          data-side={submenuPosition.side}
          className={`prompt-mention-menu prompt-mention-submenu ${menuClassName}`}
          style={{ left: submenuPosition.left, top: submenuPosition.top, width: SUBMENU_WIDTH, maxHeight: submenuPosition.maxHeight }}
        >
          <div className="prompt-mention-submenu-head">
            <span>角色卡</span>
            <span>{charItems.length}</span>
          </div>
          {charItems.map((item, index) => renderItemOption(
            item,
            index,
            index === subActiveIndex,
            () => setSubActiveIndex(index),
          ))}
        </div>
      )}
    </>,
    document.body,
  )

  return (
    <div className={wrapperClassName} style={/(^|\s)(absolute|fixed|sticky|relative)(\s|$)/.test(wrapperClassName || '') ? undefined : { position: 'relative' }}>
      <textarea
        {...textareaProps}
        ref={textareaRef}
        value={value}
        className={className}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onClick={event => { if (!composing.current && event.detail < 2) snapCaret(event.currentTarget); updateMention(event.currentTarget.value, event.currentTarget.selectionStart); peekAtCaret(event.currentTarget) }}
        onSelect={event => {
          if (document.activeElement === event.currentTarget) {
            updateMention(event.currentTarget.value, event.currentTarget.selectionStart)
          }
        }}
        onScroll={() => { updateMenuPosition(); setPeek(null) }}
        onBlur={event => { setMention(null); setPeek(null); onBlur?.(event) }}
        onKeyUp={event => { if (!isComposing(event) && !event.shiftKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) snapCaret(event.currentTarget); peekAtCaret(event.currentTarget) }}
        onMouseUp={event => { const textarea = event.currentTarget; if (!composing.current) requestAnimationFrame(() => { if (document.activeElement === textarea && event.detail < 2) snapCaret(textarea) }) }}
        onDoubleClick={event => { const textarea = event.currentTarget, range = referenceAt(textarea.value, textarea.selectionStart, textarea.selectionEnd); if (range) textarea.setSelectionRange(range.start, range.end, 'forward') }}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={() => { composing.current = false }}
        onMouseMove={event => {
          if (isCoarsePointerDevice()) return
          const textarea = event.currentTarget, x = event.clientX, y = event.clientY
          cancelAnimationFrame(peekFrame.current)
          peekFrame.current = requestAnimationFrame(() => {
            const hit = tokenAtPoint(textarea, referenceTokenRanges(textarea.value), x, y)
            showPeek(hit?.range, hit && { left: hit.box.left, top: hit.box.bottom + 6 }, 'pointer')
          })
        }}
        onMouseLeave={() => { cancelAnimationFrame(peekFrame.current); showPeek(null, null, 'pointer') }}
        aria-describedby={[textareaProps['aria-describedby'], peek && !mention && !isCoarsePointerDevice() ? peekId : null].filter(Boolean).join(' ') || undefined}
        aria-autocomplete="list"
        aria-controls={mention ? menuId : undefined}
        aria-expanded={Boolean(mention)}
      />
      <ReferenceHighlight textareaRef={textareaRef} value={String(value || '')} tokenState={referenceTokenState || (token => itemsByToken.has(token) ? 'valid' : 'invalid')} />
      {menu}
      {peek && !mention && !isCoarsePointerDevice() && ReactDOM.createPortal(
        <div id={peekId} role="tooltip" data-testid="prompt-reference-preview" className={`prompt-mention-menu prompt-reference-preview ${menuClassName}`} style={{ left: peek.left, top: peek.top, width: 240 }}>
          {peek.item ? <div className="prompt-mention-option">
            <span className={`prompt-mention-thumbnail prompt-mention-thumbnail-${peek.item.type}`}><MentionThumbnail item={peek.item} /></span>
            <span className="min-w-0 flex-1 text-left"><span className="block font-mono text-xs font-semibold text-fg-1">{peek.token}</span><span className="block truncate text-xs text-fg-3" title={peek.item.name}>{peek.item.name || peek.item.label}</span></span>
          </div> : <div className="px-3 py-2 text-xs text-fg-3">{peek.token}：没有对应的参考素材</div>}
        </div>,
        document.body,
      )}
    </div>
  )
}
