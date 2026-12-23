import React, { useCallback, useEffect, useRef, useState } from 'react'
import useGridWindow from '../../lib/useGridWindow'
import useViewportMode from '../../lib/useViewportMode'
import { useFreshResult, useListArrivals } from '../../lib/useArrivals.js'
import { ArchiveRestore, Ban, Check, FolderInput, FolderSearch, Heart, MoreHorizontal, Trash2 } from 'lucide-react'
import BottomSheet from '../ui/BottomSheet'
import { ACTIVE_STATUSES, STATUS, taskStatusInfo, formatTime, providerLabel, shortProviderLabel, taskTypeLabel, selectionToken, subtitleFormatLabel } from './taskModel.js'
import { TaskPreview, TaskTypeIcon } from './TaskPreview.jsx'
import { AudioTaskRow } from './AudioTaskRow.jsx'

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
  bindLongPress,
  trash,
  rowList = false,
  isActive = false,
  swipeOpen = false,
  swipeActions = false,
  onSwipeAction,
}) {
  const status = taskStatusInfo(item) || STATUS.pending
  const StatusIcon = status.icon
  // UI-W1-TASKS-20261203 (mobile #5): phone cards keep only the thumbnail and status badge; every
  // action (favorite, reveal, copy, restore, delete…) moves into the "…" sheet, also opened by long press.
  const collapseSecondary = Boolean(isMobile && onOpenMore)
  // MOB-M1-SHELL-20261203: the phone 「任务」 page lists tasks as rows (thumbnail + prompt + meta); actions stay in the sheet.
  const showDetails = detailed && (!collapseSecondary || rowList)
  // MOB-TASKS-B-20261203: phone rows show a 24px check circle at the left in selection mode, a 「失败」 label
  // with a short reason, and (swipeActions) 收藏 / 回收站 buttons revealed by a left swipe.
  const rowCheck = rowList && selectionMode
  const failed = item.status === 'failed'
  const active = ACTIVE_STATUSES.has(item.status)
  const freshResult = useFreshResult(active, item.status === 'succeeded')
  const failedReason = failed ? (item.resultUnknown ? (item.resultUnknownReason || '结果未知，可能已计费') : (item.error || '任务执行失败')) : ''
  const showSwipe = Boolean(rowList && swipeActions && item.taskId && !selectionMode)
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
      aria-description={rowList ? [`#${item.taskId}`, status.label, item.prompt].filter(Boolean).join('，') : undefined}
      aria-pressed={selectionMode ? checked : undefined}
      onClick={activate}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          activate()
        }
      }}
      {...(isMobile && bindLongPress ? bindLongPress(item) : {})}
      data-status={item.status}
      data-fresh-result={freshResult ? '' : undefined}
      data-row-list={rowList ? 'true' : undefined}
      data-swipe-open={showSwipe && swipeOpen ? 'true' : undefined}
      data-selecting={rowCheck ? 'true' : undefined}
      data-active={isActive ? 'true' : undefined}
      aria-current={isActive ? 'true' : undefined}
      data-result-unknown={item.resultUnknown ? 'true' : undefined}
      className={`task-gallery-card group relative flex min-w-0 flex-col overflow-hidden border text-left transition-colors ${checked ? 'task-gallery-card-selected' : 'border-line hover:border-white/25'}`}
    >
      {rowCheck && (
        <span
          className={`task-row-check ${checked ? 'is-checked' : ''}`}
          data-testid="task-row-check"
          aria-hidden="true"
        >
          {checked && <Check size={15} strokeWidth={2.6} />}
        </span>
      )}
      <div className="task-card-preview relative overflow-hidden bg-[var(--stage)]">
        <TaskPreview item={item} trash={trash} />
        {rowList && (
          <i
            className={`task-row-type-pip is-${item.type || 'image'}`}
            data-testid="task-row-type-pip"
            data-task-type={item.type || 'image'}
            aria-hidden="true"
          >
            <TaskTypeIcon type={item.type} size={11} />
          </i>
        )}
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
        {selectionMode && !rowList && (
          <span
            className={`task-selection-check absolute right-2 top-2 z-20 ${checked ? 'task-selection-check-active' : ''}`}
            title={checked ? '已选择' : '选择任务'}
          >
            {checked && <Check size={13} />}
          </span>
        )}
      </div>
      {showDetails && (
        <div className="task-card-details flex flex-1 flex-col border-t border-line px-3 py-2.5">
          <p className="line-clamp-2 min-h-10 break-words text-xs leading-5 text-fg-1">{item.prompt || '未填写提示词'}</p>
          {rowList && <div className="task-row-info">
            {active && (
              <span className="task-row-status is-active" data-testid="task-row-status">
                <StatusIcon size={13} className={status.spin ? 'animate-spin' : ''} aria-hidden="true" />
                <span>{status.label}{item.progress > 0 ? ` ${Math.min(100, item.progress)}%` : ''}</span>
              </span>
            )}
            {item.status === 'cancelled' && (
              <span className="task-row-status is-muted" data-testid="task-row-status">已取消</span>
            )}
            {failed && (
              <span className={`task-row-failed ${item.resultUnknown ? 'is-unknown' : ''}`} data-testid="task-row-failed" title={failedReason}>
                <strong>{item.resultUnknown ? '结果未知' : '失败'}</strong>
                <span className="task-row-failed-reason">{failedReason}</span>
              </span>
            )}
            {item.status === 'succeeded' && (
              trash || item.resultDeleted
                ? <span className="task-row-status is-muted">{trash ? '结果在回收站' : '结果已删除'}</span>
                : <span className="task-row-status is-complete">
                    <StatusIcon size={13} aria-hidden="true" />
                    {taskTypeLabel(item.type)}已完成
                    {item.images?.length > 1 ? ` · ${item.images.length} 张` : ''}
                  </span>
            )}
          </div>}
          {item.favoriteGroups?.length > 0 && (
            <div className={`flex min-w-0 gap-1 overflow-hidden ${rowList ? '' : 'mt-2'}`}>
              {item.favoriteGroups.slice(0, 2).map(group => (
                <span key={group.id} className="favorite-group-pill" data-color={group.color}>{group.name}</span>
              ))}
              {item.favoriteGroups.length > 2 && <span className="favorite-group-pill">+{item.favoriteGroups.length - 2}</span>}
            </div>
          )}
          <div className="task-card-meta mt-auto flex min-w-0 items-center gap-2 pt-2 font-mono text-xs text-fg-3">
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
                className="shrink-0 rounded-full border border-line-strong bg-white/8 px-1.5 py-px font-mono text-[11px] leading-4 text-fg-2"
              >
                {subtitleFormatLabel(item)}
              </span>
            )}
            {item.createdAt && <time className="ml-auto shrink-0">{formatTime(item.createdAt)}</time>}
          </div>
        </div>
      )}
      {showSwipe && (
        <div className="task-row-swipe-actions" data-testid="task-row-swipe-actions" aria-hidden={swipeOpen ? undefined : 'true'}>
          {trash ? (
            <>
              <button type="button" tabIndex={swipeOpen ? 0 : -1} className="task-row-swipe-btn" data-testid="task-row-swipe-restore" onClick={event => { event.stopPropagation(); onSwipeAction?.('restore', item) }}>
                <ArchiveRestore size={17} aria-hidden="true" /><span>恢复</span>
              </button>
              <button type="button" tabIndex={swipeOpen ? 0 : -1} className="task-row-swipe-btn is-danger" data-testid="task-row-swipe-delete" onClick={event => { event.stopPropagation(); onSwipeAction?.('delete', item) }}>
                <Trash2 size={17} aria-hidden="true" /><span>彻底删除</span>
              </button>
            </>
          ) : (
            <>
              <button type="button" tabIndex={swipeOpen ? 0 : -1} className="task-row-swipe-btn" data-testid="task-row-swipe-favorite" onClick={event => { event.stopPropagation(); onSwipeAction?.('favorite', item) }}>
                <Heart size={17} aria-hidden="true" fill={item.favorite ? 'currentColor' : 'none'} /><span>{item.favorite ? '取消收藏' : '收藏'}</span>
              </button>
              <button type="button" tabIndex={swipeOpen ? 0 : -1} className="task-row-swipe-btn is-danger" data-testid="task-row-swipe-trash" onClick={event => { event.stopPropagation(); onSwipeAction?.('delete', item) }}>
                <Trash2 size={17} aria-hidden="true" /><span>回收站</span>
              </button>
            </>
          )}
        </div>
      )}
      {!selectionMode && collapseSecondary && item.taskId && (
        <button
          type="button"
          aria-label="更多操作"
          aria-haspopup="dialog"
          title={swipeActions ? '更多操作' : '更多操作（也可长按卡片）'}
          data-testid="task-card-more"
          onClick={event => { event.stopPropagation(); onOpenMore(item) }}
          className="task-card-more-fab"
        >
          <MoreHorizontal size={16} />
          {item.favorite && <Heart size={9} fill="currentColor" className="task-card-more-fav" aria-hidden="true" />}
        </button>
      )}
      {!selectionMode && !collapseSecondary && (
        <div className={`task-card-actions absolute right-2 top-2 z-20 flex items-center gap-1 ${item.favorite ? 'task-card-actions-pinned' : ''}`}>
          {item.taskId && ACTIVE_STATUSES.has(item.status) && item.status !== 'cancel_requested' && !trash && (
            <button
              type="button"
              aria-label="取消任务"
              title="取消任务"
              onClick={event => { event.stopPropagation(); onCancel(item) }}
              className="task-card-action hover:text-warning"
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
          {!collapseSecondary && item.libraryMedia?.length > 0 && onReveal && !trash && (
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
          {!collapseSecondary && item.libraryMedia?.length > 0 && onMove && !trash && (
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
              className="task-card-action hover:text-accent"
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
              className="task-card-action hover:border-danger/40 hover:text-danger"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      )}
    </article>
  )
})

const LONG_PRESS_MS = 520
const SWIPE_OPEN_PX = 152
const SWIPE_DECIDE_PX = 12
const SWIPE_COMMIT_PX = 56

export const TaskCardList = React.memo(function TaskCardList({ items, loading, detailed, selectedKeys, rowLayout = false, compactTouch = false, activeKey = null, onLongPressSelect = null, swipeActions = false, quickTrash = false, ...props }) {
  // MOB-M3-TABLET-20261203: compactTouch = the tablet task page's 340px list column (phone row cards and
  // the long-press "…" sheet); activeKey marks the task shown in the detail pane beside it.
  // MOB-TASKS-B-20261203: on the 任务 page (onLongPressSelect) a long press enters selection with that row
  // checked instead of opening the "…" sheet; swipeActions lets a left swipe reveal 收藏 / 回收站 on a row;
  // quickTrash marks 「移到回收站」 as immediate (undo toast) in the "…" sheet.
  const viewport = useViewportMode()
  const isMobile = viewport.isMobile || compactTouch
  const [moreItem, setMoreItem] = useState(null)
  const [swipedKey, setSwipedKey] = useState(null)
  const swipedKeyRef = useRef(null)
  swipedKeyRef.current = swipedKey
  const openMore = useCallback(item => setMoreItem(item), [])
  const closeMore = useCallback(() => setMoreItem(null), [])
  useEffect(() => {
    if (!isMobile || props.selectionMode) setMoreItem(null)
    if (props.selectionMode) setSwipedKey(null)
  }, [isMobile, props.selectionMode])
  // Long press (touch) or the context-menu gesture opens the same "…" sheet (or enters selection on the
  // 任务 page); the click that ends a long press or a swipe is swallowed so the detail does not open underneath.
  const pressRef = useRef({ timer: 0, fired: 0, x: 0, y: 0, axis: '', dx: 0, el: null })
  const selectionMode = props.selectionMode
  const selectionModeRef = useRef(selectionMode)
  selectionModeRef.current = selectionMode
  const longPressSelectRef = useRef(onLongPressSelect)
  longPressSelectRef.current = onLongPressSelect
  const bindLongPress = useCallback(item => {
    const clear = () => { globalThis.clearTimeout(pressRef.current.timer); pressRef.current.timer = 0 }
    const longPress = () => {
      pressRef.current.fired = Date.now()
      // the click ending a long press may land on a neighbouring row if the layout moved: swallow it list-wide
      pressRef.current.firedKey = '*'
      if (longPressSelectRef.current) longPressSelectRef.current(item)
      else if (!selectionModeRef.current) setMoreItem(item)
    }
    const canSwipe = () => swipeActions && !selectionModeRef.current && Boolean(item.taskId)
    const resetDrag = () => {
      const el = pressRef.current.el
      if (el) { el.style.removeProperty('--row-swipe-x'); el.removeAttribute('data-swiping') }
      pressRef.current.el = null
    }
    return {
      onContextMenu: event => {
        event.preventDefault()
        clear()
        if (pressRef.current.axis === 'h') return
        if (selectionModeRef.current && !longPressSelectRef.current) return
        if (!pressRef.current.fired) longPress()
      },
      onTouchStart: event => {
        const touch = event.touches?.[0]
        clear()
        resetDrag()
        const startOpen = swipedKeyRef.current === item.key
        pressRef.current = {
          timer: (selectionModeRef.current && !longPressSelectRef.current) ? 0 : globalThis.setTimeout(longPress, LONG_PRESS_MS),
          fired: 0, x: touch?.clientX || 0, y: touch?.clientY || 0, axis: '', dx: 0, el: null, startOpen,
        }
      },
      onTouchMove: event => {
        const touch = event.touches?.[0]
        if (!touch) return
        const dx = touch.clientX - pressRef.current.x
        const dy = touch.clientY - pressRef.current.y
        if (Math.hypot(dx, dy) > 10) clear()
        if (!pressRef.current.axis && Math.max(Math.abs(dx), Math.abs(dy)) > SWIPE_DECIDE_PX) {
          pressRef.current.axis = canSwipe() && Math.abs(dx) > Math.abs(dy) * 1.3 ? 'h' : 'v'
        }
        if (pressRef.current.axis !== 'h') return
        const base = pressRef.current.startOpen ? -SWIPE_OPEN_PX : 0
        const offset = Math.max(-SWIPE_OPEN_PX - 24, Math.min(0, base + dx))
        pressRef.current.dx = dx
        const el = event.currentTarget
        pressRef.current.el = el
        el.setAttribute('data-swiping', 'true')
        el.style.setProperty('--row-swipe-x', `${offset}px`)
      },
      onTouchEnd: () => {
        clear()
        if (pressRef.current.axis !== 'h') return
        const { dx, startOpen } = pressRef.current
        resetDrag()
        pressRef.current.fired = Date.now()
        pressRef.current.firedKey = item.key
        const open = startOpen ? dx > -SWIPE_COMMIT_PX && dx < SWIPE_COMMIT_PX ? true : dx < 0 : dx < -SWIPE_COMMIT_PX
        setSwipedKey(open ? item.key : null)
      },
      onTouchCancel: () => { clear(); resetDrag() },
      onClickCapture: event => {
        // Only the click that ends this long press / swipe is swallowed (it follows within a moment);
        // the swipe's own 收藏 / 回收站 buttons are never blocked.
        const firedAt = pressRef.current.fired
        pressRef.current.fired = 0
        if (event.target.closest?.('.task-row-swipe-actions')) return
        if (firedAt && (pressRef.current.firedKey === '*' || pressRef.current.firedKey === item.key) && Date.now() - firedAt < 800) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
        // A tap anywhere while a row is swiped open just closes it (its own action buttons still work).
        if (swipedKeyRef.current && !event.target.closest?.('.task-row-swipe-actions')) {
          event.preventDefault()
          event.stopPropagation()
          setSwipedKey(null)
        }
      },
    }
  }, [swipeActions])
  const runSwipe = useCallback((action, item) => {
    setSwipedKey(null)
    if (action === 'favorite') props.onFavorite?.(item)
    else if (action === 'restore') props.onRestore?.(item)
    else if (action === 'delete') props.onDelete?.(item)
  }, [props.onDelete, props.onFavorite, props.onRestore])
  useEffect(() => () => globalThis.clearTimeout(pressRef.current.timer), [])
  const window = useGridWindow(items.length)
  useListArrivals(window.ref, items.map(item => item.key), ':scope > [data-window-card]')
  const indices=Array.from({length:Math.max(0,window.end-window.start)},(_,i)=>i+window.start)
  if(window.pinned)for(const index of [window.pinned.index-1,window.pinned.index,window.pinned.index+1])if(index>=0&&index<items.length&&!indices.includes(index))indices.push(index)
  indices.sort((a,b)=>a-b)
  const runMore = action => () => { const target = moreItem; closeMore(); action(target) }
  return (
    <>
      <div className={`task-gallery-grid ${rowLayout ? 'is-row-layout' : ''}`} data-layout={rowLayout ? 'rows' : undefined} ref={window.ref} style={{position:"relative",paddingTop:window.padTop,paddingBottom:window.padBottom}}>
        {loading && items.length === 0 && Array.from({ length: 8 }, (_, index) => (
          <div key={`skeleton-${index}`} className="task-card-skeleton" aria-hidden="true">
            <div className="task-card-skeleton-media" />
            {detailed && !rowLayout && <div className="task-card-skeleton-lines"><span /><span /></div>}
          </div>
        ))}
        {indices.map(index => {const item=items[index];const Card=rowLayout&&item.type==='audio'?AudioTaskRow:TaskCard;return (
          <Card
            windowIndex={index}
            windowStyle={window.pinned&&(index<window.start||index>=window.end)?{position:"absolute",top:Math.floor(index/window.pinned.columns)*window.pinned.stride,left:(index%window.pinned.columns)*(window.pinned.width+window.pinned.gap),width:window.pinned.width}:undefined}
            key={item.key}
            item={item}
            detailed={detailed}
            isMobile={isMobile}
            isActive={Boolean(activeKey) && activeKey === item.key}
            swipeActions={swipeActions}
            swipeOpen={swipedKey === item.key}
            onSwipeAction={runSwipe}
            onOpenMore={openMore}
            bindLongPress={isMobile ? bindLongPress : undefined}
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
              {moreItem.taskId && ACTIVE_STATUSES.has(moreItem.status) && moreItem.status !== 'cancel_requested' && !props.trash && props.onCancel && (
                <button type="button" className="task-card-more-option" onClick={runMore(props.onCancel)}>
                  <Ban size={18} aria-hidden="true" />
                  <span><strong>取消任务</strong><small>已开始的上游请求可能仍会完成并计费</small></span>
                </button>
              )}
              {moreItem.taskId && !props.trash && props.onFavorite && (
                <button type="button" className="task-card-more-option" data-testid="task-card-more-favorite" onClick={runMore(props.onFavorite)}>
                  <Heart size={18} aria-hidden="true" fill={moreItem.favorite ? 'currentColor' : 'none'} className={moreItem.favorite ? 'text-[#ff5c7c]' : ''} />
                  <span><strong>{moreItem.favorite ? '取消收藏' : '收藏'}</strong><small>{moreItem.favorite ? '从收藏中移除这项任务' : '加入收藏，便于在「收藏」中找到'}</small></span>
                </button>
              )}
              {moreItem.libraryMedia?.length > 0 && props.onReveal && !props.trash && (
                <button type="button" className="task-card-more-option" onClick={runMore(props.onReveal)}>
                  <FolderSearch size={18} aria-hidden="true" />
                  <span>
                    <strong>在素材库中显示</strong>
                    <small>定位这项任务在素材库中的结果</small>
                  </span>
                </button>
              )}
              {moreItem.libraryMedia?.length > 0 && props.onMove && !props.trash && (
                <button type="button" className="task-card-more-option" onClick={runMore(props.onMove)}>
                  <FolderInput size={18} aria-hidden="true" />
                  <span>
                    <strong>复制到文件夹</strong>
                    <small>复制结果到其他文件夹，原结果保留在生成历史</small>
                  </span>
                </button>
              )}
              {moreItem.taskId && props.trash && props.onRestore && (
                <button type="button" className="task-card-more-option" data-testid="task-card-more-restore" onClick={runMore(props.onRestore)}>
                  <ArchiveRestore size={18} aria-hidden="true" />
                  <span><strong>恢复任务</strong><small>生成历史中的结果随任务一起恢复</small></span>
                </button>
              )}
              {moreItem.taskId && props.onDelete && (
                <button type="button" className="task-card-more-option is-danger" data-testid="task-card-more-delete" onClick={runMore(props.onDelete)}>
                  <Trash2 size={18} aria-hidden="true" />
                  <span>
                    <strong>{props.trash ? '彻底删除…' : quickTrash ? '移到回收站' : '移到回收站…'}</strong>
                    <small>{props.trash ? '删除前会列出受影响的画布与素材，需再次确认' : quickTrash ? '立即移入，可在提示中撤销或在回收站恢复' : '需再次确认；可在回收站恢复'}</small>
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
