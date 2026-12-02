import React, { useCallback, useEffect, useState } from 'react'
import useGridWindow from '../../lib/useGridWindow'
import useViewportMode from '../../lib/useViewportMode'
import { ArchiveRestore, Ban, Check, FolderInput, FolderSearch, Heart, MoreHorizontal, Trash2 } from 'lucide-react'
import BottomSheet from '../ui/BottomSheet'
import { ACTIVE_STATUSES, STATUS, taskStatusInfo, formatTime, providerLabel, shortProviderLabel, taskTypeLabel, selectionToken, subtitleFormatLabel } from './taskModel.js'
import { TaskPreview, TaskTypeIcon } from './TaskPreview.jsx'

export const TaskCard = React.memo(function TaskCard({
  item,
  windowIndex,
  windowStyle,
  detailed,
  showTypeBadge = false,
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
  trash,
}) {
  const status = taskStatusInfo(item) || STATUS.pending
  const StatusIcon = status.icon
  const hasSecondaryActions = Boolean(item.libraryMedia?.length > 0 && (onReveal || onMove))
  const collapseSecondary = Boolean(isMobile && hasSecondaryActions && onOpenMore)
  const activate = () => {
    if (selectionMode) {
      onToggleSelection(selectionTokenValue)
      return
    }
    onOpen(item)
  }
  return (
    <article style={{contentVisibility:"visible",...windowStyle}} data-window-card={windowIndex}
      role="button"
      tabIndex={0}
      data-testid="task-gallery-card"
      data-task-type={item.type || 'image'}
      aria-label={selectionMode
        ? `${checked ? '取消选择' : '选择'}${taskTypeLabel(item.type)}任务`
        : `打开${taskTypeLabel(item.type)}任务`}
      aria-pressed={selectionMode ? checked : undefined}
      onClick={activate}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          activate()
        }
      }}
      data-status={item.status}
      data-result-unknown={item.resultUnknown ? 'true' : undefined}
      className={`task-gallery-card group relative flex min-w-0 flex-col overflow-hidden border text-left transition-colors ${checked ? 'task-gallery-card-selected' : 'border-white/10 hover:border-white/25'}`}
    >
      <div className="task-card-preview relative overflow-hidden bg-[#050708]">
        <TaskPreview item={item} trash={trash} />
        {(showTypeBadge || item.status !== 'succeeded') && (
          <div className="absolute left-2 top-2 z-20 flex items-center gap-1.5">
            {showTypeBadge && (
              <span
                className={`task-type-badge task-type-badge-${item.type || 'image'}`}
                data-testid="task-card-type-badge"
                data-task-type={item.type || 'image'}
              >
                <TaskTypeIcon type={item.type} size={11} />
                {taskTypeLabel(item.type)}
              </span>
            )}
            {item.status !== 'succeeded' && (
              <span className={`status-pill min-h-6 px-2 text-xs ${status.tone}`}>
                <StatusIcon size={11} className={status.spin ? 'animate-spin' : ''} />
                {status.label}
              </span>
            )}
          </div>
        )}
        {selectionMode && (
          <span
            className={`task-selection-check absolute right-2 top-2 z-20 ${checked ? 'task-selection-check-active' : ''}`}
            title={checked ? '已选择' : '选择任务'}
          >
            {checked && <Check size={13} />}
          </span>
        )}
      </div>
      {detailed && (
        <div className="task-card-details flex flex-1 flex-col border-t border-white/8 px-3 py-2.5">
          <p className="line-clamp-2 min-h-10 break-words text-xs leading-5 text-nexus-text-light">{item.prompt || '未填写提示词'}</p>
          {item.favoriteGroups?.length > 0 && (
            <div className="mt-2 flex min-w-0 gap-1 overflow-hidden">
              {item.favoriteGroups.slice(0, 2).map(group => (
                <span key={group.id} className="favorite-group-pill" data-color={group.color}>{group.name}</span>
              ))}
              {item.favoriteGroups.length > 2 && <span className="favorite-group-pill">+{item.favoriteGroups.length - 2}</span>}
            </div>
          )}
          <div className="task-card-meta mt-auto flex min-w-0 items-center gap-2 pt-2 font-mono text-xs text-nexus-muted">
            <span className="shrink-0">#{item.taskId}</span>
            {item.provider && (
              <span className="task-card-provider truncate" title={providerLabel(item.provider)}>
                {isMobile ? shortProviderLabel(item.provider) : providerLabel(item.provider)}
              </span>
            )}
            {item.type === 'audio' && item.subtitleUrl && !item.resultDeleted && (
              <span
                data-testid="task-card-subtitle-badge"
                title={`包含 ${subtitleFormatLabel(item)} 字幕`}
                className="shrink-0 rounded-full border border-white/18 bg-white/8 px-1.5 py-px font-mono text-[10px] leading-4 text-[#e4e4e7]"
              >
                {subtitleFormatLabel(item)}
              </span>
            )}
            {item.createdAt && <time className="ml-auto shrink-0">{formatTime(item.createdAt)}</time>}
          </div>
        </div>
      )}
      {!selectionMode && (
        <div className={`task-card-actions absolute right-2 top-2 z-20 flex items-center gap-1 ${item.favorite ? 'task-card-actions-pinned' : ''}`}>
          {item.taskId && ACTIVE_STATUSES.has(item.status) && item.status !== 'cancel_requested' && !trash && (
            <button
              type="button"
              aria-label="取消任务"
              title="取消任务"
              onClick={event => { event.stopPropagation(); onCancel(item) }}
              className="task-card-action hover:text-nexus-amber"
            >
              <Ban size={14} />
            </button>
          )}
          {item.taskId && !trash && (
            <button
              type="button"
              aria-label={item.favorite ? '取消收藏任务' : '收藏任务'}
              title={item.favorite ? '取消收藏' : '收藏'}
              onClick={event => { event.stopPropagation(); onFavorite(item) }}
              className={`task-card-action ${item.favorite ? 'task-card-favorite-active text-[#ff5c7c]' : ''}`}
            >
              <Heart size={14} fill={item.favorite ? 'currentColor' : 'none'} />
            </button>
          )}
          {!collapseSecondary && item.libraryMedia?.length > 0 && onReveal && (
            <button
              type="button"
              aria-label="在素材库中显示"
              title="在素材库中定位这项任务的结果"
              onClick={event => { event.stopPropagation(); onReveal(item) }}
              className="task-card-action"
            >
              <FolderSearch size={14} />
            </button>
          )}
          {!collapseSecondary && item.libraryMedia?.length > 0 && onMove && (
            <button
              type="button"
              aria-label="复制到文件夹"
              title="把任务结果复制到素材库中的其他文件夹（原结果留在生成历史，随任务删除；复制出的不受影响）"
              onClick={event => { event.stopPropagation(); onMove(item) }}
              className="task-card-action"
            >
              <FolderInput size={14} />
            </button>
          )}
          {item.taskId && trash && onRestore && (
            <button
              type="button"
              aria-label="恢复任务"
              title="恢复任务"
              onClick={event => { event.stopPropagation(); onRestore(item) }}
              className="task-card-action hover:text-nexus-green"
            >
              <ArchiveRestore size={14} />
            </button>
          )}
          {item.taskId && (
            <button
              type="button"
              aria-label={trash ? '彻底删除任务' : '删除任务'}
              title={trash ? '彻底删除' : '移到回收站'}
              onClick={event => { event.stopPropagation(); onDelete(item) }}
              className="task-card-action hover:border-nexus-red/40 hover:text-nexus-red"
            >
              <Trash2 size={14} />
            </button>
          )}
          {collapseSecondary && (
            <button
              type="button"
              aria-label="更多操作"
              aria-haspopup="dialog"
              title="更多操作"
              data-testid="task-card-more"
              onClick={event => { event.stopPropagation(); onOpenMore(item) }}
              className="task-card-action task-card-action-more"
            >
              <MoreHorizontal size={15} />
            </button>
          )}
        </div>
      )}
    </article>
  )
})

export const TaskCardList = React.memo(function TaskCardList({ items, loading, detailed, selectedKeys, ...props }) {
  const { isMobile } = useViewportMode()
  const [moreItem, setMoreItem] = useState(null)
  const openMore = useCallback(item => setMoreItem(item), [])
  const closeMore = useCallback(() => setMoreItem(null), [])
  useEffect(() => {
    if (!isMobile || props.selectionMode) setMoreItem(null)
  }, [isMobile, props.selectionMode])
  const window = useGridWindow(items.length)
  const indices=Array.from({length:Math.max(0,window.end-window.start)},(_,i)=>i+window.start)
  if(window.pinned)for(const index of [window.pinned.index-1,window.pinned.index,window.pinned.index+1])if(index>=0&&index<items.length&&!indices.includes(index))indices.push(index)
  indices.sort((a,b)=>a-b)
  return (
    <>
      <div className="task-gallery-grid" ref={window.ref} style={{position:"relative",paddingTop:window.padTop,paddingBottom:window.padBottom}}>
        {loading && items.length === 0 && Array.from({ length: 8 }, (_, index) => (
          <div key={`skeleton-${index}`} className="task-card-skeleton" aria-hidden="true">
            <div className="task-card-skeleton-media" />
            {detailed && <div className="task-card-skeleton-lines"><span /><span /></div>}
          </div>
        ))}
        {indices.map(index => {const item=items[index];return (
          <TaskCard
            windowIndex={index}
            windowStyle={window.pinned&&(index<window.start||index>=window.end)?{position:"absolute",top:Math.floor(index/window.pinned.columns)*window.pinned.stride,left:(index%window.pinned.columns)*(window.pinned.width+window.pinned.gap),width:window.pinned.width}:undefined}
            key={item.key}
            item={item}
            detailed={detailed}
            isMobile={isMobile}
            onOpenMore={openMore}
            checked={selectedKeys.has(selectionToken(item))}
            selectionTokenValue={selectionToken(item)}
            {...props}
          />
        )})}
      </div>
      {isMobile && (
        <BottomSheet
          open={Boolean(moreItem)}
          onClose={closeMore}
          title={moreItem ? `任务 #${moreItem.taskId}` : '更多操作'}
          subtitle={moreItem?.prompt ? moreItem.prompt.slice(0, 60) : undefined}
          height="auto"
          className="task-card-more-sheet"
          testId="task-card-more-sheet"
        >
          {moreItem && (
            <div className="task-card-more-actions">
              {moreItem.libraryMedia?.length > 0 && props.onReveal && (
                <button
                  type="button"
                  className="task-card-more-option"
                  onClick={() => {
                    const target = moreItem
                    closeMore()
                    props.onReveal(target)
                  }}
                >
                  <FolderSearch size={18} aria-hidden="true" />
                  <span>
                    <strong>在素材库中显示</strong>
                    <small>定位这项任务在素材库中的结果</small>
                  </span>
                </button>
              )}
              {moreItem.libraryMedia?.length > 0 && props.onMove && (
                <button
                  type="button"
                  className="task-card-more-option"
                  onClick={() => {
                    const target = moreItem
                    closeMore()
                    props.onMove(target)
                  }}
                >
                  <FolderInput size={18} aria-hidden="true" />
                  <span>
                    <strong>复制到文件夹</strong>
                    <small>复制结果到其他文件夹，原结果保留在生成历史</small>
                  </span>
                </button>
              )}
            </div>
          )}
        </BottomSheet>
      )}
    </>
  )
})
