// MOB-M2-STREAM-20261203: full-screen result review (spec §4.1 「结果详情」, prototype A detail).
// Neutral #060608 stage, swipe left/right between the outputs of the same task, five bottom actions
// (复用参数 primary / 作为参考 / 分解图层 / 收藏 / 保存); 下载原图 and 移到回收站 live in 「…」.
// MOB-M3-TABLET-20261203: 「…」 adds 复制到文件夹 (the library copy dialog; the original stays in 生成历史);
// on phones a downward drag of the stage closes the review; `layout="tablet"` keeps the stage on the
// left and moves the prompt and actions into a 300px info column on the right.
import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import axios from 'axios'
import { ChevronLeft, ChevronRight, Download, FolderInput, Heart, Layers3, MoreHorizontal, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import useModalFocus, { isTopModal } from '../../ui/useModalFocus'
import askConfirm from '../../ui/askConfirm'
import { taskDownloadUrl, uniqueDownloadName } from '../../gallery/taskModel.js'
import { announceMediaStatusChange } from '../../gallery/taskDeletePreview.js'
import { buildLayerSourceRequest, requestLayerSource } from '../../../lib/canvasBridge.js'
import MoveToFolderDialog from '../../library/MoveToFolderDialog.jsx'
import { formatTime } from '../../gallery/taskModel.js'
import { outputLibraryMedia, pullDismiss, stepIndex, streamOutputs, swipeDirection } from './streamModel.js'

function triggerDownload(href, filename) {
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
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
  const swipe = useRef(null)
  const outputs = streamOutputs(item)
  const [index, setIndex] = useState(() => Math.min(Math.max(0, initialIndex), Math.max(0, outputs.length - 1)))
  const [menuOpen, setMenuOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [favorite, setFavorite] = useState(Boolean(item?.favorite))
  const [status, setStatus] = useState('')
  const [copyMedia, setCopyMedia] = useState(null)
  const [pullY, setPullY] = useState(0)
  useModalFocus(ref, true)

  const current = outputs[index] || null
  const total = outputs.length
  const go = delta => setIndex(previous => stepIndex(previous, delta, total))

  useEffect(() => {
    const onKey = event => {
      if (!isTopModal(ref) || copyMedia) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (menuOpen) setMenuOpen(false)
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

  const useAsReference = () => {
    if (!onUseAsReference || !current) return
    const accepted = onUseAsReference({
      kind: current.kind,
      url: current.url,
      mediaId: current.mediaId,
      name: current.name,
      taskId: item.taskId,
      outputIndex: current.index,
    })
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

  const moveToTrash = async () => {
    setMenuOpen(false)
    const ok = await askConfirm({
      title: '移到回收站',
      message: '将此任务移到回收站？它在素材库“生成历史”中的结果会暂时隐藏（画布上显示“结果在回收站”），可在「任务」的回收站恢复或彻底删除。',
      confirmLabel: '移到回收站',
    })
    if (!ok) return
    try {
      await axios.delete(`/api/tasks/${item.taskId}`)
      announceMediaStatusChange()
      onTrashed?.(item.taskId)
      notify?.(`已将任务 #${item.taskId} 移到回收站`)
      onClose?.()
    } catch (requestError) {
      say(requestError.response?.data?.error || '移到回收站失败')
    }
  }

  const openCopy = () => {
    setMenuOpen(false)
    const media = outputLibraryMedia(item, current)
    if (media) setCopyMedia([media])
  }

  const onPointerDown = event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.target?.closest?.('button, video, audio')) return
    swipe.current = { x: event.clientX, y: event.clientY }
  }
  const onPointerMove = event => {
    const start = swipe.current
    if (!start || isTablet) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    setPullY(dy > 0 && dy > Math.abs(dx) ? dy : 0)
  }
  const onPointerUp = event => {
    const start = swipe.current
    swipe.current = null
    setPullY(0)
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!isTablet && pullDismiss(dx, dy)) { onClose?.(); return }
    const direction = swipeDirection(dx, dy)
    if (direction) go(direction)
  }

  const kindLabel = item?.type === 'video' ? '视频' : item?.type === 'audio' ? '音频' : '图片'
  const canReference = Boolean(onUseAsReference && current)
  const canDecompose = current?.kind === 'image'
  const canCopy = Boolean(current?.mediaId)
  const modelName = item?.params?.model || item?.params?.model_name || ''

  return createPortal(
    <div
      ref={ref}
      className={`mts-detail ${isTablet ? 'is-tablet' : ''}`}
      data-layout={layout}
      style={pullY ? { transform: `translateY(${Math.round(pullY * 0.6)}px)`, opacity: Math.max(0.4, 1 - pullY / 400) } : undefined}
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
        <button
          type="button"
          className="mts-icon-btn"
          aria-label="更多：下载原图、复制到文件夹、移到回收站"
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
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { swipe.current = null; setPullY(0) }}
      >
        {!current && <p className="mts-detail-empty">结果已删除或暂不可用</p>}
        {current?.kind === 'image' && (
          <img key={current.url} src={current.url} alt={`${kindLabel}结果 ${index + 1}`} draggable={false} />
        )}
        {current?.kind === 'video' && (
          <video key={current.url} src={current.url} poster={current.thumbnail || undefined} controls playsInline preload="metadata" />
        )}
        {current?.kind === 'audio' && (
          item?.isPcmAudio
            ? <p className="mts-detail-empty">PCM 音频无法在浏览器内播放，请点「保存」下载</p>
            : <audio key={current.url} src={current.url} controls preload="metadata" />
        )}
        {total > 1 && (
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
            {[modelName, item?.createdAt ? formatTime(item.createdAt) : ''].filter(Boolean).join(' · ') || `任务 #${item?.taskId}`}
          </span>
        </div>
      )}
      {item?.prompt && <p className="mts-detail-prompt" title={item.prompt}>{item.prompt}</p>}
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
          title={onUseAsReference ? '加入当前输入坞的参考条' : '作为参考暂未接线'}
          onClick={useAsReference}
        >
          <span className="mts-act-icon"><Plus size={18} aria-hidden="true" /></span>作为参考
        </button>
        <button
          type="button"
          className="mts-act"
          data-testid="mobile-stream-detail-layer"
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
