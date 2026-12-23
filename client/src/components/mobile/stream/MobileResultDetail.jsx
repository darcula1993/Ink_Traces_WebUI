// MOB-M2-STREAM-20261203 + MOBILE-APP-V3: full-screen darkroom result review (spec §4.1).
// Neutral #060608 stage, tap to toggle chrome, double-tap 2x zoom + pinch 1x-3x + pan,
// horizontal swipe between outputs, pull-down-to-close with backdrop fade, metadata chips,
// expandable prompt + copy button, audio subtitle download, cross-type reference shortcuts
// in 「…」, and immediate single-item move-to-trash (producer decision 12-03/04, 8s undo toast).
import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import axios from 'axios'
import { AudioLines, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Download, Film, FolderInput, Heart, Info, Layers3, MoreHorizontal, Plus, RotateCcw, Subtitles, Trash2, X } from 'lucide-react'
import useModalFocus, { isTopModal } from '../../ui/useModalFocus'
import { formatTime, subtitleFormatLabel, taskDownloadUrl, uniqueDownloadName } from '../../gallery/taskModel.js'
import { announceMediaStatusChange } from '../../gallery/taskDeletePreview.js'
import { buildLayerSourceRequest, requestLayerSource } from '../../../lib/canvasBridge.js'
import MoveToFolderDialog from '../../library/MoveToFolderDialog.jsx'
import { clampZoom, outputLibraryMedia, pullDismiss, reviewPan, stepIndex, streamMetaChips, streamOutputs, swipeDirection } from './streamModel.js'

const DOUBLE_TAP_MS = 280

function triggerDownload(href, filename) {
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

function pointerDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export default function MobileResultDetail({
  item,
  initialIndex = 0,
  onClose,
  onReuse,
  onUseAsReference,
  onFavoriteChanged,
  onTrashed,
  notify,
  layout = 'phone',
}) {
  const isTablet = layout === 'tablet'
  const ref = useRef(null)
  const openedAt = useRef(new Date())
  const pointersRef = useRef(new Map())
  const gestureRef = useRef(null)
  const lastTapRef = useRef(null)
  const imageRef = useRef(null)
  const singleTapTimerRef = useRef(0)
  const copyTimerRef = useRef(0)
  const outputs = streamOutputs(item)
  const [index, setIndex] = useState(() => Math.min(Math.max(0, initialIndex), Math.max(0, outputs.length - 1)))
  const [menuOpen, setMenuOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [favorite, setFavorite] = useState(Boolean(item?.favorite))
  const [status, setStatus] = useState('')
  const [copyMedia, setCopyMedia] = useState(null)
  const [pullY, setPullY] = useState(0)
  const [chromeHidden, setChromeHidden] = useState(false)
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(zoom)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [showMetadata, setShowMetadata] = useState(false)
  const [promptExpanded, setPromptExpanded] = useState(false)
  const [promptCopied, setPromptCopied] = useState(false)
  const [subtitleMeta, setSubtitleMeta] = useState(() => (
    item?.subtitleUrl ? { url: item.subtitleUrl, format: subtitleFormatLabel(item) } : null
  ))
  useModalFocus(ref, true)

  const current = outputs[index] || null
  const total = outputs.length
  const go = delta => {
    window.clearTimeout(singleTapTimerRef.current)
    lastTapRef.current = null
    setIndex(previous => stepIndex(previous, delta, total))
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  useEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [index])

  useEffect(() => { zoomRef.current = zoom }, [zoom])

  // The review stage also resizes when the user hides the toolbar or expands
  // a prompt. Keep the current focal point inside the new image bounds.
  useEffect(() => {
    const image = imageRef.current
    const stage = image?.parentElement
    if (!stage || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(([entry]) => {
      const scale = zoomRef.current
      if (scale <= 1 || !entry) return
      setPan(previous => {
        const next = reviewPan(entry.contentRect, image, scale, previous.x, previous.y)
        return next.x === previous.x && next.y === previous.y ? previous : next
      })
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [current?.url])

  // Audio subtitle detection: use existing subtitleUrl or probe /api/tasks/:id/subtitle?meta=1 lazily.
  useEffect(() => {
    if (item?.subtitleUrl) {
      setSubtitleMeta({ url: item.subtitleUrl, format: subtitleFormatLabel(item) })
      return undefined
    }
    if (item?.type !== 'audio' || !item?.taskId || item?.resultDeleted) {
      setSubtitleMeta(null)
      return undefined
    }
    let alive = true
    axios.get(`/api/tasks/${item.taskId}/subtitle`, { params: { meta: 1 } }).then(response => {
      if (!alive) return
      const data = response.data || {}
      if (data.available || data.url || data.local_subtitle) {
        const url = data.url || data.local_subtitle || `/api/tasks/${item.taskId}/subtitle`
        const fmt = String(data.format || data.subtitle_format || '').toUpperCase() || subtitleFormatLabel({ subtitleUrl: url })
        setSubtitleMeta({ url, format: fmt })
      }
    }).catch(() => {})
    return () => { alive = false }
  }, [item?.resultDeleted, item?.subtitleFormat, item?.subtitleUrl, item?.taskId, item?.type])

  useEffect(() => () => {
    window.clearTimeout(singleTapTimerRef.current)
    window.clearTimeout(copyTimerRef.current)
  }, [])

  useEffect(() => {
    const onKey = event => {
      if (!isTopModal(ref) || copyMedia) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (menuOpen) setMenuOpen(false)
        else if (zoom > 1) { setZoom(1); setPan({ x: 0, y: 0 }) }
        else onClose?.()
      } else if (event.key === 'ArrowRight') go(1)
      else if (event.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    document.body.classList.add('mobile-stream-detail-open')
    return () => document.body.classList.remove('mobile-stream-detail-open')
  }, [])

  const say = text => { setStatus(text); notify?.(text) }

  const reuse = () => {
    if (!onReuse || !item?.source) return
    onReuse(item.source)
    onClose?.()
  }

  const buildRefPayload = (extra = {}) => ({
    kind: current.kind,
    url: current.url,
    mediaId: current.mediaId,
    name: current.name,
    taskId: item.taskId,
    outputIndex: current.index,
    ...extra,
  })

  const useAsReference = (extra = {}) => {
    if (!onUseAsReference || !current) return
    setMenuOpen(false)
    const accepted = onUseAsReference(buildRefPayload(extra))
    if (accepted !== false) onClose?.()
  }

  const decompose = () => {
    if (!current || current.kind !== 'image') return
    const payload = buildLayerSourceRequest({ id: current.mediaId || '', url: current.url.split('?', 1)[0], name: current.name })
    if (!payload) { say('这张结果暂时无法载入图层工作台'); return }
    requestLayerSource(payload)
    onClose?.()
  }

  const toggleFavorite = async () => {
    if (busy || !item?.taskId) return
    const next = !favorite
    setBusy(true)
    try {
      const response = await axios.patch(`/api/tasks/${item.taskId}/favorite`, { favorite: next })
      setFavorite(next)
      onFavoriteChanged?.(item.taskId, next, response.data?.task?.favorite_groups || [])
      setStatus(next ? '已收藏' : '已取消收藏')
    } catch (requestError) {
      say(requestError.response?.data?.error || '收藏状态更新失败')
    } finally {
      setBusy(false)
    }
  }

  const save = (original = false) => {
    if (!current) return
    triggerDownload(taskDownloadUrl(item, current.url.split('?', 1)[0], original) || current.url, uniqueDownloadName(item, current.index, current.url, openedAt.current, original))
    setMenuOpen(false)
  }

  const copyPrompt = async () => {
    const text = item?.prompt || ''
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setPromptCopied(true)
      setStatus('已复制提示词')
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setPromptCopied(false), 2000)
    } catch {
      setPromptCopied(false)
      setPromptExpanded(true)
      say('复制失败，请长按文本复制')
    }
  }

  // Producer decision 2026-12-03/04: single-item move to trash on phone/tablet executes immediately
  // and offers an ~8s undo toast (restore endpoint) instead of a blocking confirmation modal.
  const moveToTrash = async () => {
    setMenuOpen(false)
    if (busy || !item?.taskId) return
    setBusy(true)
    try {
      const { data } = await axios.delete(`/api/tasks/${item.taskId}`)
      announceMediaStatusChange()
      onTrashed?.(item.taskId, data?.provider_notice)
      onClose?.()
    } catch (requestError) {
      say(requestError.response?.data?.error || '移到回收站失败')
      setBusy(false)
    }
  }

  const openCopy = () => {
    setMenuOpen(false)
    const media = outputLibraryMedia(item, current)
    if (media) setCopyMedia([media])
  }

  const resetZoom = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  const onPointerDown = event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.target?.closest?.('button, a, video, audio')) return
    if (menuOpen) { setMenuOpen(false); return }
    if (event.isTrusted) event.currentTarget.setPointerCapture?.(event.pointerId)
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const pts = [...pointersRef.current.values()]
    if (pts.length === 2 && current?.kind === 'image') {
      window.clearTimeout(singleTapTimerRef.current)
      lastTapRef.current = null
      const stage = event.currentTarget.getBoundingClientRect()
      gestureRef.current = {
        mode: 'pinch',
        stage,
        x: (pts[0].x + pts[1].x) / 2 - stage.left - stage.width / 2 - pan.x,
        y: (pts[0].y + pts[1].y) / 2 - stage.top - stage.height / 2 - pan.y,
        startDist: Math.max(1, pointerDistance(pts[0], pts[1])),
        startZoom: zoom,
        moved: true,
      }
      setPullY(0)
      return
    }
    if (pts.length === 1) {
      gestureRef.current = {
        mode: zoom > 1 ? 'pan' : 'drag',
        stage: event.currentTarget.getBoundingClientRect(),
        x: event.clientX,
        y: event.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
        moved: false,
      }
    }
  }

  const onPointerMove = event => {
    if (!pointersRef.current.has(event.pointerId)) return
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const gesture = gestureRef.current
    if (!gesture) return
    const pts = [...pointersRef.current.values()]
    if (gesture.mode === 'pinch' && pts.length >= 2) {
      const dist = pointerDistance(pts[0], pts[1])
      const nextZoom = clampZoom(gesture.startZoom * (dist / gesture.startDist))
      if (nextZoom <= 1.03) { resetZoom(); return }
      const { stage } = gesture
      const factor = nextZoom / gesture.startZoom
      setZoom(nextZoom)
      setPan(reviewPan(stage, imageRef.current, nextZoom,
        (pts[0].x + pts[1].x) / 2 - stage.left - stage.width / 2 - gesture.x * factor,
        (pts[0].y + pts[1].y) / 2 - stage.top - stage.height / 2 - gesture.y * factor,
      ))
      return
    }
    const dx = event.clientX - gesture.x
    const dy = event.clientY - gesture.y
    if (Math.hypot(dx, dy) > 8) gesture.moved = true
    if (gesture.mode === 'pan') {
      setPan(reviewPan(gesture.stage, imageRef.current, zoom, gesture.startPanX + dx, gesture.startPanY + dy))
      return
    }
    if (!isTablet && zoom <= 1) {
      setPullY(dy > 0 && dy > Math.abs(dx) ? dy : 0)
    }
  }

  const onPointerUp = event => {
    if (!pointersRef.current.delete(event.pointerId)) return
    const gesture = gestureRef.current
    if (pointersRef.current.size > 0) {
      if (pointersRef.current.size === 1) gestureRef.current = null
      return
    }
    gestureRef.current = null
    setPullY(0)
    if (!gesture) return
    if (gesture.mode === 'pinch') return
    const dx = event.clientX - gesture.x
    const dy = event.clientY - gesture.y
    if (gesture.mode === 'drag') {
      if (!isTablet && pullDismiss(dx, dy)) { onClose?.(); return }
      const direction = swipeDirection(dx, dy)
      if (direction) { go(direction); return }
    }
    if (!gesture.moved) {
      const previous = lastTapRef.current
      const tap = { x: event.clientX, y: event.clientY, time: Date.now() }
      window.clearTimeout(singleTapTimerRef.current)
      if (current?.kind === 'image' && previous && tap.time - previous.time < DOUBLE_TAP_MS && pointerDistance(previous, tap) < 48) {
        lastTapRef.current = null
        if (zoom > 1) { resetZoom(); return }
        const { stage } = gesture
        setZoom(2)
        setPan(reviewPan(stage, imageRef.current, 2, stage.left + stage.width / 2 - tap.x, stage.top + stage.height / 2 - tap.y))
      } else {
        lastTapRef.current = tap
        if (!isTablet) {
          singleTapTimerRef.current = window.setTimeout(() => {
            lastTapRef.current = null
            setChromeHidden(v => !v)
          }, current?.kind === 'image' ? DOUBLE_TAP_MS : 0)
        }
      }
    }
  }

  const onPointerCancel = event => {
    pointersRef.current.delete(event.pointerId)
    if (pointersRef.current.size === 0) {
      gestureRef.current = null
      setPullY(0)
    }
  }

  const kindLabel = item?.type === 'video' ? '视频' : item?.type === 'audio' ? '音频' : '图片'
  const canReference = Boolean(onUseAsReference && current)
  const canDecompose = current?.kind === 'image'
  const canCopy = Boolean(current?.mediaId)
  const modelName = item?.params?.model || item?.params?.model_name || ''
  const metaChips = streamMetaChips(item)
  const timeText = item?.createdAt ? formatTime(item.createdAt) : ''
  const hasMetadata = Boolean(metaChips.length || timeText)
  const metadataVisible = hasMetadata && (isTablet || showMetadata)
  const subtitleDownloadHref = subtitleMeta?.url
    ? `${subtitleMeta.url}${subtitleMeta.url.includes('?') ? '&' : '?'}download=1`
    : ''
  const pullProgress = Math.min(1, pullY / 360)

  return createPortal(
    <div
      ref={ref}
      className={`mts-detail ${isTablet ? 'is-tablet' : ''} ${!isTablet && chromeHidden ? 'is-chrome-hidden' : ''} ${zoom > 1 ? 'is-zoomed' : ''}`}
      data-layout={layout}
      data-chrome-hidden={!isTablet && chromeHidden ? 'true' : 'false'}
      style={pullY ? { transform: `translateY(${Math.round(pullY * 0.6)}px)`, opacity: Math.max(0.35, 1 - pullProgress * 0.65) } : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={`${kindLabel}结果详情`}
      data-testid="mobile-stream-detail"
      tabIndex={-1}
    >
      <header className="mts-detail-top">
        <button type="button" className="mts-icon-btn" aria-label="关闭结果详情" data-testid="mobile-stream-detail-close" onClick={onClose} data-autofocus>
          <X size={20} aria-hidden="true" />
        </button>
        <span className="mts-detail-count" data-testid="mobile-stream-detail-count">
          {total ? `${index + 1} / ${total}` : '0 / 0'} · #{item?.taskId}
        </span>
        {hasMetadata && !isTablet && (
          <button
            type="button"
            className="mts-icon-btn mts-detail-metadata-btn"
            aria-label="生成信息"
            title="生成信息"
            data-testid="mobile-stream-detail-show-meta"
            aria-expanded={showMetadata}
            onClick={() => { setMenuOpen(false); setShowMetadata(open => !open) }}
          >
            <Info size={19} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="mts-icon-btn"
          aria-label="更多：下载原图、跨类型参考、复制到文件夹、移到回收站"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          data-testid="mobile-stream-detail-more"
          onClick={() => setMenuOpen(open => !open)}
        >
          <MoreHorizontal size={20} aria-hidden="true" />
        </button>
        {menuOpen && (
          <div className="mts-detail-menu" role="menu" aria-label="更多操作" data-testid="mobile-stream-detail-menu">
            {current?.kind === 'image' && (
              <button type="button" role="menuitem" onClick={() => save(true)}>
                <Download size={16} aria-hidden="true" />下载原图
              </button>
            )}
            {subtitleDownloadHref && (
              <a
                role="menuitem"
                href={subtitleDownloadHref}
                download
                data-testid="mobile-stream-detail-subtitle-menu"
                onClick={() => setMenuOpen(false)}
              >
                <Subtitles size={16} aria-hidden="true" />下载字幕 ({subtitleMeta.format})
              </a>
            )}
            {canReference && current?.kind === 'image' && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="mobile-stream-detail-ref-video-first"
                  onClick={() => useAsReference({ targetMode: 'video', videoRole: 'firstFrame' })}
                >
                  <Film size={16} aria-hidden="true" />转到视频首帧
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="mobile-stream-detail-ref-video"
                  onClick={() => useAsReference({ targetMode: 'video', videoRole: 'ref' })}
                >
                  <Film size={16} aria-hidden="true" />转到视频参考
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="mobile-stream-detail-ref-audio"
                  onClick={() => useAsReference({ targetMode: 'audio' })}
                >
                  <AudioLines size={16} aria-hidden="true" />转到音频参考
                </button>
              </>
            )}
            {canReference && current?.kind === 'video' && (
              <button
                type="button"
                role="menuitem"
                data-testid="mobile-stream-detail-ref-audio"
                onClick={() => useAsReference({ targetMode: 'audio' })}
              >
                <AudioLines size={16} aria-hidden="true" />转到音频参考
              </button>
            )}
            {canCopy && (
              <button
                type="button"
                role="menuitem"
                data-testid="mobile-stream-detail-copy"
                title="把这个结果复制到素材库中的其他文件夹；原结果留在生成历史并随任务删除"
                onClick={openCopy}
              >
                <FolderInput size={16} aria-hidden="true" />复制到文件夹
              </button>
            )}
            <button type="button" role="menuitem" className="is-danger" data-testid="mobile-stream-detail-trash" onClick={moveToTrash}>
              <Trash2 size={16} aria-hidden="true" />移到回收站
            </button>
          </div>
        )}
      </header>

      <div
        className="mts-detail-stage"
        data-testid="mobile-stream-detail-stage"
        data-zoom={zoom > 1 ? String(zoom) : '1'}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        {!current && <p className="mts-detail-empty">结果已删除或暂不可用</p>}
        {current?.kind === 'image' && (
          <img
            ref={imageRef}
            key={current.url}
            src={current.url}
            alt={`${kindLabel}结果 ${index + 1}`}
            draggable={false}
            className="mts-detail-img"
            style={zoom > 1 ? { transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` } : undefined}
          />
        )}
        {current?.kind === 'video' && (
          <video key={current.url} src={current.url} poster={current.thumbnail || undefined} controls playsInline preload="metadata" />
        )}
        {current?.kind === 'audio' && (
          item?.isPcmAudio
            ? <p className="mts-detail-empty">PCM 音频无法在浏览器内播放，请点「保存」下载</p>
            : <audio key={current.url} src={current.url} controls preload="metadata" />
        )}
        {zoom > 1 && (
          <button type="button" className="mts-detail-zoom-pill" onClick={resetZoom} aria-label="重置缩放">
            {zoom.toFixed(1)}× · 还原
          </button>
        )}
        {total > 1 && zoom <= 1 && (
          <>
            <button type="button" className="mts-detail-nav is-prev" aria-label="上一个结果" disabled={index === 0} onClick={() => go(-1)}>
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button type="button" className="mts-detail-nav is-next" aria-label="下一个结果" disabled={index >= total - 1} onClick={() => go(1)}>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      <aside className="mts-detail-info" data-testid="mobile-stream-detail-info" aria-label="结果信息">
        {isTablet && (
          <div className="mts-detail-info-head">
            <strong>结果详情</strong>
            <span className="mts-detail-info-meta">
              {[modelName, timeText].filter(Boolean).join(' · ') || `任务 #${item?.taskId}`}
            </span>
          </div>
        )}
        {(metadataVisible || subtitleDownloadHref) && (
          <div className="mts-detail-meta-bar">
            {metadataVisible && (
              <div className="mts-detail-meta-chips" data-testid="mobile-stream-detail-meta">
                {metaChips.map((chip, idx) => <span key={`${chip}-${idx}`} className="mts-detail-meta-chip">{chip}</span>)}
                {!isTablet && timeText && <span className="mts-detail-meta-time">{timeText}</span>}
              </div>
            )}
            {subtitleDownloadHref && (
              <a
                href={subtitleDownloadHref}
                download
                className="mts-detail-subtitle-btn"
                data-testid="mobile-stream-detail-subtitle"
                aria-label={`下载字幕 (${subtitleMeta.format})`}
              >
                <Subtitles size={13} aria-hidden="true" />
                <span>字幕 {subtitleMeta.format}</span>
              </a>
            )}
          </div>
        )}
        {item?.prompt && (
          <div className={`mts-detail-prompt-row ${promptExpanded ? 'is-expanded' : ''}`}>
            <button
              type="button"
              className="mts-detail-prompt-toggle"
              aria-expanded={promptExpanded}
              onClick={() => setPromptExpanded(v => !v)}
              title={promptExpanded ? '点击收起提示词' : '点击展开完整提示词'}
            >
              <span className={`mts-detail-prompt ${promptExpanded ? 'is-expanded' : ''}`}>{item.prompt}</span>
              <ChevronDown className="mts-detail-expand" size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`mts-detail-copy-prompt ${promptCopied ? 'is-copied' : ''}`}
              data-testid="mobile-stream-detail-copy-prompt"
              aria-label="复制提示词"
              onClick={copyPrompt}
            >
              {promptCopied ? <><Check size={14} aria-hidden="true" /><span>已复制</span></> : <><Copy size={14} aria-hidden="true" /><span>复制</span></>}
            </button>
          </div>
        )}
        <p className="sr-only" role="status" aria-live="polite">{status}</p>

        <nav className="mts-detail-actions" aria-label="结果操作">
          <button type="button" className="mts-act is-primary" data-testid="mobile-stream-detail-reuse" disabled={!onReuse || !item?.source} onClick={reuse}>
            <span className="mts-act-icon"><RotateCcw size={18} aria-hidden="true" /></span>复用参数
          </button>
          <button
            type="button"
            className="mts-act"
            data-testid="mobile-stream-detail-reference"
            disabled={!canReference}
            title={canReference ? '加入当前创作的参考素材' : '暂时无法用作参考'}
            onClick={() => useAsReference()}
          >
            <span className="mts-act-icon"><Plus size={18} aria-hidden="true" /></span>作为参考
          </button>
          <button
            type="button"
            className="mts-act"
            data-testid="mobile-stream-detail-layer"
            hidden={!isTablet && !canDecompose}
            disabled={!canDecompose}
            title={canDecompose ? '在图层工作台打开（不会自动分解）' : '只有图片结果可以分解图层'}
            onClick={decompose}
          >
            <span className="mts-act-icon"><Layers3 size={18} aria-hidden="true" /></span>分解图层
          </button>
          <button
            type="button"
            className={`mts-act ${favorite ? 'is-on' : ''}`}
            data-testid="mobile-stream-detail-favorite"
            aria-pressed={favorite}
            disabled={busy}
            onClick={toggleFavorite}
          >
            <span className="mts-act-icon"><Heart size={18} aria-hidden="true" fill={favorite ? 'currentColor' : 'none'} /></span>{favorite ? '已收藏' : '收藏'}
          </button>
          <button type="button" className="mts-act" data-testid="mobile-stream-detail-save" disabled={!current} onClick={() => save(false)}>
            <span className="mts-act-icon"><Download size={18} aria-hidden="true" /></span>保存
          </button>
        </nav>
      </aside>
      {copyMedia && (
        <MoveToFolderDialog
          media={copyMedia}
          overlay
          showOutcome
          onClose={() => setCopyMedia(null)}
          onDone={summary => notify?.(summary.text)}
        />
      )}
    </div>,
    document.body,
  )
}
