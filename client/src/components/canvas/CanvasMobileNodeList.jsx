import React, { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Crosshair,
  Eye,
  FileText,
  Film,
  Image as ImageIcon,
  LoaderCircle,
  Music,
  Play,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { isFailureTaskStatus, isGeneratingTaskStatus, taskStatusLabel } from '../../lib/taskStatus'
import { mediaKind } from '../../lib/canvasReferences'

const TYPE_FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'image', label: '图像' },
  { id: 'video', label: '视频' },
  { id: 'audio', label: '音频' },
  { id: 'asset', label: '素材' },
]

const STATUS_FILTERS = [
  { id: 'active', label: '进行中' },
  { id: 'finalized', label: '已定稿' },
  { id: 'done', label: '已完成' },
  { id: 'failed', label: '异常' },
]

const KIND_LABELS = { image: '图片', video: '视频', audio: '音频', text: '文本' }
const KIND_ICONS = { image: ImageIcon, video: Film, audio: Music, text: FileText }

function classifyNodeStatus(node, { deleted, trashed, unknown }) {
  const task = node?.task
  if (trashed) return { key: 'trashed', label: '在回收站', tone: 'warning' }
  if (deleted) return { key: 'deleted', label: '已删除', tone: 'danger' }
  if (task && isGeneratingTaskStatus(task.status)) {
    return { key: 'active', label: taskStatusLabel(task.status), tone: 'active' }
  }
  if (task && (task.status === 'unknown' || unknown)) {
    return { key: 'failed', label: '结果未知', tone: 'warning' }
  }
  if (task && isFailureTaskStatus(task.status)) {
    return { key: 'failed', label: '生成失败', tone: 'danger' }
  }
  if (node?.asset?.url) {
    return { key: 'done', label: node.type === 'asset' ? '素材就绪' : '已完成', tone: 'done' }
  }
  if (node?.type === 'text') {
    return { key: 'done', label: '文本节点', tone: 'neutral' }
  }
  return { key: 'idle', label: '待生成', tone: 'neutral' }
}

function matchesStatusFilter(filter, statusKey, finalized) {
  if (filter === 'all') return true
  if (filter === 'finalized') return finalized
  if (filter === 'failed') return statusKey === 'failed' || statusKey === 'deleted' || statusKey === 'trashed'
  return statusKey === filter
}

export default function CanvasMobileNodeList({
  nodes = [],
  shotNumbers = null,
  selectedIds = [],
  isUnknownResult = () => false,
  isDeleted = () => false,
  isTrashed = () => false,
  onOpenNode,
  onLocateNode,
  onPreviewNode,
  onAddNode,
  disabled = false,
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const enriched = useMemo(
    () =>
      (nodes || []).map(node => {
        const kind = mediaKind(node) || 'text'
        const deleted = Boolean(node?.asset && isDeleted(node.asset))
        const trashed = Boolean(deleted && isTrashed(node.asset))
        const unknown = Boolean(isUnknownResult(node))
        const status = classifyNodeStatus(node, { deleted, trashed, unknown })
        const finalized = node.finalized === true
        const candidates = Array.isArray(node.candidates) ? node.candidates : []
        const currentId = node.asset?.id ?? node.selectedCandidateId
        const currentIdx = currentId ? candidates.findIndex(item => item?.id === currentId) : -1
        const versionBadge =
          candidates.length > 1
            ? `v${currentIdx >= 0 ? currentIdx + 1 : candidates.length}/${candidates.length}`
            : candidates.length === 1 && node.type !== 'asset'
              ? 'v1'
              : ''
        const hasLiveMedia = Boolean(node.asset?.url && !deleted && ['image', 'video', 'audio'].includes(kind))
        const typeLabel = node.type === 'asset' ? `${KIND_LABELS[kind] || ''}素材`
          : node.type === 'text' ? '文本' : `${KIND_LABELS[node.type] || '节点'}生成`
        const searchHaystack = [
          node.title, node.text, node.asset?.name, typeLabel, status.label, finalized && '已定稿',
          (node.type === 'image' || kind === 'image') && '图像', node.type === 'image' && '图像生成',
        ].filter(Boolean).join('\n').toLowerCase()
        return {
          node,
          kind,
          deleted,
          trashed,
          status,
          finalized,
          versionBadge,
          hasLiveMedia,
          searchHaystack,
          typeLabel,
        }
      }),
    [nodes, isDeleted, isTrashed, isUnknownResult],
  )

  const typeCounts = useMemo(() => {
    const counts = { all: enriched.length, image: 0, video: 0, audio: 0, asset: 0 }
    for (const item of enriched) {
      if (item.node.type === 'asset') counts.asset += 1
      else if (counts[item.node.type] != null) counts[item.node.type] += 1
    }
    return counts
  }, [enriched])

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const filtered = useMemo(
    () =>
      enriched.filter(item => {
        if (typeFilter !== 'all' && item.node.type !== typeFilter) return false
        if (!matchesStatusFilter(statusFilter, item.status.key, item.finalized)) return false
        if (normalizedQuery && !item.searchHaystack.includes(normalizedQuery)) return false
        return true
      }),
    [enriched, typeFilter, statusFilter, normalizedQuery],
  )

  const hasActiveFilter = Boolean(normalizedQuery || typeFilter !== 'all' || statusFilter !== 'all')

  return (
    <section className="cv-mobile-node-list" data-testid="mobile-canvas-node-list" aria-label="画布节点列表">
      <div className="cv-mobile-list-filters">
        <div className="cv-mobile-list-search-wrap">
          <Search size={15} className="cv-mobile-list-search-icon" aria-hidden="true" />
          <input
            type="search"
            className="cv-mobile-list-search"
            data-testid="mobile-list-search"
            aria-label="搜索节点标题或提示词"
            placeholder="搜索节点、类型、状态或提示词"
            value={searchQuery}
            onChange={event => setSearchQuery(event.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="cv-mobile-list-search-clear"
              aria-label="清空搜索"
              onClick={() => setSearchQuery('')}
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="cv-mobile-filter-row" role="group" aria-label="按类型筛选节点">
          {TYPE_FILTERS.map(item => {
            const active = typeFilter === item.id
            const count = typeCounts[item.id] ?? 0
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                className={`cv-mobile-filter-chip ${active ? 'is-active' : ''}`}
                data-testid={`mobile-list-type-${item.id}`}
                onClick={() => setTypeFilter(item.id)}
              >
                <span>{item.label}</span>
                <span className="cv-mobile-filter-count">{count}</span>
              </button>
            )
          })}
        </div>
        <div className="cv-mobile-filter-row is-status" role="group" aria-label="按状态筛选节点">
          {STATUS_FILTERS.map(item => {
            const active = statusFilter === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                className={`cv-mobile-filter-chip is-status ${active ? 'is-active' : ''}`}
                data-testid={`mobile-list-status-${item.id}`}
                onClick={() => setStatusFilter(current => (current === item.id ? 'all' : item.id))}
              >
                {item.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="cv-mobile-list-scroll">
        {enriched.length === 0 ? (
          <div className="cv-mobile-list-empty">
            <p>当前画布还没有节点</p>
            {onAddNode && (
              <div className="cv-mobile-list-empty-actions">
                <button type="button" className="btn btn-primary btn-sm" disabled={disabled} onClick={() => onAddNode('image')}>
                  <ImageIcon size={15} aria-hidden="true" />
                  图像生成
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => onAddNode('video')}>
                  <Film size={15} aria-hidden="true" />
                  视频生成
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => onAddNode('audio')}>
                  <Music size={15} aria-hidden="true" />
                  音频生成
                </button>
              </div>
            )}
          </div>
        ) : filtered.length === 0 ? (
          <div className="cv-mobile-list-empty">
            <p>{normalizedQuery ? `未找到包含「${searchQuery.trim()}」的节点` : '当前筛选条件下没有匹配的节点'}</p>
            {hasActiveFilter && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSearchQuery('')
                  setTypeFilter('all')
                  setStatusFilter('all')
                }}
              >
                重置搜索与筛选
              </button>
            )}
          </div>
        ) : (
          <ul className="cv-mobile-list-cards">
            {filtered.map(({ node, kind, deleted, status, finalized, versionBadge, hasLiveMedia, typeLabel: typeBadge }) => {
              const Icon = KIND_ICONS[kind] || FileText
              const isSelected = selectedSet.has(node.id)
              const promptSummary =
                node.type === 'asset'
                  ? node.asset?.name && node.asset.name !== node.title
                    ? node.asset.name
                    : `${KIND_LABELS[kind] || '媒体'}素材节点`
                  : String(node.text || '').trim() || '暂无提示词，点击编辑与生成…'

              return (
                <li key={node.id}>
                  <article
                    className={`cv-mobile-node-card ${isSelected ? 'is-selected' : ''} ${finalized ? 'is-finalized' : ''}`}
                    data-testid={`mobile-node-card-${node.id}`}
                    data-node-type={node.type}
                  >
                    <button
                      type="button"
                      className="cv-mobile-node-card-main"
                      aria-label={`打开节点 ${node.title} 编辑与审片`}
                      onClick={() => onOpenNode?.(node.id)}
                    >
                      <span className={`cv-mobile-node-thumb is-kind-${kind}`} aria-hidden="true">
                        {hasLiveMedia && kind === 'image' ? (
                          <img src={node.asset.url} alt="" loading="lazy" draggable={false} />
                        ) : hasLiveMedia && kind === 'video' ? (
                          <>
                            <video src={node.asset.url} muted preload="metadata" playsInline />
                            <span className="cv-mobile-thumb-play">
                              <Play size={12} />
                            </span>
                          </>
                        ) : status.key === 'active' ? (
                          <LoaderCircle size={20} className="cv-spin cv-mobile-thumb-active" />
                        ) : status.key === 'failed' ? (
                          <AlertTriangle size={20} className="cv-mobile-thumb-danger" />
                        ) : deleted ? (
                          <Trash2 size={18} className="cv-mobile-thumb-muted" />
                        ) : (
                          <Icon size={20} />
                        )}
                      </span>

                      <span className="cv-mobile-node-info">
                        <span className="cv-mobile-node-head">
                          <strong className="cv-mobile-node-title">{shotNumbers?.has(node.id) && <span className="cv-shot-no">{shotNumbers.get(node.id)} ·</span>}{node.title || typeBadge}</strong>
                          {finalized && (
                            <span className="cv-mobile-badge is-finalized" title="已定稿">
                              <Check size={10} aria-hidden="true" />
                              定稿
                            </span>
                          )}
                          {versionBadge && <span className="cv-mobile-badge is-version">{versionBadge}</span>}
                        </span>

                        <span className="cv-mobile-node-meta">
                          <span className={`cv-mobile-badge is-type is-kind-${kind}`}>{typeBadge}</span>
                          <span className={`cv-mobile-badge is-status is-tone-${status.tone}`}>{status.label}</span>
                        </span>

                        <span className={`cv-mobile-node-summary ${!node.text && node.type !== 'asset' ? 'is-placeholder' : ''}`}>
                          {promptSummary}
                        </span>
                      </span>
                    </button>

                    <div className="cv-mobile-node-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        data-testid={`mobile-list-locate-${node.id}`}
                        aria-label={`定位 ${node.title} 到画布`}
                        onClick={() => onLocateNode?.(node.id)}
                      >
                        <Crosshair size={14} aria-hidden="true" />
                        定位到画布
                      </button>
                      {hasLiveMedia && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          aria-label={`预览 ${node.title}`}
                          onClick={() => onPreviewNode?.(node.id)}
                        >
                          <Eye size={14} aria-hidden="true" />
                          预览
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label={`编辑 ${node.title} 属性与参数`}
                        onClick={() => onOpenNode?.(node.id)}
                      >
                        <SlidersHorizontal size={14} aria-hidden="true" />
                        编辑与参数
                      </button>
                    </div>
                  </article>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
