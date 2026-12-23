// MOB-M2-STREAM-20261203 + MOBILE-APP-V3: the result stream above the input dock (spec §4.1, scheme A).
// Task-sized phone rows, tablet output grids, platinum code rain for running cards, quick in-card reuse button,
// video posters, compact audio waveform rows, and immediate-trash + 8s undo toast integration.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { AlertTriangle, Ban, ChevronDown, ChevronUp, ImageOff, Library, LoaderCircle, Pause, PencilLine, Play, RotateCcw } from 'lucide-react'
import CodeRainCanvas from '../../CodeRainCanvas'
import TaskToast from '../../gallery/TaskToast.jsx'
import { announceMediaStatusChange } from '../../gallery/taskDeletePreview.js'
import { formatTime, serverItem, STATUS, taskStatusInfo } from '../../gallery/taskModel.js'
import { taskFailureRecovery } from '../../gallery/taskFailureRecovery.js'
import { formatClock } from '../../gallery/audioRowModel.js'
import { takeTaskCenterFocus } from '../../../lib/taskCenterLink.js'
import useResultStream from './useResultStream.js'
import MobileResultDetail from './MobileResultDetail.jsx'
import CreationArt from './CreationArt.jsx'
import { mobileModelName } from '../mobileShellHelpers.js'
import { STREAM_KIND_LABELS, streamCardState, streamOutputs, waveformBars } from './streamModel.js'

const STREAM_AUDIO_PLAY_EVENT = 'nb:mobile-stream-audio-play'

function modelLabel(item) {
  const params = item.params || {}
  return mobileModelName(params.model || params.model_name || item.provider)
}

function TabletCardMeta({ item, state, children }) {
  const info = taskStatusInfo(item)
  return (
    <div className="mts-card-meta">
      <div className="mts-card-caption">
        <span className="mts-card-prompt" title={item.prompt}>{item.prompt || '（无提示词）'}</span>
        <div className="mts-card-byline">
          <span className={`mts-kind-dot is-${item.type || 'image'}`} aria-hidden="true" />
          {modelLabel(item) && <span className="mts-card-model">{modelLabel(item)}</span>}
          <span className="mts-card-time">{formatTime(item.createdAt)}</span>
          {state === 'failed' && <span className="mts-card-status is-fail">{info?.label || '失败'}</span>}
        </div>
      </div>
      {children}
    </div>
  )
}

function AudioWaveRow({ item, output, onOpen, showPrompt = false }) {
  const audioRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(null)
  const bars = waveformBars(item.taskId)
  const playable = Boolean(output?.url) && !item.isPcmAudio
  useEffect(() => {
    const other = event => { if (event.detail?.key !== item.key) audioRef.current?.pause() }
    window.addEventListener(STREAM_AUDIO_PLAY_EVENT, other)
    return () => window.removeEventListener(STREAM_AUDIO_PLAY_EVENT, other)
  }, [item.key])
  const toggle = () => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      window.dispatchEvent(new CustomEvent(STREAM_AUDIO_PLAY_EVENT, { detail: { key: item.key } }))
      audio.play()?.catch?.(() => setPlaying(false))
    } else audio.pause()
  }
  const ratio = duration ? Math.min(1, current / duration) : 0
  return (
    <div className="mts-audio-row" data-testid={`mobile-stream-audio-row-${item.taskId}`}>
      {playable && (
        <audio
          ref={audioRef}
          src={output.url}
          preload="metadata"
          hidden
          onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
          onTimeUpdate={event => setCurrent(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setCurrent(0) }}
        />
      )}
      <button
        type="button"
        className="mts-audio-play"
        aria-label={playable ? (playing ? '暂停音频' : '播放音频') : 'PCM 音频需下载后播放'}
        disabled={!playable}
        onClick={toggle}
      >
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>
      <button type="button" className="mts-audio-wave" aria-label={`查看音频结果 #${item.taskId}`} aria-description={item.prompt} onClick={() => onOpen(0)}>
        {showPrompt && <span className="mts-card-prompt" title={item.prompt}>{item.prompt || '（无提示词）'}</span>}
        <span className="mts-audio-bars" aria-hidden="true">
          {bars.map((height, index) => (
            <span key={index} className={index / bars.length < ratio ? 'is-played' : ''} style={{ height: `${Math.round(height * 100)}%` }} />
          ))}
        </span>
        <span className="mts-audio-time">{playing || current ? formatClock(current) : formatClock(duration)}</span>
      </button>
    </div>
  )
}

function RowPreview({ item, state, output }) {
  const [unavailable, setUnavailable] = useState([])
  if (state === 'running') return <CodeRainCanvas status={item.status} compact useLayoutSize className="mts-run-rain" />
  if (state !== 'done') {
    const Icon = state === 'failed' || state === 'cancelled' ? taskStatusInfo(item).icon : ImageOff
    return <Icon size={18} />
  }

  // Try a task thumbnail before the output preview. Never mount a video player in the list.
  const thumbnail = [item.thumbnail, output.thumbnail].find(url => url && !unavailable.includes(url))
  const video = item.type === 'video'
  if (!video && !thumbnail) return <ImageOff size={18} />
  return (
    <>
      {thumbnail && (
        <img src={thumbnail} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setUnavailable(previous => [...previous, thumbnail])} />
      )}
      {video && <span className="mts-thumb-play"><Play size={14} /></span>}
    </>
  )
}

// A single entry opens the task's entire output set in the full-screen viewer.
function PhoneTaskRow({ item, state, outputs, open, failureText }) {
  const done = state === 'done'
  const status = taskStatusInfo(item)
  const Icon = status?.icon || ImageOff
  const kind = STREAM_KIND_LABELS[item.type] || '图片'
  const count = outputs.length > 1 ? ` · ${outputs.length} 张` : ''
  const content = (
    <>
      <span className="mts-row-preview" data-testid={done ? `mobile-stream-thumb-${item.taskId}-0` : undefined} aria-hidden="true">
        <RowPreview item={item} state={state} output={outputs[0]} />
      </span>
      <span className="mts-card-caption">
        <span className="mts-card-prompt" title={item.prompt}>{item.prompt || '（无提示词）'}</span>
        {failureText || (
          <span className="mts-card-byline">
            {done && <span className="mts-row-done"><Icon size={13} aria-hidden="true" />{kind}已完成{count}</span>}
            {state === 'running' && (
              <span className="mts-row-running" role="status" aria-label={`任务 #${item.taskId}`}>
                <Icon size={13} className={status?.spin ? 'mts-spin' : undefined} aria-hidden="true" />
                {status?.label || '生成中'}{item.progress > 0 ? ` ${Math.min(100, item.progress)}%` : ''}
              </span>
            )}
            {state === 'deleted' && <span>结果已删除</span>}
            {state === 'empty' && <span>暂无可查看的结果</span>}
            <time className="mts-card-time">{formatTime(item.createdAt)}</time>
          </span>
        )}
      </span>
    </>
  )
  if (!done) return <div className="mts-row-main">{content}</div>
  return (
    <button type="button" className="mts-row-main" aria-label={`查看${kind}结果 #${item.taskId}${count}`} aria-description={item.prompt} onClick={() => open(0)}>
      {content}
    </button>
  )
}

const StreamCard = React.memo(function StreamCard({ item, onOpen, onFillBack, tablet }) {
  const state = streamCardState(item)
  const outputs = state === 'done' ? streamOutputs(item) : []
  const open = index => onOpen(item, index)
  const recovery = state === 'failed' ? taskFailureRecovery(item) : null
  const failureText = (state === 'failed' || state === 'cancelled') && (
    <span className="mts-failbox-text" data-testid={tablet ? undefined : `mobile-stream-failed-${item.taskId}`}>
      {recovery ? recovery.decoded?.title || recovery.title : '任务已取消'}
      {recovery?.resultUnknown && <small>{tablet ? '请先到任务中心核实，不要直接重试' : '请先到任务中心核实，暂勿重试'}</small>}
    </span>
  )
  const reuse = state === 'done' && Boolean(item.source)
  const canFill = reuse || recovery?.canReuse || (state === 'cancelled' && item.kind === 'history')
  const fillButton = onFillBack && canFill && (
    <button
      type="button"
      className={tablet && !reuse ? 'btn btn-secondary btn-sm mts-fill-btn' : 'mts-card-reuse-btn'}
      data-testid={`mobile-stream-fill-${item.taskId}`}
      aria-label={reuse ? `复用任务 #${item.taskId} 参数` : `填回编辑任务 #${item.taskId}`}
      title="把这次的提示词、参考与参数填回输入坞（不会自动重新生成）"
      onClick={() => onFillBack(item)}
    >
      {tablet && <RotateCcw size={reuse ? 15 : 14} aria-hidden="true" />}
      {reuse ? '复用' : '填回编辑'}
    </button>
  )
  let body = null
  if (state === 'done' && item.type === 'audio') {
    body = <AudioWaveRow item={item} output={outputs[0]} onOpen={open} showPrompt={!tablet} />
  } else if (!tablet) {
    body = <PhoneTaskRow item={item} state={state} outputs={outputs} open={open} failureText={failureText} />
  } else if (state === 'running') {
    const label = STATUS[item.status]?.label || '生成中'
    const pct = item.progress > 0 ? Math.min(100, item.progress) : 0
    body = (
      <div className={`mts-runbox is-${item.type || 'image'}`} role="status" aria-label={`任务 #${item.taskId} ${label}`}>
        <CodeRainCanvas status={item.status} compact useLayoutSize className="mts-run-rain" />
        <div className="mts-run-capsule">
          <div className="mts-run-capsule-head">
            <LoaderCircle size={15} className="mts-spin" aria-hidden="true" />
            <span className="mts-run-label">{label}</span>
            {pct > 0 && <span className="mts-run-pct">{pct}%</span>}
          </div>
          {pct > 0 && (
            <span className="mts-run-bar" aria-hidden="true">
              <span style={{ width: `${pct}%` }} />
            </span>
          )}
        </div>
      </div>
    )
  } else if (failureText) {
    body = (
      <div className={`mts-failbox ${recovery?.resultUnknown ? 'is-unknown' : ''}`} data-testid={`mobile-stream-failed-${item.taskId}`}>
        {state === 'failed' ? <AlertTriangle size={16} aria-hidden="true" /> : <Ban size={16} aria-hidden="true" />}
        {failureText}
        {fillButton}
      </div>
    )
  } else if (state === 'deleted') {
    body = <div className="mts-emptybox">结果已删除</div>
  } else if (state === 'empty') {
    body = <div className="mts-emptybox">暂无可查看的结果</div>
  } else {
    body = (
      <div className={`mts-grid is-${item.type || 'image'} ${outputs.length === 1 ? 'is-single' : ''}`}>
        {outputs.map((output, index) => (
          <button
            key={output.url}
            type="button"
            className="mts-thumb"
            data-testid={`mobile-stream-thumb-${item.taskId}-${index}`}
            aria-label={`查看${STREAM_KIND_LABELS[output.kind]}结果 #${item.taskId} 第 ${index + 1} 个`}
            onClick={() => open(index)}
          >
            {output.thumbnail
              ? <img src={output.thumbnail} alt="" loading="lazy" decoding="async" draggable={false} />
              : <span className="mts-thumb-blank" aria-hidden="true" />}
            {output.kind === 'video' && <span className="mts-thumb-play" aria-hidden="true"><Play size={14} /></span>}
          </button>
        ))}
      </div>
    )
  }
  return (
    <article
      className={`mts-card is-${state}${tablet ? '' : ' mts-row'}`}
      data-testid={`mobile-stream-card-${item.taskId}`}
      data-state={state}
      data-status={item.status}
      data-result-unknown={item.resultUnknown || undefined}
    >
      {tablet && <TabletCardMeta item={item} state={state}>{reuse && fillButton}</TabletCardMeta>}
      {body}
      {!tablet && fillButton}
    </article>
  )
})

export default function MobileResultStream({
  mode, refreshToken, onReuseTask, onUseAsReference, notify, layout = 'phone', onScrollTop,
  onFocusPrompt, onOpenPromptLibrary, onToggleDock, onEdit, collapsed,
}) {
  const stream = useResultStream({ mode, refreshToken })
  const [detail, setDetail] = useState(null)
  const [toast, setToast] = useState(null)
  const dismissToast = useCallback(() => setToast(null), [])
  const scrollRef = useRef(null)
  const sentinelRef = useRef(null)
  const { hasMore, loadMore, loadingMore, patchTask, dropTask, reload } = stream

  // A new submit (refreshToken) brings the pinned in-flight card into view.
  const tokenRef = useRef(refreshToken)
  useEffect(() => {
    if (tokenRef.current === refreshToken) return
    tokenRef.current = refreshToken
    scrollRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' })
  }, [refreshToken])

  // Canvas "go to task #N" hand-off: open that task's review once it is known.
  useEffect(() => {
    const taskId = takeTaskCenterFocus(mode)
    if (!taskId) return
    let alive = true
    axios.get(`/api/tasks/${taskId}`).then(response => {
      if (alive && response.data?.task) setDetail({ item: serverItem(response.data.task), index: 0 })
    }).catch(() => {})
    return () => { alive = false }
  }, [mode])

  useEffect(() => {
    const node = sentinelRef.current
    if (!node || !hasMore || typeof IntersectionObserver !== 'function') return undefined
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) loadMore()
    }, { root: scrollRef.current, rootMargin: '240px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, loadMore, stream.items.length])

  const openDetail = useCallback(async (item, index) => {
    setDetail({ item, index })
    try {
      const response = await axios.get(`/api/tasks/${item.taskId}`)
      if (response.data?.task) {
        const full = serverItem(response.data.task)
        setDetail(previous => previous && previous.item.taskId === item.taskId ? { ...previous, item: full } : previous)
      }
    } catch { /* keep the summary */ }
  }, [])

  const reuse = useCallback(async source => {
    if (!onReuseTask) return
    onEdit?.()
    await onReuseTask(source)
    notify?.(`已复用任务 #${source.id} 的参数，请检查后再生成`)
  }, [notify, onReuseTask, onEdit])
  const fillBack = useCallback(item => reuse(item.source), [reuse])
  const useReference = payload => {
    const accepted = onUseAsReference(payload)
    if (accepted !== false) onEdit?.()
    return accepted
  }

  const undoTrash = useCallback(async taskId => {
    try {
      await axios.post(`/api/tasks/${taskId}/restore`)
      announceMediaStatusChange()
      reload()
      setToast({ text: `已恢复任务 #${taskId}，生成历史结果已恢复` })
    } catch (requestError) {
      notify?.(requestError.response?.data?.error || '恢复任务失败', 'error')
    }
  }, [notify, reload])

  const handleTrashed = useCallback((taskId, notice) => {
    dropTask(taskId)
    setToast({
      text: notice ? `已将任务 #${taskId} 移到回收站。${notice}` : `已将任务 #${taskId} 移到回收站，生成历史结果已隐藏`,
      actionLabel: '撤销',
      onAction: () => undoTrash(taskId),
      duration: 8000,
    })
  }, [dropTask, undoTrash])

  const { items, loading, error } = stream
  const kindLabel = STREAM_KIND_LABELS[mode] || '图片'
  const onScroll = onScrollTop ? event => onScrollTop(event.currentTarget.scrollTop) : undefined

  return (
    <section className={`mts-stream ${layout === 'tablet' ? 'is-tablet' : ''}`} aria-label={`${kindLabel}结果流`} data-testid="mobile-result-stream" data-layout={layout}>
      <div ref={scrollRef} className={`mts-stream-scroll${layout === 'phone' && items.length ? ' is-list' : ''}`} data-testid="mobile-result-stream-scroll" onScroll={onScroll}>
        {items.length > 0 && onToggleDock && (
          <div className="mts-stream-toolbar">
            <h2>最近生成</h2>
            <button type="button" onClick={onToggleDock} aria-expanded={!collapsed} data-testid="mobile-dock-toggle">
              {collapsed ? '展开' : '收起'}创作区
              {collapsed ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
            </button>
          </div>
        )}
        {error && <p className="mts-stream-error" role="alert">{error}<button type="button" className="btn btn-ghost btn-sm" onClick={() => stream.reload()}>重试</button></p>}
        {loading && !items.length && (
          <div className="mts-stream-skeleton" aria-busy="true" aria-label="结果加载中">
            <span /><span /><span />
          </div>
        )}
        {!loading && !items.length && !error && (
          <div className="mts-stream-empty" data-testid="mobile-result-stream-empty">
            <CreationArt kind={mode} />
            <strong>{{ image: '想创作怎样的画面？', video: '画面要怎么动？', audio: '想听见什么声音？' }[mode]}</strong>
            <span>{{ image: '用文字描述，或从一张参考图开始', video: '描述镜头和动作，或添加首尾帧', audio: '输入台词，或添加一段参考声音' }[mode]}</span>
            <div className="mts-start-actions">
              {onFocusPrompt && <button type="button" onClick={onFocusPrompt}><PencilLine size={16} aria-hidden="true" />写提示词</button>}
              {layout === 'tablet' && onOpenPromptLibrary && <button type="button" onClick={onOpenPromptLibrary}><Library size={16} aria-hidden="true" />提示词库</button>}
            </div>
          </div>
        )}
        {items.map(item => (
          <StreamCard key={item.key} tablet={layout === 'tablet'} item={item} onOpen={openDetail} onFillBack={onReuseTask ? fillBack : null} />
        ))}
        {hasMore && (
          <div ref={sentinelRef} className="mts-stream-more">
            <button type="button" className="btn btn-ghost btn-sm" disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? '加载中…' : '加载更多'}
            </button>
          </div>
        )}
      </div>
      {detail && (
        <MobileResultDetail
          key={detail.item.taskId}
          layout={layout}
          item={detail.item}
          initialIndex={detail.index}
          onClose={() => setDetail(null)}
          onReuse={onReuseTask ? reuse : undefined}
          onUseAsReference={onUseAsReference ? useReference : undefined}
          onFavoriteChanged={(taskId, favorite, groups) => patchTask(taskId, { favorite, favorite_groups: groups })}
          onTrashed={handleTrashed}
          notify={notify}
        />
      )}
      <TaskToast toast={toast} onDismiss={dismissToast} />
    </section>
  )
}
