import React, { useEffect, useRef } from 'react'
import { useListArrivals } from '../../lib/useArrivals.js'
import LibraryMore from './LibraryMore'
import LibraryThumbnail from './LibraryThumbnail'
// Local catalog and remote adapters share card geometry, selection and keyboard behavior.
import { AudioLines, Check, Film, Image as ImageIcon } from 'lucide-react'

function AlbumTypeBadge({ kind }) {
  if (kind === 'video') {
    return <span className="ul-album-kind is-video" aria-hidden="true"><Film size={11} /></span>
  }
  if (kind === 'audio') {
    return <span className="ul-album-kind is-audio" aria-hidden="true"><AudioLines size={11} /></span>
  }
  return <span className="ul-album-kind is-image" aria-hidden="true"><ImageIcon size={11} /></span>
}

export default function LibraryGrid({
  items,
  selectedKeys = new Set(),
  onToggle,
  onPreview,
  busy = false,
  isDisabled = () => false,
  metadata,
  badges,
  mediaSpec,
  tools,
  primaryActions = 1,
  itemClass,
  draggable = false,
  onItemDragStart,
  onItemDragEnd,
  mobileAlbum = false,
  selectionMode = false,
  children,
}) {
  const longPressRef = useRef({ timer: 0, fired: 0, x: 0, y: 0 })
  useEffect(() => () => globalThis.clearTimeout(longPressRef.current.timer), [])

  const bindAlbumTouch = item => ({
    onTouchStart: event => {
      const touch = event.touches?.[0]
      globalThis.clearTimeout(longPressRef.current.timer)
      if (event.touches.length !== 1 || busy || isDisabled(item)) return
      longPressRef.current = {
        timer: globalThis.setTimeout(() => {
          longPressRef.current.fired = Date.now()
          onToggle?.(item)
        }, 500),
        fired: 0,
        x: touch?.clientX || 0,
        y: touch?.clientY || 0,
      }
    },
    onTouchMove: event => {
      const touch = event.touches?.[0]
      if (!touch) return
      if (Math.hypot(touch.clientX - longPressRef.current.x, touch.clientY - longPressRef.current.y) > 10) {
        globalThis.clearTimeout(longPressRef.current.timer)
      }
    },
    onTouchEnd: () => {
      globalThis.clearTimeout(longPressRef.current.timer)
      if (longPressRef.current.fired) longPressRef.current.fired = Date.now()
    },
    onTouchCancel: () => {
      globalThis.clearTimeout(longPressRef.current.timer)
    },
  })

  const selecting = selectionMode || selectedKeys.size > 0

  const grid = React.useRef(null)
  useListArrivals(grid, items.map(item => item.key), ':scope > .ul-item')

  return (
    <div ref={grid} className={`ul-grid${mobileAlbum ? ' is-mobile-album' : ''}${mobileAlbum && selecting ? ' is-selecting' : ''}`}>
      {children}
      {items.map(item => {
        const spec = mediaSpec?.(item)
        const isSelected = selectedKeys.has(item.key)
        const disabled = busy || isDisabled(item)
        const canDrag = draggable && !disabled
        const extraClass = itemClass?.(item)
        const content = tools?.(item)
        const actions = React.Children.toArray(content?.type === React.Fragment ? content.props.children : content)

        if (mobileAlbum) {
          const handleMainClick = () => {
            if (longPressRef.current.fired && Date.now() - longPressRef.current.fired < 650) {
              longPressRef.current.fired = 0
              return
            }
            if (selecting) onToggle(item)
            else if (onPreview) onPreview(item)
            else onToggle(item)
          }
          return (
            <article
              className={`ul-item ul-album-item${isSelected ? ' is-selected' : ''}${extraClass ? ` ${extraClass}` : ''}`}
              key={item.key}
              data-media-id={item.media_id || undefined}
            >
              <button
                type="button"
                className="ul-card ul-album-card"
                disabled={disabled}
                aria-label={selecting ? `${isSelected ? '取消选择' : '选择'} ${item.asset.name}` : `预览素材 ${item.asset.name}`}
                aria-pressed={selecting ? isSelected : undefined}
                onContextMenu={event => event.preventDefault()}
                onClick={handleMainClick}
                {...bindAlbumTouch(item)}
              >
                <span className="ul-card-media ul-album-media">
                  <LibraryThumbnail asset={item.asset} thumbnail={item.thumbnail_url} />
                  <span className="ul-album-scrim" aria-hidden="true" />
                  <AlbumTypeBadge kind={item.asset.kind} />
                  {item.asset.kind !== 'image' && spec && (
                    <span className="ul-album-spec" data-testid="media-card-spec">{spec}</span>
                  )}
                </span>
              </button>
              <button
                type="button"
                className={`ul-album-select-btn${isSelected ? ' is-selected' : ''}`}
                disabled={disabled}
                aria-label={`选择素材 ${item.asset.name}`}
                aria-pressed={isSelected}
                onClick={event => { event.stopPropagation(); onToggle(item) }}
              >
                <span className="ul-album-select-dot" aria-hidden="true">
                  {isSelected && <Check size={12} strokeWidth={2.8} />}
                </span>
              </button>
              {actions.length > 0 && (
                <div className="ul-album-more-wrap">
                  <LibraryMore name={item.asset.name} editKey={item.key}>{actions}</LibraryMore>
                </div>
              )}
            </article>
          )
        }

        return (
          <article
            className={`ul-item${isSelected ? ' is-selected' : ''}${extraClass ? ` ${extraClass}` : ''}`}
            key={item.key}
            data-media-id={item.media_id || undefined}
            draggable={canDrag || undefined}
            onDragStart={canDrag && onItemDragStart ? e => onItemDragStart(e, item) : undefined}
            onDragEnd={canDrag && onItemDragEnd ? e => onItemDragEnd(e, item) : undefined}
          >
            <button
              className="ul-card"
              disabled={disabled}
              aria-label={`选择素材 ${item.asset.name}`}
              aria-pressed={isSelected}
              title={onPreview ? '单击选择 · 双击或 Enter 预览' : undefined}
              onClick={() => onToggle(item)}
              onDoubleClick={onPreview ? () => onPreview(item) : undefined}
              onKeyDown={onPreview ? e => { if (e.key === 'Enter') { e.preventDefault(); onPreview(item) } } : undefined}
            >
              <span className="ul-card-media">
                <LibraryThumbnail asset={item.asset} thumbnail={item.thumbnail_url} />
                {spec && <span className="ul-card-spec" data-testid="media-card-spec">{spec}</span>}
              </span>
              {isSelected && <i className="ul-check" aria-hidden="true"><Check size={14} /></i>}
              <strong title={item.asset.name}>{item.asset.name}</strong>
              {badges?.(item)}
            </button>
            <div className="ul-item-meta">
              {metadata?.(item)}
              <div className="ul-item-tools">
                {actions.slice(0, primaryActions)}
                {actions.length > primaryActions && (
                  <LibraryMore name={item.asset.name} editKey={item.key}>{actions.slice(primaryActions)}</LibraryMore>
                )}
              </div>
            </div>
          </article>
        )
      })}
    </div>
  )
}
