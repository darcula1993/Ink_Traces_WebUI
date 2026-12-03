import React, { useEffect, useRef, useState } from 'react'
import { ArchiveRestore, Ban, Check, FolderInput, FolderSearch, Heart, MoreHorizontal, Pause, Play, Trash2 } from 'lucide-react'
import { ACTIVE_STATUSES, STATUS, taskStatusInfo, formatTime, shortProviderLabel, providerLabel, subtitleFormatLabel } from './taskModel.js'
import { audioRowPlayback, formatClock } from './audioRowModel.js'
import { MediaUnavailableArt } from '../art/CanvasLibraryArt'
import { isTrashedResult } from './TaskPreview.jsx'

// UI-W1-TASKS-20261203 (desktop #12 / producer decision 12-03): audio results are compact ~72px rows
// — play button, playback progress, duration, status and actions — instead of 16:9 picture cards.
// Only one row plays at a time (window event); metadata is read lazily so the list stays light.
export const AUDIO_ROW_PLAY_EVENT = 'nb:task-audio-row-play'

function useRowAudio(item, enabled) {
  const audioRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(null)
  useEffect(() => {
    if (!enabled) return undefined
    const onOther = event => { if (event.detail?.key !== item.key) audioRef.current?.pause() }
    window.addEventListener(AUDIO_ROW_PLAY_EVENT, onOther)
    return () => window.removeEventListener(AUDIO_ROW_PLAY_EVENT, onOther)
  }, [enabled, item.key])
  const toggle = () => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      window.dispatchEvent(new CustomEvent(AUDIO_ROW_PLAY_EVENT, { detail: { key: item.key } }))
      audio.play()?.catch?.(() => setPlaying(false))
    } else audio.pause()
  }
  const seek = ratio => {
    const audio = audioRef.current
    if (!audio || !Number.isFinite(audio.duration)) return
    audio.currentTime = Math.max(0, Math.min(1, ratio)) * audio.duration
  }
  const element = enabled ? (
    <audio
      ref={audioRef}
      src={item.audio}
      preload="metadata"
      onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
      onDurationChange={event => setDuration(event.currentTarget.duration)}
      onTimeUpdate={event => setCurrent(event.currentTarget.currentTime)}
      onPlay={() => setPlaying(true)}
      onPause={() => setPlaying(false)}
      onEnded={() => { setPlaying(false); setCurrent(0) }}
      hidden
    />
  ) : null
  return { element, playing, current, duration, toggle, seek }
}

export const AudioTaskRow = React.memo(function AudioTaskRow({
  item,
  windowIndex,
  windowStyle,
  selectionMode,
  checked,
  selectionTokenValue,
  isMobile = false,
  onOpen,
  onToggleSelection,
  onFavorite,
  onCancel,
  onDelete,
  onRestore,
  onReveal,
  onMove,
  onOpenMore,
  bindLongPress,
  trash,
}) {
  const status = taskStatusInfo(item) || STATUS.pending
  const StatusIcon = status.icon
  const playback = audioRowPlayback(item, trash)
  const player = useRowAudio(item, playback === 'play')
  const ratio = player.duration > 0 ? Math.min(1, player.current / player.duration) : 0
  const activate = () => {
    if (selectionMode) { onToggleSelection(selectionTokenValue); return }
    onOpen(item)
  }
  const stop = handler => event => { event.stopPropagation(); handler(event) }
  const active = ACTIVE_STATUSES.has(item.status)
  // TASK-TRASH-PREVIEW-20261204: hidden 生成历史 audio is never requested in the trash view.
  const trashedResult = isTrashedResult(item, trash)
  return (
    <article
      style={windowStyle}
      data-window-card={windowIndex}
      role="button"
      tabIndex={0}
      data-testid="task-gallery-card"
      data-task-type="audio"
      data-layout="row"
      data-status={item.status}
      data-result-unknown={item.resultUnknown ? 'true' : undefined}
      aria-label={selectionMode ? `${checked ? '取消选择' : '选择'}音频任务` : '打开音频任务'}
      aria-pressed={selectionMode ? checked : undefined}
      onClick={activate}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate() }
      }}
      {...(bindLongPress ? bindLongPress(item) : {})}
      className={`task-gallery-card audio-task-row group relative ${checked ? 'task-gallery-card-selected' : ''}`}
    >
      {player.element}
      <div className="audio-task-row-lead">
        {selectionMode ? (
          <span className={`task-selection-check ${checked ? 'task-selection-check-active' : ''}`} aria-hidden="true">{checked && <Check size={13} />}</span>
        ) : playback === 'play' ? (
          <button
            type="button"
            className="audio-task-row-play"
            data-testid="audio-row-play"
            aria-label={player.playing ? `暂停任务 #${item.taskId} 的音频` : `播放任务 #${item.taskId} 的音频`}
            aria-pressed={player.playing}
            onClick={stop(player.toggle)}
          >
            {player.playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          </button>
        ) : trashedResult ? (
          <span className="audio-task-row-play is-trashed" data-testid="audio-row-trashed" aria-hidden="true">
            <MediaUnavailableArt variant="trashed" size={26} />
          </span>
        ) : (
          <span className="audio-task-row-play is-disabled" aria-hidden="true">
            <Play size={16} />
          </span>
        )}
      </div>
      <div className="audio-task-row-main">
        <p className="audio-task-row-title" title={item.prompt || undefined}>{item.prompt || '未填写提示词'}</p>
        {playback === 'play' ? (
          <div className="audio-task-row-track">
            <div
              className="audio-task-row-progress"
              role="slider"
              tabIndex={-1}
              aria-label="播放进度"
              aria-valuemin={0}
              aria-valuemax={Math.round(player.duration || 0)}
              aria-valuenow={Math.round(player.current)}
              onClick={stop(event => {
                const rect = event.currentTarget.getBoundingClientRect()
                player.seek((event.clientX - rect.left) / Math.max(1, rect.width))
              })}
            >
              <span className="audio-task-row-progress-fill" style={{ width: `${ratio * 100}%` }} />
            </div>
            <span className="audio-task-row-time" data-testid="audio-row-duration">
              {player.current > 0 ? `${formatClock(player.current)} / ` : ''}{formatClock(player.duration)}
            </span>
          </div>
        ) : (
          <p className="audio-task-row-note">
            {active
              ? `${STATUS[item.status]?.label || '生成中'}${item.progress > 0 ? ` · ${Math.min(100, item.progress)}%` : ''}`
              : item.resultDeleted ? '结果已删除'
                : trashedResult ? '结果在回收站，恢复任务后自动显示'
                  : playback === 'pcm' ? 'PCM 原始音频，需下载后播放'
                    : item.status === 'failed' ? (item.resultUnknown ? '结果未知，可能已计费' : (item.error || '任务执行失败'))
                      : '暂无结果'}
          </p>
        )}
      </div>
      <div className="audio-task-row-meta">
        {item.status !== 'succeeded' && (
          <span className={`status-pill min-h-6 px-2 text-xs ${status.tone}`}>
            <StatusIcon size={11} className={status.spin ? 'animate-spin' : ''} />
            {status.label}
          </span>
        )}
        {item.subtitleUrl && !item.resultDeleted && (
          <span className="audio-task-row-badge" data-testid="task-card-subtitle-badge" title={`包含 ${subtitleFormatLabel(item)} 字幕`}>{subtitleFormatLabel(item)}</span>
        )}
        {playback === 'pcm' && <span className="audio-task-row-badge">PCM</span>}
        {!isMobile && <span className="audio-task-row-id">#{item.taskId}</span>}
        {!isMobile && item.provider && <span className="audio-task-row-provider" title={providerLabel(item.provider)}>{shortProviderLabel(item.provider)}</span>}
        {item.createdAt && <time className="audio-task-row-time-created">{formatTime(item.createdAt)}</time>}
      </div>
      {!selectionMode && (
        <div className="audio-task-row-actions">
          {isMobile ? (
            <button type="button" className="task-card-action task-card-action-more" aria-label="更多操作" aria-haspopup="dialog" title="更多操作" data-testid="task-card-more" onClick={stop(() => onOpenMore(item))}>
              <MoreHorizontal size={16} />
            </button>
          ) : (
            <>
              {item.taskId && active && item.status !== 'cancel_requested' && !trash && (
                <button type="button" aria-label="取消任务" title="取消任务" className="task-card-action hover:text-warning" onClick={stop(() => onCancel(item))}><Ban size={14} /></button>
              )}
              {item.taskId && !trash && (
                <button type="button" aria-label={item.favorite ? '取消收藏任务' : '收藏任务'} title={item.favorite ? '取消收藏' : '收藏'} className={`task-card-action ${item.favorite ? 'task-card-favorite-active text-[#ff5c7c]' : ''}`} onClick={stop(() => onFavorite(item))}>
                  <Heart size={14} fill={item.favorite ? 'currentColor' : 'none'} />
                </button>
              )}
              {item.libraryMedia?.length > 0 && onReveal && !trash && (
                <button type="button" aria-label="在素材库中显示" title="在素材库中定位这项任务的结果" className="task-card-action" onClick={stop(() => onReveal(item))}><FolderSearch size={14} /></button>
              )}
              {item.libraryMedia?.length > 0 && onMove && !trash && (
                <button type="button" aria-label="复制到文件夹" title="把任务结果复制到素材库中的其他文件夹（原结果留在生成历史）" className="task-card-action" onClick={stop(() => onMove(item))}><FolderInput size={14} /></button>
              )}
              {item.taskId && trash && onRestore && (
                <button type="button" aria-label="恢复任务" title="恢复任务" className="task-card-action hover:text-accent" onClick={stop(() => onRestore(item))}><ArchiveRestore size={14} /></button>
              )}
              {item.taskId && (
                <button type="button" aria-label={trash ? '彻底删除任务' : '删除任务'} title={trash ? '彻底删除' : '移到回收站'} className="task-card-action hover:border-danger/40 hover:text-danger" onClick={stop(() => onDelete(item))}><Trash2 size={14} /></button>
              )}
            </>
          )}
        </div>
      )}
    </article>
  )
})
