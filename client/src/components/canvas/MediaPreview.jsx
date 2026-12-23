import React, { useEffect, useRef, useState } from 'react'
import { AudioLines, ChevronLeft, ChevronRight, Download, Maximize2, Minimize2, Sparkles, X } from 'lucide-react'
import MediaPlayer from './MediaPlayer'
import { isPcmAudioAsset } from '../../lib/canvasReferences'
import useViewportMode from '../../lib/useViewportMode'
import { useKeepFocusInside } from '../ui/useModalFocus'
import './canvasFeedback.css'
import './previewNav.css'
import { localDownloadPath } from './previewPages.js'
export { previewItems } from './previewPages.js'

// FIX-B2B-20261114: images open fitted to the window; "原始大小" or the slider switch to a fixed
// scale relative to the image's own pixels (100% = natural size, no longer 100% of the box width).
// MOBILE-APP-V3: on phones (<768px) renders a pure #060608 darkroom preview with double-tap 2x zoom,
// pull-down-to-close / swipe paging, and a clean bottom bar (用作参考去创作 / 下载 / 关闭).
export default function MediaPreview({ asset, onClose, onUseAsReference = null }) {
  const { isMobile } = useViewportMode()
  const items = asset.items?.length ? asset.items : [asset]
  const total = items.length
  const [index, setIndex] = useState(() => Math.max(0, items.findIndex(item => item.id === asset.id && item.url === asset.url)))
  const current = { ...items[Math.min(index, total - 1)] }
  if (!current.kind) current.kind = asset.kind
  const ref = useRef(null)
  const gestureRef = useRef(null)
  const lastTapRef = useRef(0)
  const [zoom, setZoom] = useState(100)
  const [fit, setFit] = useState(true)
  const [mobileZoomed, setMobileZoomed] = useState(false)
  const [pullY, setPullY] = useState(0)
  const [natural, setNatural] = useState(null)
  const [error, setError] = useState('')
  // An item with `prepare(signal)` is not on this server yet: wait for it before loading the address.
  const itemKey = current.id || current.url
  const [prepared, setPrepared] = useState([])
  const waiting = Boolean(current.prepare) && !prepared.includes(itemKey)

  useEffect(() => {
    if (!waiting) return undefined
    const controller = new AbortController()
    current.prepare(controller.signal).then(
      done => { if (done && !controller.signal.aborted) setPrepared(list => [...list, itemKey]) },
      failure => { if (!controller.signal.aborted) setError(failure?.response?.data?.error || failure?.message || '素材读取失败') },
    )
    return () => controller.abort()
  }, [itemKey, waiting])

  useEffect(() => {
    const previous = document.activeElement
    ref.current?.focus()
    return () => { previous?.isConnected && previous.focus() }
  }, [])
  useKeepFocusInside(ref)

  useEffect(() => {
    const element = ref.current?.querySelector('.cv-preview-content :is(video,audio)')
    if (element && element.getAttribute('src') !== current.url) {
      element.setAttribute('src', current.url)
      element.load()
    }
    return () => {
      if (element) {
        element.pause()
        element.removeAttribute('src')
        element.load()
      }
    }
  }, [current.url, waiting])

  function go(step) {
    const next = index + step
    if (next < 0 || next >= total) return
    setIndex(next)
    setNatural(null)
    setError('')
    setFit(true)
    setZoom(100)
    setMobileZoomed(false)
  }

  function keys(e) {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && total > 1 && !e.target.matches?.('input')) {
      e.preventDefault()
      go(e.key === 'ArrowLeft' ? -1 : 1)
    }
    if (e.key === 'Tab') {
      const list = [...ref.current.querySelectorAll('button:not(:disabled),input,a[href]')]
      if (!list.length) return
      if (e.shiftKey && [ref.current, list[0]].includes(document.activeElement)) {
        e.preventDefault()
        list.at(-1)?.focus()
      } else if (!e.shiftKey && document.activeElement === list.at(-1)) {
        e.preventDefault()
        list[0]?.focus()
      }
    }
  }

  const onStagePointerDown = event => {
    if (!isMobile) return
    if (event.target?.closest?.('button, a, video, audio')) return
    gestureRef.current = { x: event.clientX, y: event.clientY, moved: false }
  }
  const onStagePointerMove = event => {
    const start = gestureRef.current
    if (!isMobile || !start || mobileZoomed) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.hypot(dx, dy) > 8) start.moved = true
    setPullY(dy > 0 && dy > Math.abs(dx) ? dy : 0)
  }
  const onStagePointerUp = event => {
    const start = gestureRef.current
    gestureRef.current = null
    setPullY(0)
    if (!isMobile || !start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!mobileZoomed && dy >= 96 && Math.abs(dy) > Math.abs(dx) * 1.2) {
      onClose?.()
      return
    }
    if (!mobileZoomed && total > 1 && Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy)) {
      go(dx < 0 ? 1 : -1)
      return
    }
    if (!start.moved && current.kind === 'image') {
      const now = Date.now()
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0
        setMobileZoomed(v => !v)
      } else {
        lastTapRef.current = now
      }
    }
  }

  const download = waiting ? null : localDownloadPath(current.url)
  const name = current.name || '素材'
  const canUseRef = Boolean(onUseAsReference && ['image', 'video', 'audio'].includes(current.kind))

  if (isMobile) {
    return (
      <div className="cv-media-overlay is-mobile-darkroom">
        <section
          ref={ref}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label="素材预览"
          className="cv-media-viewer is-mobile-darkroom"
          style={pullY ? { transform: `translateY(${Math.round(pullY * 0.6)}px)`, opacity: Math.max(0.4, 1 - pullY / 380) } : undefined}
          onKeyDown={keys}
        >
          <header className="cv-preview-mobile-head">
            <button type="button" className="cv-preview-mobile-icon" onClick={onClose} aria-label="关闭素材预览">
              <X size={20} aria-hidden="true" />
            </button>
            <div className="cv-preview-mobile-title-wrap">
              <strong className="cv-preview-title" title={name}>{name}</strong>
              {total > 1 && (
                <span className="cv-preview-count" role="status" aria-label={`第 ${index + 1} 张，共 ${total} 张`}>
                  {index + 1} / {total}
                </span>
              )}
            </div>
            {current.kind === 'image' ? (
              <button
                type="button"
                className="cv-preview-mobile-icon"
                aria-label={mobileZoomed ? '适应窗口' : '放大 2 倍'}
                aria-pressed={mobileZoomed}
                onClick={() => setMobileZoomed(v => !v)}
              >
                {mobileZoomed ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}
              </button>
            ) : <span className="cv-preview-mobile-spacer" />}
          </header>

          {(current.previewNotice || (!asset.items?.length && asset.previewNotice)) && (
            <p className="cv-preview-mobile-notice" role="status">{current.previewNotice || asset.previewNotice}</p>
          )}

          <div
            className={`cv-preview-content is-mobile-darkroom${mobileZoomed ? ' is-zoomed' : ''}`}
            key={current.id || current.url}
            onPointerDown={onStagePointerDown}
            onPointerMove={onStagePointerMove}
            onPointerUp={onStagePointerUp}
            onPointerCancel={() => { gestureRef.current = null; setPullY(0) }}
          >
            {waiting ? !error && <p className="cv-preview-waiting" role="status">正在读取文件…</p> : current.kind === 'image' ? (
              <img
                src={current.url}
                alt={name}
                draggable={false}
                className={mobileZoomed ? 'cv-preview-img-zoomed' : 'cv-preview-img-fit'}
                data-fit={mobileZoomed ? undefined : 'true'}
                onLoad={e => setNatural(e.currentTarget.naturalWidth || null)}
                onError={() => setError('图片加载失败')}
              />
            ) : current.kind === 'video' ? (
              <MediaPlayer kind="video" src={current.url} title={name} autoPlay onFail={() => setError('视频播放失败，浏览器可能不支持此格式；可下载后查看')} />
            ) : isPcmAudioAsset(current) ? (
              <div className="cv-preview-pcm" data-testid="preview-audio-pcm" role="status">
                <span className="cv-pcm-badge"><AudioLines size={14} aria-hidden="true" />PCM</span>
                <strong>PCM 原始音频 · 请点下方下载到本地播放</strong>
                <p>浏览器无法直接解码播放 PCM 原始音频，可下载保存到本地播放器聆听。</p>
                {download && <a className="btn btn-primary btn-sm" href={download} download={name} data-testid="preview-download-pcm"><Download size={14} aria-hidden="true" />下载 PCM</a>}
              </div>
            ) : (
              <MediaPlayer kind="audio" src={current.url} title={name} autoPlay onFail={() => setError('音频播放失败，浏览器可能不支持此格式；可下载后查看')} />
            )}
            {total > 1 && !mobileZoomed && (
              <>
                <button type="button" className="cv-preview-mobile-nav is-prev" aria-label="上一张" disabled={index === 0} onClick={() => go(-1)}>
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
                <button type="button" className="cv-preview-mobile-nav is-next" aria-label="下一张" disabled={index === total - 1} onClick={() => go(1)}>
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              </>
            )}
          </div>

          {error && <p className="cv-preview-mobile-error" role="alert">{error}</p>}

          <footer className="cv-preview-mobile-footer">
            {canUseRef && (
              <button
                type="button"
                className="btn btn-primary cv-preview-mobile-create"
                data-testid="media-preview-use-reference"
                onClick={() => onUseAsReference(current)}
              >
                <Sparkles size={15} aria-hidden="true" />
                <span>用作参考去创作</span>
              </button>
            )}
            {download ? (
              <a className="btn btn-secondary cv-preview-mobile-btn" href={download} download={name} aria-label={`下载 ${name}`}>
                <Download size={15} aria-hidden="true" />
                <span>下载</span>
              </a>
            ) : (
              <button type="button" className="btn btn-secondary cv-preview-mobile-btn" disabled aria-label="下载不可用">
                <Download size={15} aria-hidden="true" />
                <span>下载</span>
              </button>
            )}
            <button type="button" className="btn btn-secondary cv-preview-mobile-btn" onClick={onClose}>
              关闭
            </button>
          </footer>
        </section>
      </div>
    )
  }

  return (
    <div className="cv-media-overlay">
      <section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="素材预览" className="cv-media-viewer" onKeyDown={keys}>
        <header>
          <strong className="cv-preview-title" title={name}>{name}</strong>
          <div className="cv-preview-actions">
            {total > 1 && (
              <div className="cv-preview-nav" role="group" aria-label="翻页">
                <button type="button" className="cv-preview-step" aria-label="上一张" title="上一张（←）" disabled={index === 0} onClick={() => go(-1)}><ChevronLeft size={16} aria-hidden="true" /></button>
                <span className="cv-preview-count" role="status" aria-label={`第 ${index + 1} 张，共 ${total} 张`}>{index + 1} / {total}</span>
                <button type="button" className="cv-preview-step" aria-label="下一张" title="下一张（→）" disabled={index === total - 1} onClick={() => go(1)}><ChevronRight size={16} aria-hidden="true" /></button>
              </div>
            )}
            {canUseRef && (
              <button type="button" className="cv-preview-download" data-testid="media-preview-use-reference" onClick={() => onUseAsReference(current)}>
                <Sparkles size={14} aria-hidden="true" />用作参考
              </button>
            )}
            {download ? (
              <a className="cv-preview-download" href={download} download={name} aria-label={`下载 ${name}`} title="下载当前文件"><Download size={14} aria-hidden="true" />下载</a>
            ) : (
              <button type="button" className="cv-preview-download" disabled aria-label="下载不可用" title="该文件不在本站存储，无法从预览下载"><Download size={14} aria-hidden="true" />下载</button>
            )}
            <button type="button" className="cv-preview-close" onClick={onClose} aria-label="关闭素材预览">关闭</button>
          </div>
        </header>
        {(current.previewNotice || (!asset.items?.length && asset.previewNotice)) && (
          <p role="status">{current.previewNotice || asset.previewNotice}</p>
        )}
        {current.kind === 'image' && (
          <div className="cv-preview-zoom">
            <button type="button" aria-pressed={fit} title="按窗口大小完整显示图片" onClick={() => setFit(true)}>适应窗口</button>
            <button type="button" aria-pressed={!fit && zoom === 100} title="按原始像素显示" onClick={() => { setFit(false); setZoom(100) }}>原始大小</button>
            <label>缩放<input aria-label="预览缩放" type="range" min="25" max="300" value={zoom} onChange={e => { setFit(false); setZoom(Number(e.target.value)) }} /><output aria-live="off">{fit ? '适应' : `${zoom}%`}</output></label>
          </div>
        )}
        <div className="cv-preview-content" key={current.id || current.url}>
          {waiting ? !error && <p className="cv-preview-waiting" role="status">正在读取文件…</p> : current.kind === 'image' ? (
            <img src={current.url} alt={name} className={fit ? 'cv-preview-img-fit' : undefined} data-fit={fit ? 'true' : undefined} style={fit ? undefined : { width: natural ? `${natural * zoom / 100}px` : `${zoom}%`, maxWidth: 'none' }} onLoad={e => setNatural(e.currentTarget.naturalWidth || null)} onError={() => setError('图片加载失败')} />
          ) : current.kind === 'video' ? (
            <MediaPlayer kind="video" src={current.url} title={name} autoPlay onFail={() => setError('视频播放失败，浏览器可能不支持此格式；可下载后查看')} />
          ) : isPcmAudioAsset(current) ? (
            <div className="cv-preview-pcm" data-testid="preview-audio-pcm" role="status">
              <span className="cv-pcm-badge"><AudioLines size={14} aria-hidden="true" />PCM</span>
              <strong>PCM 原始音频 · 请点工具条下载到本地播放</strong>
              <p>浏览器无法直接解码播放 PCM 原始音频，可点击上方或工具条下载按钮保存到本地播放器聆听。</p>
              {download && <a className="btn btn-primary btn-sm" href={download} download={name} data-testid="preview-download-pcm"><Download size={14} aria-hidden="true" />下载 PCM</a>}
            </div>
          ) : (
            <MediaPlayer kind="audio" src={current.url} title={name} autoPlay onFail={() => setError('音频播放失败，浏览器可能不支持此格式；可下载后查看')} />
          )}
        </div>
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  )
}
