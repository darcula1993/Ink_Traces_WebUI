// MOB-M2-STREAM-20261203 + MOBILE-APP-V3: the result stream above the input dock (spec §4.1, scheme A).
// Single-image hero framing, platinum code rain for running cards, quick in-card reuse button,
// video posters, compact audio waveform rows, and immediate-trash + 8s undo toast integration.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { AlertTriangle, Ban, LoaderCircle, Pause, Play, RotateCcw } from 'lucide-react'
import CodeRainCanvas from '../../CodeRainCanvas'
import TaskToast from '../../gallery/TaskToast.jsx'
import { announceMediaStatusChange } from '../../gallery/taskDeletePreview.js'
import { formatTime, serverItem, STATUS, taskStatusInfo } from '../../gallery/taskModel.js'
import { taskFailureRecovery } from '../../gallery/taskFailureRecovery.js'
import { formatClock } from '../../gallery/audioRowModel.js'
import { takeTaskCenterFocus } from '../../../lib/taskCenterLink.js'
import useResultStream from './useResultStream.js'
import MobileResultDetail from './MobileResultDetail.jsx'
import { STREAM_KIND_LABELS, streamCardState, streamOutputs, waveformBars } from './streamModel.js'

const STREAM_AUDIO_PLAY_EVENT = 'nb:mobile-stream-audio-play'

function modelLabel(item) {
  const params = item.params || {}
  return params.model || params.model_name || item.provider || ''
}

function CardMeta({ item, state, onFillBack }) {
  const info = taskStatusInfo(item)
  const canQuickReuse = state === 'done' && Boolean(onFillBack && item?.source)
  return (
    <div className="mts-card-meta">
      <span className={`mts-kind-dot is-${item.type || 'image'}`} aria-hidden="true" />
      {modelLabel(item) && <span className="mts-card-model">{modelLabel(item)}</span>}
      <span className="mts-card-prompt" title={item.prompt}>{item.prompt || '（无提示词）'}</span>
      {state === 'running'
        ? <span className="mts-card-status is-run">{item.progress > 0 ? `${Math.min(100, item.progress)}%` : (info?.label || '生成中')}</span>
        : state === 'failed'
          ? <span className="mts-card-status is-fail">{item.resultUnknown ? '结果未知' : '失败'}</span>
          : <span className="mts-card-time">{formatTime(item.createdAt)}</span>}
      {canQuickReuse && (
        <button
          type="button"
          className="mts-card-reuse-btn"
          data-testid={`mobile-stream-fill-${item.taskId}`}
          aria-label={`复用任务 #${item.taskId} 参数`}
          title="把这次的提示词与参数填回输入坞（不会自动重新生成）"
          onClick={() => onFillBack(item)}
        >
          <RotateCcw size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function AudioWaveRow({ item, output, onOpen }) {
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
      <button type="button" className="mts-audio-wave" aria-label={`查看音频结果 #${item.taskId}`} onClick={() => onOpen(0)}>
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

const StreamCard = React.memo(function StreamCard({ item, onOpen, onFillBack }) {
  const state = streamCardState(item)
  const outputs = state === 'done' ? streamOutputs(item) : []
  const open = index => onOpen(item, index)
  let body = null
  if (state === 'running') {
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
          <span className="mts-run-bar" aria-hidden="true">
            <span style={{ width: `${pct > 0 ? pct : 32}%` }} />
          </span>
        </div>
      </div>
    )
  } else if (state === 'failed' || state === 'cancelled') {
    const recovery = state === 'failed' ? taskFailureRecovery(item) : null
    const reason = recovery
      ? (recovery.decoded?.title || recovery.title)
      : '任务已取消'
    const canFill = Boolean(onFillBack) && (recovery ? recovery.canReuse : item.kind === 'history')
    body = (
      <div className={`mts-failbox ${recovery?.resultUnknown ? 'is-unknown' : ''}`} data-testid={`mobile-stream-failed-${item.taskId}`}>
        {state === 'failed' ? <AlertTriangle size={16} aria-hidden="true" /> : <Ban size={16} aria-hidden="true" />}
        <span className="mts-failbox-text">
          {reason}
          {recovery?.resultUnknown && <small>请先到任务中心核实，不要直接重试</small>}
        </span>
        {canFill && (
          <button
            type="button"
            className="btn btn-secondary btn-sm mts-fill-btn"
            data-testid={`mobile-stream-fill-${item.taskId}`}
            title="把这次的提示词、参考与参数填回输入坞（不会自动重新生成）"
            onClick={() => onFillBack(item)}
          >
            <RotateCcw size={14} aria-hidden="true" />填回编辑
          </button>
        )}
      </div>
    )
  } else if (state === 'deleted') {
    body = <div className="mts-emptybox">结果已删除</div>
  } else if (state === 'empty') {
    body = <div className="mts-emptybox">暂无可查看的结果</div>
  } else if (item.type === 'audio') {
    body = <AudioWaveRow item={item} output={outputs[0]} onOpen={open} />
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
    <article className={`mts-card is-${state}`} data-testid={`mobile-stream-card-${item.taskId}`} data-state={state}>
      <CardMeta item={item} state={state} onFillBack={onFillBack} />
      {body}
    </article>
  )
})

export default function MobileResultStream({ mode, refreshToken, onReuseTask, onUseAsReference, notify, layout = 'phone', onScrollTop }) {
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

  const fillBack = useCallback(item => {
    if (!onReuseTask) return
    onReuseTask(item.source)
    notify?.(`已把任务 #${item.taskId} 填回输入坞，确认后再点「生成」`)
  }, [notify, onReuseTask])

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

  const handleTrashed = useCallback(taskId => {
    dropTask(taskId)
    setToast({
      text: `已将任务 #${taskId} 移到回收站，生成历史结果已隐藏`,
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
      <div ref={scrollRef} className="mts-stream-scroll" data-testid="mobile-result-stream-scroll" onScroll={onScroll}>
        {error && <p className="mts-stream-error" role="alert">{error}<button type="button" className="btn btn-ghost btn-sm" onClick={() => stream.reload()}>重试</button></p>}
        {loading && !items.length && (
          <div className="mts-stream-skeleton" aria-busy="true" aria-label="结果加载中">
            <span /><span /><span />
          </div>
        )}
        {!loading && !items.length && !error && (
          <div className="mts-stream-empty" data-testid="mobile-result-stream-empty">
            <strong>还没有{kindLabel}结果</strong>
            <span>{layout === 'tablet' ? '在上方输入卡填写提示词并点「生成」' : '在下方输入提示词并点「生成」'}，进行中的任务会出现在这里最上方。</span>
          </div>
        )}
        {items.map(item => (
          <StreamCard key={item.key} item={item} onOpen={openDetail} onFillBack={onReuseTask ? fillBack : null} />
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
          onReuse={onReuseTask}
          onUseAsReference={onUseAsReference}
          onFavoriteChanged={(taskId, favorite, groups) => patchTask(taskId, { favorite, favorite_groups: groups })}
          onTrashed={handleTrashed}
          notify={notify}
        />
      )}
      <TaskToast toast={toast} onDismiss={dismissToast} />
    </section>
  )
}
