import { useEffect, useRef, useState } from 'react'
import ReactDOM from 'react-dom'
import { AnimatePresence, motion, useDragControls } from 'framer-motion'
import { ArrowLeft, AudioLines, ArchiveRestore, Ban, Braces, Check, ChevronDown, ChevronLeft, ChevronRight, Columns3, Copy, Download, FolderHeart, FolderInput, FolderSearch, Heart, Image as ImageIcon, MapPin, RefreshCw, RotateCcw, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react'
import IconButton from '../ui/IconButton'
import useModalFocus, { isTopModal } from '../ui/useModalFocus'
import useViewportMode from '../../lib/useViewportMode'
import { requestCanvasLocateNode } from '../../lib/canvasBridge.js'
import { videoResolutionLabel } from '../../lib/videoGenerationRules.js'
import { ACTIVE_STATUSES, STATUS, taskStatusInfo, providerLabel, downloadExtension, uniqueDownloadName, taskDownloadUrl, taskTypeLabel, subtitleFormatLabel } from './taskModel.js'
import { AudioArtwork, TaskPreview, TaskTypeIcon } from './TaskPreview.jsx'
import './taskMobile.css'

export function DetailMedia({ item, outputIndex, setOutputIndex, openedAt = null }) {
  if (ACTIVE_STATUSES.has(item.status) || item.status === 'failed' || (!item.images?.length && !item.video && !item.audio && !item.poster)) {
    return <div className="relative size-full min-h-0"><TaskPreview item={item} compact={false} /></div>
  }
  if (item.type === 'video') {
    return item.video
      ? <video src={item.video} poster={item.poster || undefined} controls autoPlay={false} className="max-h-full max-w-full object-contain" />
      : <img src={item.poster} className="max-h-full max-w-full object-contain" alt="视频尾帧" />
  }
  if (item.type === 'audio') {
    if (item.isPcmAudio) {
      const pcmHref = item.audio ? taskDownloadUrl(item, item.audio) : ''
      const pcmName = item.audio ? uniqueDownloadName(item, 0, item.audio, openedAt || new Date()) : ''
      return (
        <div className="audio-detail-player is-pcm flex-col items-center justify-center gap-4 text-center" data-testid="task-audio-pcm-card">
          <AudioArtwork compact={false} />
          <div className="relative z-10 flex max-w-sm flex-col items-center gap-3 rounded-[14px] border border-white/15 bg-[#101014]/92 px-5 py-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wider text-[#f5f5f7]">
              <AudioLines size={12} aria-hidden="true" /> PCM 原始音频
            </span>
            <p className="text-xs leading-5 text-[#d4d4dc]">
              PCM 原始音频不支持浏览器直接播放，请下载到本地使用
            </p>
            {pcmHref && (
              <a
                href={pcmHref}
                download={pcmName}
                data-testid="task-download-pcm"
                aria-label="下载 PCM"
                className="btn btn-primary btn-sm"
              >
                <Download size={14} aria-hidden="true" /> 下载 PCM
              </a>
            )}
          </div>
        </div>
      )
    }
    return (
      <div className="audio-detail-player">
        <AudioArtwork compact={false} />
        <audio src={item.audio} controls preload="metadata" className="relative z-10 w-full" />
      </div>
    )
  }
  if (item.type === 'layer') {
    const layerEntries = item.images.map((url, index) => {
      if (index === 0) return { url, label: '基础图' }
      const meta = item.layers?.[index - 1]
      return { url, label: meta?.name || `图层 ${index}` }
    })
    return (
      <div className="flex size-full min-h-0 flex-col">
        <div className="flex min-h-0 flex-1 items-center justify-center p-5">
          <img src={layerEntries[outputIndex]?.url || layerEntries[0]?.url} className="max-h-full max-w-full object-contain" alt={layerEntries[outputIndex]?.label || '图层分解输出'} />
        </div>
        {layerEntries.length > 1 && (
          <div className="flex h-24 shrink-0 justify-center gap-2 overflow-x-auto border-t border-white/8 px-3 py-2" data-testid="task-detail-layers-strip">
            {layerEntries.map((entry, index) => (
              <button key={`${entry.url}-${index}`} type="button" onClick={() => setOutputIndex(index)} className={`flex shrink-0 flex-col items-center gap-1 rounded border p-1 ${index === outputIndex ? 'border-nexus-green bg-nexus-green/10' : 'border-white/10 hover:border-white/25'}`}>
                <img src={entry.url} className="h-12 w-12 rounded object-cover" alt={entry.label} />
                <span className="max-w-16 truncate text-[10px] text-nexus-text">{entry.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="flex size-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 items-center justify-center p-5">
        <img src={item.images[outputIndex] || item.images[0]} className="max-h-full max-w-full object-contain" alt="任务输出" />
      </div>
      {item.deletedCount > 0 && (
        <p className="shrink-0 px-4 pb-2 text-center text-xs text-nexus-muted" data-testid="task-partial-deleted">另有 {item.deletedCount} 个结果已从素材库删除</p>
      )}
      {item.images.length > 1 && (
        <div className="flex h-20 shrink-0 justify-center gap-2 overflow-x-auto border-t border-white/8 p-2">
          {item.images.map((url, index) => (
            <button key={url} type="button" onClick={() => setOutputIndex(index)} className={`aspect-square shrink-0 overflow-hidden rounded border ${index === outputIndex ? 'border-nexus-green' : 'border-white/10'}`}>
              <img src={url} className="size-full object-cover" alt={`输出 ${index + 1}`} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export const COMPARE_ROWS = [
  ['模型', item => item.params?.model],
  ['端点', item => providerLabel(item.provider)],
  ['画幅', item => item.params?.aspect_ratio || item.params?.ratio],
  ['尺寸', item => item.params?.size || (
    item.params?.custom_width && item.params?.custom_height
      ? `${item.params.custom_width}×${item.params.custom_height}`
      : null
  )],
  ['分辨率', item => item.params?.resolution ? videoResolutionLabel(item.params.resolution) : null],
  ['时长', item => item.params?.duration === -1 ? 'Auto' : (
    item.params?.duration ? `${item.params.duration}s` : null
  )],
  ['格式', item => item.params?.output_format?.toUpperCase()],
  ['状态', item => taskStatusInfo(item)?.label || item.status],
]

export function CompareMedia({ item, zoom }) {
  const style = { transform: `scale(${zoom})` }
  if (item.type === 'video' && item.video) {
    return <video src={item.video} poster={item.poster || undefined} controls preload="metadata" style={style} />
  }
  if (item.type === 'audio' && item.audio) {
    if (item.isPcmAudio) {
      const pcmHref = taskDownloadUrl(item, item.audio)
      const pcmName = uniqueDownloadName(item, 0, item.audio, new Date())
      return (
        <div className="relative flex size-full flex-col items-center justify-center p-4 text-center" data-testid="compare-audio-pcm-card">
          <AudioArtwork compact />
          <div className="relative z-10 flex max-w-[240px] flex-col items-center gap-2 rounded-[12px] border border-white/15 bg-[#101014]/92 px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
            <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#f5f5f7]">
              <AudioLines size={11} aria-hidden="true" /> PCM
            </span>
            <p className="text-[11px] leading-4 text-[#d4d4dc]">PCM 原始音频不支持浏览器直接播放，请下载到本地使用</p>
            <a href={pcmHref} download={pcmName} data-testid="compare-download-pcm" aria-label="下载 PCM" className="btn btn-primary btn-sm">
              <Download size={13} aria-hidden="true" /> 下载 PCM
            </a>
          </div>
        </div>
      )
    }
    return <div className="audio-compare-player relative size-full"><AudioArtwork compact /><audio src={item.audio} controls preload="metadata" className="absolute inset-x-3 bottom-3 z-10 w-[calc(100%-24px)]" /></div>
  }
  const image = item.images?.[0] || item.poster || item.thumbnail
  if (image) return <img src={image} loading="eager" decoding="async" style={style} alt={`任务 ${item.taskId} 输出`} />
  return <div className="relative size-full"><TaskPreview item={item} compact={false} /></div>
}

export function TaskCompareModal({ items, onClose, onReuse }) {
  const { isMobile } = useViewportMode()
  const [zoom, setZoom] = useState(1)
  const [mobileLayout, setMobileLayout] = useState('tabs')
  const [activeIndex, setActiveIndex] = useState(0)
  const dialogRef = useRef(null)
  useModalFocus(dialogRef)
  useEffect(() => {
    if (activeIndex >= items.length) setActiveIndex(0)
  }, [activeIndex, items.length])
  useEffect(() => {
    const onKeyDown = event => {
      if (event.key === 'Escape' && isTopModal(dialogRef)) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const changedRows = new Set(COMPARE_ROWS.filter(([label, getValue]) => {
    const values = new Set(items.map(item => String(getValue(item) || '—')))
    return values.size > 1
  }).map(([label]) => label))

  const visibleItems = isMobile && mobileLayout === 'tabs'
    ? [items[Math.min(activeIndex, Math.max(0, items.length - 1))]].filter(Boolean)
    : items

  return ReactDOM.createPortal(
    <motion.div
      className="task-compare-backdrop fixed inset-0 z-[230] flex items-center justify-center p-5"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <motion.section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="任务对比"
        className="task-compare-modal liquid-glass-strong flex min-h-0 flex-col overflow-hidden"
        initial={{ opacity: 0, scale: 0.98, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.985, y: 8 }}
      >
        <header className="task-compare-toolbar flex h-13 shrink-0 items-center gap-3 border-b border-white/10 px-4">
          <Columns3 size={16} className="text-nexus-cyan" />
          <div>
            <div className="text-sm font-semibold text-nexus-text-light">任务对比</div>
            <div className="font-mono text-xs text-nexus-muted">{items.length} 项</div>
          </div>
          {isMobile && (
            <div className="task-compare-mobile-mode" role="group" aria-label="对比布局" data-testid="mobile-compare-mode">
              <button type="button" aria-pressed={mobileLayout === 'tabs'} onClick={() => setMobileLayout('tabs')}>标签</button>
              <button type="button" aria-pressed={mobileLayout === 'stack'} onClick={() => setMobileLayout('stack')}>纵向</button>
            </div>
          )}
          <div className="ml-auto flex items-center gap-2">
            {!isMobile && <ZoomOut size={14} className="text-nexus-muted" />}
            <input
              type="range"
              min="1"
              max="2.5"
              step="0.1"
              value={zoom}
              onChange={event => setZoom(Number(event.target.value))}
              aria-label="同步缩放"
              className="task-compare-zoom"
            />
            {!isMobile && <ZoomIn size={14} className="text-nexus-muted" />}
            <span className="w-10 text-right font-mono text-xs text-nexus-text">{Math.round(zoom * 100)}%</span>
            <IconButton label="关闭任务对比" onClick={onClose}><X size={18} /></IconButton>
          </div>
        </header>
        {isMobile && mobileLayout === 'tabs' && (
          <div className="task-compare-mobile-tabs" role="tablist" aria-label="切换对比任务" data-testid="mobile-compare-tabs">
            {items.map((item, idx) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={idx === activeIndex}
                className={`task-compare-mobile-tab${idx === activeIndex ? ' is-active' : ''}`}
                onClick={() => setActiveIndex(idx)}
              >
                <span>#{item.taskId}</span>
                <span className="text-nexus-muted">{taskStatusInfo(item)?.label || item.status}</span>
              </button>
            ))}
          </div>
        )}
        <div className="custom-scrollbar min-h-0 flex-1 overflow-auto p-3">
          <div className="task-compare-grid" style={{ '--compare-columns': visibleItems.length }}>
            {visibleItems.map(item => (
              <article key={item.key} className="task-compare-column">
                <div className="task-compare-media">
                  <CompareMedia item={item} zoom={zoom} />
                </div>
                <div className="task-compare-heading">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-nexus-text-light">TASK #{item.taskId}</span>
                    <span className={`status-pill ml-auto ${taskStatusInfo(item)?.tone || STATUS.pending.tone}`}>
                      {taskStatusInfo(item)?.label || item.status}
                    </span>
                  </div>
                  <p className="line-clamp-3 mt-2 min-h-15 break-words text-xs leading-5 text-nexus-text">{item.prompt || '未填写提示词'}</p>
                </div>
                <dl className="task-compare-params">
                  {COMPARE_ROWS.map(([label, getValue]) => (
                    <div key={label} className={`task-compare-param ${changedRows.has(label) ? 'task-compare-param-different' : ''}`}>
                      <dt>{label}</dt>
                      <dd title={String(getValue(item) || '—')}>{String(getValue(item) || '—')}</dd>
                    </div>
                  ))}
                </dl>
                <footer className="mt-auto border-t border-white/8 p-2">
                  <button type="button" onClick={() => onReuse(item.source)} className="btn btn-secondary btn-sm btn-block">
                    <RotateCcw size={13} /> 复用参数
                  </button>
                </footer>
              </article>
            ))}
          </div>
        </div>
      </motion.section>
    </motion.div>,
    document.body,
  )
}

export function FavoriteGroupAssignments({ item, groups, onChange }) {
  const selected = new Set((item.favoriteGroups || []).map(group => Number(group.id)))
  if (!groups.length) {
    return <p className="text-xs leading-5 text-nexus-muted">尚未创建收藏分组</p>
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      {groups.map(group => {
        const checked = selected.has(Number(group.id))
        return (
          <button
            key={group.id}
            type="button"
            role="checkbox"
            aria-checked={checked}
            onClick={() => onChange(item, group.id)}
            className={`favorite-group-assignment ${checked ? 'favorite-group-assignment-active' : ''}`}
            data-color={group.color}
          >
            <span className="favorite-group-dot" />
            <span className="truncate">{group.name}</span>
            {checked && <Check size={12} className="ml-auto shrink-0" />}
          </button>
        )
      })}
    </div>
  )
}

export function TaskDetailModal({
  item,
  position,
  total,
  onPrevious,
  onNext,
  onClose,
  onFavorite,
  onDelete,
  onReuse,
  onCancel,
  onRetry,
  onRestore,
  onSetGroup,
  onReveal,
  onMove,
  favoriteGroups,
  trash,
}) {
  const { isMobile } = useViewportMode()
  const [outputIndex, setOutputIndex] = useState(0)
  const [referenceIndex, setReferenceIndex] = useState(null)
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false)
  const [canvasNotice, setCanvasNotice] = useState('')
  const [openedAt] = useState(() => new Date())
  const backdropRef = useRef(null)
  const downloadMenuRef = useRef(null)
  const dragControls = useDragControls()
  const dialogRef = useRef(null)
  const referenceRef = useRef(null)
  useModalFocus(dialogRef)
  useModalFocus(referenceRef, referenceIndex !== null)
  useEffect(() => {
    setOutputIndex(0)
    setReferenceIndex(null)
    setDownloadMenuOpen(false)
    setCanvasNotice('')
  }, [item.key])
  useEffect(() => {
    if (!downloadMenuOpen) return undefined
    const closeMenu = event => {
      if (event.type === 'keydown' && event.key !== 'Escape') return
      if (event.type === 'pointerdown' && downloadMenuRef.current?.contains(event.target)) return
      setDownloadMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeMenu)
    document.addEventListener('keydown', closeMenu)
    return () => {
      document.removeEventListener('pointerdown', closeMenu)
      document.removeEventListener('keydown', closeMenu)
    }
  }, [downloadMenuOpen])
  useEffect(() => {
    const onKeyDown = event => {
      if (referenceIndex !== null) {
        if (event.key === 'Escape') setReferenceIndex(null)
        if (event.key === 'ArrowLeft') {
          setReferenceIndex(index => (index - 1 + item.refs.length) % item.refs.length)
        }
        if (event.key === 'ArrowRight') {
          setReferenceIndex(index => (index + 1) % item.refs.length)
        }
        return
      }
      if (event.key === 'Escape' && isTopModal(dialogRef)) onClose()
      if (event.key === 'ArrowLeft') onPrevious()
      if (event.key === 'ArrowRight') onNext()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [item.refs.length, onClose, onNext, onPrevious, referenceIndex])

  const params = item.params || {}
  const download = item.type === 'video' ? item.video : item.type === 'audio' ? item.audio : item.images?.[outputIndex]
  const downloadName = download ? uniqueDownloadName(item, outputIndex, download, openedAt) : ''
  const downloadUrl = download ? taskDownloadUrl(item, download) : ''
  const originalDownloadName = download ? uniqueDownloadName(item, outputIndex, download, openedAt, true) : ''
  const originalDownloadUrl = download ? taskDownloadUrl(item, download, true) : ''
  const supportsPngInfo = download && item.type === 'image' && downloadExtension(item, download) === 'png'
  const aspectRatio = params.aspect_ratio === 'auto'
    ? '自动'
    : params.aspect_ratio === 'custom' ? '自定义' : (params.aspect_ratio || params.ratio)
  const rows = [
    ['模型', params.model],
    ['服务商', item.provider ? providerLabel(item.provider) : null],
    ['画幅', aspectRatio],
    ['尺寸', params.size],
    ['分辨率', params.resolution ? videoResolutionLabel(params.resolution) : null],
    ['时长', params.duration === -1 ? '自动' : params.duration ? `${params.duration}s` : null],
    ['格式', params.output_format?.toUpperCase()],
    ['采样率', params.sample_rate ? `${Number(params.sample_rate) / 1000} kHz` : null],
    ['字幕', params.enable_subtitle === undefined ? null : params.enable_subtitle ? '开启' : '关闭'],
    ['字幕格式', (params.enable_subtitle === true || (params.enable_subtitle === undefined && Boolean(item.subtitleUrl))) && item.subtitleFormat ? subtitleFormatLabel(item) : null],
    ['声线', params.speaker],
  ].filter(([, value]) => value !== undefined && value !== null && value !== '')

  const subtitleLabel = item.subtitleUrl ? subtitleFormatLabel(item) : ''
  const subtitleDownloadHref = item.subtitleUrl && !item.resultDeleted
    ? `${item.subtitleUrl}${item.subtitleUrl.includes('?') ? '&' : '?'}download=1`
    : ''
  const subtitleAction = subtitleDownloadHref ? (
    <a
      href={subtitleDownloadHref}
      download
      data-testid="task-download-subtitle"
      aria-label={`下载字幕 (${subtitleLabel})`}
      title={`下载字幕 (${subtitleLabel})`}
      className="btn btn-secondary btn-sm"
    >
      <Download size={14} aria-hidden="true" />
      {isMobile ? `字幕 (${subtitleLabel})` : `下载字幕 (${subtitleLabel})`}
    </a>
  ) : null

  const downloadAction = supportsPngInfo ? (
    <div ref={downloadMenuRef} className="relative">
      <button
        type="button"
        aria-label="下载任务结果"
        aria-haspopup="menu"
        aria-expanded={downloadMenuOpen}
        title="选择下载格式"
        onClick={() => setDownloadMenuOpen(open => !open)}
        className={`btn btn-secondary btn-sm ${downloadMenuOpen ? 'is-active' : ''}`}
      >
        <Download size={14} />
        下载
        <ChevronDown size={11} />
      </button>
      <AnimatePresence>
        {downloadMenuOpen && (
          <motion.div
            role="menu"
            aria-label="图片下载选项"
            className={`task-layout-menu ${isMobile ? 'task-detail-mobile-download-menu p-2' : 'absolute bottom-[calc(100%+8px)] left-0 z-50 w-48 p-2'}`}
            initial={{ opacity: 0, y: isMobile ? -4 : 5, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: isMobile ? -4 : 4, scale: 0.98 }}
          >
            <a role="menuitem" href={downloadUrl} download={downloadName} onClick={() => setDownloadMenuOpen(false)} className="task-group-option">
              <Download size={14} /> 带生成参数
            </a>
            <a role="menuitem" href={originalDownloadUrl} download={originalDownloadName} onClick={() => setDownloadMenuOpen(false)} className="task-group-option">
              <ImageIcon size={14} /> 原始生成图
            </a>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  ) : download ? (
    <a href={downloadUrl} download={downloadName} aria-label="下载任务结果" title={downloadName} className="btn btn-secondary btn-sm"><Download size={14} /> 下载</a>
  ) : null

  return ReactDOM.createPortal(
    <motion.div
      ref={backdropRef}
      className="task-detail-backdrop fixed inset-0 z-[220] flex items-center justify-center p-5"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <motion.section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="任务详情"
        className="task-detail-modal liquid-glass-strong grid overflow-hidden"
        drag={!isMobile}
        dragConstraints={backdropRef}
        dragControls={dragControls}
        dragElastic={0}
        dragListener={false}
        dragMomentum={false}
        initial={{ opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 8 }}
      >
        <header
          className="task-detail-toolbar col-span-2 flex h-12 items-center border-b border-white/10 px-3"
          data-testid="task-detail-drag-handle"
          onPointerDown={event => {
            if (isMobile || event.button !== 0 || event.target.closest('button, a')) return
            dragControls.start(event)
          }}
        >
          {isMobile ? (
            <>
              <IconButton label="关闭任务详情" onClick={onClose} className="task-detail-mobile-back">
                <ArrowLeft size={19} />
              </IconButton>
              <IconButton label="上一个任务" onClick={onPrevious}><ChevronLeft size={17} /></IconButton>
              <span className="min-w-10 text-center font-mono text-xs text-nexus-text">{position + 1}/{total}</span>
              <IconButton label="下一个任务" onClick={onNext}><ChevronRight size={17} /></IconButton>
              <div className="task-detail-mobile-actions">
                {downloadAction}
                {subtitleAction}
                {item.kind === 'history' && !trash && (
                  <button type="button" aria-label="复用任务参数" title="复用任务参数" onClick={() => onReuse(item.source)} className="btn btn-primary btn-sm">
                    <RotateCcw size={14} /> 复用
                  </button>
                )}
                {item.kind === 'history' && trash && (
                  <button type="button" aria-label="恢复任务" title="恢复任务" onClick={() => onRestore(item)} className="btn btn-primary btn-sm">
                    <ArchiveRestore size={14} /> 恢复
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <IconButton label="上一个任务" onClick={onPrevious}><ChevronLeft size={17} /></IconButton>
              <span className="min-w-16 text-center font-mono text-xs text-nexus-text">{position + 1} / {total}</span>
              <IconButton label="下一个任务" onClick={onNext}><ChevronRight size={17} /></IconButton>
              <span className="ml-3 truncate font-mono text-xs text-nexus-muted">任务 #{item.taskId}</span>
              {item.type && (
                <span className="task-type-badge ml-2" data-testid="task-detail-type-badge">
                  <TaskTypeIcon type={item.type} size={11} />
                  {taskTypeLabel(item.type)}
                </span>
              )}
              <span className="ml-auto">
                <IconButton label="关闭任务详情" onClick={onClose}><X size={18} /></IconButton>
              </span>
            </>
          )}
        </header>

        <div className="task-detail-stage relative flex min-h-0 items-center justify-center overflow-hidden bg-[#030506]" data-task-type={item.type || 'image'}>
          <DetailMedia item={item} outputIndex={outputIndex} setOutputIndex={setOutputIndex} openedAt={openedAt} />
        </div>

        <aside className="task-detail-inspector flex min-h-0 flex-col border-l border-white/10 bg-black/20">
          <div className="custom-scrollbar flex-1 overflow-y-auto">
            <section className="border-b border-white/8 p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-nexus-text-light">
                <Braces size={14} className="text-nexus-green" /> 提示词
                <button type="button" aria-label="复制提示词" title="复制提示词" onClick={() => navigator.clipboard?.writeText(item.prompt || '')} className="btn btn-icon btn-sm ml-auto"><Copy size={13} /></button>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm leading-6 text-nexus-text">{item.prompt || '未填写提示词'}</p>
            </section>
            {item.resultUnknown && (
              <section className="border-b border-white/8 p-4" data-testid="task-result-unknown" role="status">
                <div className="mb-2 text-xs font-semibold text-nexus-amber">结果未知，可能已计费</div>
                <p className="text-xs leading-5 text-nexus-text">{item.resultUnknownReason ? `${item.resultUnknownReason}。` : ''}请求已发出但没有收到确认结果。请先到供应商控制台核查{item.type === 'image' ? '；重试需要再次确认，可能重复计费' : '；此类任务不提供重试，请复用参数后自行决定是否重新提交'}。</p>
                {item.error && <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-nexus-text-light">{item.error}</p>}
              </section>
            )}
            {item.canvasSource && (
              <section className="border-b border-white/8 p-4" data-testid="task-canvas-source">
                <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold text-nexus-text-light">
                  <span>来源画布</span>
                  {(item.canvasSource.workflow_deleted || item.canvasSource.project_deleted) ? (
                    <span className="font-normal text-nexus-amber">原画布已删除</span>
                  ) : item.canvasSource.node_deleted ? (
                    <span className="font-normal text-nexus-amber">原节点已删除</span>
                  ) : null}
                </div>
                <dl className="mb-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-nexus-muted">项目 / 画布</dt>
                    <dd className="truncate text-right text-nexus-text-light" title={`${item.canvasSource.project_name || '已删除项目'} / ${item.canvasSource.workflow_name || '已删除画布'}`}>
                      {item.canvasSource.project_name || '已删除项目'} / {item.canvasSource.workflow_name || '已删除画布'}
                    </dd>
                  </div>
                  {(item.canvasSource.node_label || item.canvasSource.node_id) && (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-nexus-muted">节点</dt>
                      <dd className="truncate text-right text-nexus-text-light" title={item.canvasSource.node_label || item.canvasSource.node_id}>
                        {item.canvasSource.node_label || (item.canvasSource.node_deleted ? '原节点已删除' : item.canvasSource.node_id)}
                      </dd>
                    </div>
                  )}
                </dl>
                <button
                  type="button"
                  data-testid="task-locate-canvas-node"
                  className="btn btn-secondary btn-sm btn-block"
                  onClick={() => {
                    const src = item.canvasSource
                    if (src.workflow_deleted || src.project_deleted) {
                      setCanvasNotice('原画布已删除，无法定位节点')
                      return
                    }
                    const handled = requestCanvasLocateNode({
                      projectId: src.project_id,
                      workflowId: src.workflow_id,
                      nodeId: src.node_id,
                      projectName: src.project_name,
                      workflowName: src.workflow_name,
                      nodeLabel: src.node_label,
                    })
                    if (handled) {
                      onClose()
                    } else {
                      setCanvasNotice('请切换到创作画布以查看原节点')
                    }
                  }}
                >
                  <MapPin size={13} aria-hidden="true" /> 返回画布定位节点
                </button>
                {canvasNotice && (
                  <p role="status" data-testid="task-canvas-source-notice" className="mt-2 text-xs leading-5 text-nexus-amber">
                    {canvasNotice}
                  </p>
                )}
              </section>
            )}
            <section className="border-b border-white/8 p-4">
              <div className="mb-3 text-xs font-semibold text-nexus-text-light">输入参数</div>
              <dl className="space-y-3">
                {rows.map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-3 text-xs">
                    <dt className="text-nexus-muted">{label}</dt>
                    <dd className="font-mono text-right text-nexus-text-light">{String(value)}</dd>
                  </div>
                ))}
              </dl>
            </section>
            {item.type === 'image' && item.remoteHosts?.length > 0 && (
              <section className="border-b border-white/8 p-4" data-testid="task-remote-results">
                <div className="mb-1 text-xs font-semibold text-nexus-text-light">远端结果</div>
                <p className="mb-3 text-xs leading-5 text-nexus-muted">供应商临时地址含签名，不在此展示；复制得到本地结果链接。</p>
                <div className="space-y-2">
                  {item.remoteHosts.map((host, index) => {
                    const localUrl = item.images?.[index] ? new URL(item.images[index], window.location.origin).href : ''
                    return (
                      <div key={`${host}-${index}`} className="flex min-w-0 items-center gap-2 rounded border border-white/8 bg-black/20 p-2">
                        <span className="min-w-0 flex-1 truncate font-mono text-xs leading-4 text-nexus-text-light" title={host ? `远端结果 ${index + 1}：${host}` : `远端结果 ${index + 1}`}>
                          {host || '远端结果'}
                        </span>
                        {localUrl && (
                          <button type="button" aria-label={`复制本地结果链接 ${index + 1}`} title="复制本地结果链接" onClick={() => navigator.clipboard?.writeText(localUrl)} className="btn btn-icon btn-sm shrink-0">
                            <Copy size={12} />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            )}
            {item.taskId && !trash && (
              <section className="border-b border-white/8 p-4">
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-nexus-text-light">
                  <FolderHeart size={14} className="text-nexus-cyan" /> 收藏分组
                  {!item.favorite && <span className="ml-auto text-xs font-normal text-nexus-muted">选择分组将自动收藏</span>}
                </div>
                <FavoriteGroupAssignments item={item} groups={favoriteGroups} onChange={onSetGroup} />
              </section>
            )}
            {item.refs?.length > 0 && (
              <section className="p-4">
                <div className="mb-3 text-xs font-semibold text-nexus-text-light">参考素材</div>
                <div className="grid grid-cols-4 gap-2">
                  {item.refs.slice(0, 8).map((url, index) => (
                    <button
                      key={url}
                      type="button"
                      aria-label={`打开参考素材 ${index + 1}`}
                      title={`参考素材 ${index + 1}`}
                      onClick={() => setReferenceIndex(index)}
                      className="task-reference-thumbnail aspect-square w-full overflow-hidden"
                    >
                      {item.refTypes?.[index] === 'audio' ? (
                        <span className="flex size-full items-center justify-center bg-black/35"><AudioLines size={18} className="text-nexus-cyan" /></span>
                      ) : item.refTypes?.[index] === 'video' ? (
                        <video src={url} className="size-full object-cover" muted preload="metadata" />
                      ) : (
                        <img src={url} className="size-full object-cover" alt={`参考素材 ${index + 1}`} />
                      )}
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
          <footer className="task-detail-footer flex min-h-14 shrink-0 flex-wrap items-center gap-1.5 border-t border-white/10 px-3 py-2">
            {!isMobile && item.kind === 'history' && !trash && (
              <button type="button" aria-label="复用任务参数" title="复用任务参数" onClick={() => onReuse(item.source)} className="btn btn-primary btn-sm">
                <RotateCcw size={14} /> 复用参数
              </button>
            )}
            {!isMobile && item.kind === 'history' && trash && (
              <button type="button" aria-label="恢复任务" title="恢复任务" onClick={() => onRestore(item)} className="btn btn-primary btn-sm">
                <ArchiveRestore size={14} /> 恢复任务
              </button>
            )}
            {!isMobile && downloadAction}
            {!isMobile && subtitleAction}
            {item.taskId && !trash && (
              <IconButton label={item.favorite ? '取消收藏任务' : '收藏任务'} onClick={() => onFavorite(item)} className={`btn-sm ${item.favorite ? 'text-[#ff5c7c]' : ''}`}>
                <Heart size={15} fill={item.favorite ? 'currentColor' : 'none'} />
              </IconButton>
            )}
            {item.libraryMedia?.length > 0 && onReveal && (
              <IconButton label="在素材库中显示" onClick={() => onReveal(item)} className="btn-sm"><FolderSearch size={15} /></IconButton>
            )}
            {item.libraryMedia?.length > 0 && onMove && (
              <IconButton label={item.libraryMedia.length > 1 ? `全部 ${item.libraryMedia.length} 个结果复制到文件夹` : '结果复制到文件夹'} onClick={() => onMove(item)} className="btn-sm"><FolderInput size={15} /></IconButton>
            )}
            {item.resultDeleted && <span className="px-1 text-xs text-nexus-muted" data-testid="task-detail-result-deleted">结果已删除</span>}
            {item.taskId && ACTIVE_STATUSES.has(item.status) && item.status !== 'cancel_requested' && !trash && (
              <IconButton label="取消任务" onClick={() => onCancel(item)} className="btn-sm hover:text-nexus-amber"><Ban size={15} /></IconButton>
            )}
            {item.taskId && item.type === 'image' && ['failed', 'cancelled'].includes(item.status) && !trash && (
              <IconButton label={item.resultUnknown ? '重试任务（结果未知，需确认）' : '重试任务'} onClick={() => onRetry(item)} className="btn-sm"><RefreshCw size={15} /></IconButton>
            )}
            {item.kind === 'history' && (
              <span className="ml-auto">
                <IconButton label={trash ? '彻底删除任务' : '移到回收站'} onClick={() => onDelete(item)} className="btn-sm btn-danger"><Trash2 size={15} /></IconButton>
              </span>
            )}
          </footer>
        </aside>
      </motion.section>

      <AnimatePresence>
        {referenceIndex !== null && item.refs[referenceIndex] && (
          <motion.div
            className="task-reference-backdrop fixed inset-0 z-[240] flex items-center justify-center p-12"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={event => {
              event.stopPropagation()
              if (event.target === event.currentTarget) setReferenceIndex(null)
            }}
          >
            <motion.section
              ref={referenceRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-label="参考素材预览"
              className="task-reference-modal liquid-glass-strong flex min-h-0 flex-col overflow-hidden"
              initial={{ opacity: 0, scale: 0.97, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 6 }}
            >
              <header className="flex h-11 shrink-0 items-center border-b border-white/10 px-3">
                <span className="font-mono text-xs text-nexus-muted">
                  参考素材 {referenceIndex + 1} / {item.refs.length}
                </span>
                <span className="ml-auto">
                  <IconButton label="关闭参考素材预览" onClick={() => setReferenceIndex(null)}><X size={17} /></IconButton>
                </span>
              </header>
              <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black/55 p-5">
                {item.refs.length > 1 && (
                  <IconButton
                    label="上一个参考素材"
                    onClick={() => setReferenceIndex(index => (index - 1 + item.refs.length) % item.refs.length)}
                    className="absolute left-3 z-10 bg-black/65"
                  >
                    <ChevronLeft size={19} />
                  </IconButton>
                )}
                {item.refTypes?.[referenceIndex] === 'audio' ? (
                  <div className="reference-audio-player"><AudioLines size={34} /><audio src={item.refs[referenceIndex]} controls autoPlay /></div>
                ) : item.refTypes?.[referenceIndex] === 'video' ? (
                  <video src={item.refs[referenceIndex]} controls autoPlay className="max-h-full max-w-full object-contain" />
                ) : (
                  <img src={item.refs[referenceIndex]} className="max-h-full max-w-full object-contain" alt={`参考素材全图 ${referenceIndex + 1}`} />
                )}
                {item.refs.length > 1 && (
                  <IconButton
                    label="下一个参考素材"
                    onClick={() => setReferenceIndex(index => (index + 1) % item.refs.length)}
                    className="absolute right-3 z-10 bg-black/65"
                  >
                    <ChevronRight size={19} />
                  </IconButton>
                )}
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>,
    document.body,
  )
}
