import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { AnimatePresence, motion } from 'framer-motion'
import { FolderInput, AlertTriangle, ArchiveRestore, Check, CheckCheck, ChevronDown, ChevronRight, Columns3, Download, Filter, FolderHeart, FolderPlus, Heart, Image as ImageIcon, LoaderCircle, LayoutGrid, ListChecks, MoreHorizontal, Pencil, RefreshCw, Search, SortDesc, Trash2, X } from 'lucide-react'
import IconButton from './ui/IconButton'
import useSlidingIndicator from './ui/slidingIndicator.js'
import { useWorkspaceState } from '../lib/useWorkspaceState'
import { ACTIVE_STATUSES, TASK_PAGE_SIZE, STATUS_BATCH_SIZE, STATUS_POLL_DELAY, sameValue, mergeTaskStatus, DEFAULT_GALLERY_PREFERENCES, CARD_SIZE_OPTIONS, CARD_DETAIL_OPTIONS, SORT_OPTIONS, DEFAULT_TASK_FILTERS, STATUS_FILTER_OPTIONS, DATE_FILTER_OPTIONS, GROUP_COLORS, EMPTY_NAVIGATION, providerLabel, createdAfterForRange, serverItem, revealTarget, taskTypeLabel, needsRetryConfirmation, selectionToken } from './gallery/taskModel.js'
import { TaskTypeIcon } from './gallery/TaskPreview.jsx'
import { TaskEmptyArt } from './art/ShellEmptyArt'
import { TaskCardList } from './gallery/TaskCards.jsx'
import { TaskCompareModal, TaskDetailModal } from './gallery/TaskModals.jsx'
import ConfirmDialog from './ui/ConfirmDialog'
import askConfirm from './ui/askConfirm'
import TaskDeletePlan from './gallery/TaskDeletePlan'
import { previewTaskDelete, announceMediaStatusChange } from './gallery/taskDeletePreview.js'
import { takeTaskCenterFocus } from '../lib/taskCenterLink.js'
import ToolAssetLibrary from './library/ToolAssetLibrary'
import MoveToFolderDialog from './library/MoveToFolderDialog.jsx'
import EmptyTrashButton from './gallery/EmptyTrashButton.jsx'
import TaskToast from './gallery/TaskToast.jsx'
import { ChipGroup } from './gallery/TaskFilterChips.jsx'
import TaskTypeTabs from './gallery/TaskTypeTabs.jsx'
import './gallery/taskCenter.css'
import { collectMedia, listMediaFolders, systemFolderId } from './gallery/taskLibrary.js'
import { notifyLibraryChanged } from '../lib/librarySync.js'
import useViewportMode from '../lib/useViewportMode'
import BottomSheet from './ui/BottomSheet'
import MobileHeaderSlot, { MOBILE_HEADER_SLOT_EVENT, MOBILE_HEADER_SLOT_ID } from './mobile/MobileHeaderSlot.jsx'
import './gallery/taskMobile.css'

function useHeaderSlotReady(active) {
  const [ready, setReady] = useState(() =>
    Boolean(active && typeof document !== 'undefined' && document.getElementById(MOBILE_HEADER_SLOT_ID))
  )
  useEffect(() => {
    if (!active || typeof document === 'undefined') {
      setReady(false)
      return undefined
    }
    const sync = () => setReady(Boolean(document.getElementById(MOBILE_HEADER_SLOT_ID)))
    sync()
    window.addEventListener(MOBILE_HEADER_SLOT_EVENT, sync)
    return () => window.removeEventListener(MOBILE_HEADER_SLOT_EVENT, sync)
  }, [active])
  return ready
}

// MOB-M3-TABLET-20261203: on the tablet task page the gallery (toolbar + list) becomes the 340px left
// column of a 列表 + 详情 split; on every other layout this renders its children unchanged.
function SplitListColumn({ split, children }) {
  if (!split) return <>{children}</>
  return <div className="task-split-list" data-testid="task-split-list">{children}</div>
}

function useLiveCallback(callback) {
  const ref = useRef(callback)
  ref.current = callback
  return useCallback((...args) => ref.current(...args), [])
}

function TaskGallery({
  mode,
  showTypeBadge = false,
  allowTrash = false,
  compactMobile = false,
  refreshToken,
  onReuseTask,
  typeTab = null,
  onTypeTabChange,
  initialView = 'all',
  mobilePage = false,
  globalActiveCount,
  onUseAsReference = null,
  onDecompose = null,
}) {
  const viewport = useViewportMode()
  // MOB-M3-TABLET-20261203: the tablet 「任务」 page uses the phone page's touch toolbar / sheets in its
  // 340px list column, with the detail docked on the right instead of a modal.
  const isTabletSplit = Boolean(viewport.isTablet && mobilePage)
  const isMobile = viewport.isMobile || isTabletSplit
  // UI-W1-TASKS-20261203 (I-14): restore / delete feedback toast; pending task to open after "查看".
  const [toast, setToast] = useState(null)
  const slideViews = useSlidingIndicator()
  const dismissToast = useCallback(() => setToast(null), [])
  const pendingOpenRef = useRef(null)
  const isCompactMobile = Boolean(isMobile && compactMobile)
  // MOB-M1-SHELL-20261203: phone 「任务」 tab page — one row of status chips (type moves into a 「类型」 chip
  // with a sheet) and a row list of tasks.
  const isMobilePage = Boolean(isCompactMobile && mobilePage)
  const useHeaderSlot = Boolean(viewport.isMobile && isMobilePage)
  const headerSlotReady = useHeaderSlotReady(useHeaderSlot)
  const [typeSheetOpen, setTypeSheetOpen] = useState(false)
  const [bulkMoreOpen, setBulkMoreOpen] = useState(false)
  const typeTabs = typeTab ? <TaskTypeTabs active={typeTab} onChange={value => { setTypeSheetOpen(false); onTypeTabChange?.(value) }} chips={isCompactMobile} /> : null
  const [compactSearchOpen, setCompactSearchOpen] = useState(false)
  const compactSearchInputRef = useRef(null)
  const [tasks, setTasks] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadedScopeKey, setLoadedScopeKey] = useState('')
  const [error, setError] = useState('')
  const [view, setView] = useState(() => (['all', 'favorite', 'active', 'trash', 'failed'].includes(initialView) ? initialView : 'all'))
  // MOB-TASKS-B-20261203: on the phone 任务 page 「失败」 is a view of its own (mutually exclusive with 回收站 and
  // the other chips), not a status filter that leaks into other views. Elsewhere it falls back to 全部.
  const effectiveView = (!allowTrash && view === 'trash') || (view === 'failed' && !isMobilePage) ? 'all' : view
  const failedView = effectiveView === 'failed'
  const currentScopeKey = `${mode}:${effectiveView}`
  useEffect(() => {
    if ((!allowTrash && view === 'trash') || (view === 'failed' && !isMobilePage)) setView('all')
  }, [allowTrash, isMobilePage, view])
  const [favoriteGroup, setFavoriteGroup] = useState('all')
  const [favoriteGroups, setFavoriteGroups] = useState([])
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [filters, setFilters] = useState(DEFAULT_TASK_FILTERS)
  const [filterOptions, setFilterOptions] = useState({ providers: [], models: [] })
  const [filterMenuOpen, setFilterMenuOpen] = useState(false)
  const [selectedKey, setSelectedKey] = useState(null)
  const [selectedOverride, setSelectedOverride] = useState(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState(() => new Set())
  // LIBRARY-GLOBAL-20261116 S4b: results live in the global media library; the task center can
  // reveal them there (生成历史 or the folder they were moved to) or move them to a folder.
  const [moveMedia, setMoveMedia] = useState(null)
  const [reveal, setReveal] = useState(null)
  const [libraryNotice, setLibraryNotice] = useState('')
  const [collectingMedia, setCollectingMedia] = useState(false)
  const pendingRevealRef = useRef(null)
  // Stable for the memoized task cards (gallery-performance: unchanged cards must not re-render).
  const moveTaskResults = useCallback(item => setMoveMedia(item.libraryMedia || []), [])
  const revealTaskResults = useLiveCallback(async item => {
    const target = revealTarget(item)
    if (!target) return
    let folderId = target.folderId
    if (folderId === undefined) {
      try {
        folderId = systemFolderId(await listMediaFolders(), target.kind) || undefined
      } catch (requestError) {
        setError(requestError.response?.data?.error || '素材库文件夹加载失败')
        return
      }
    }
    const next = { folderId, mediaIds: target.mediaIds }
    if (selectedItemRef.current && !isTabletSplit) {
      pendingRevealRef.current = next
      setSelectedKey(null)
      setSelectedOverride(null)
    } else {
      setReveal(next)
    }
  })
  const [selectionUniverse, setSelectionUniverse] = useState(() => new Set())
  const [selectingAll, setSelectingAll] = useState(false)
  const [navigation, setNavigation] = useState(EMPTY_NAVIGATION)
  const [navigationLoading, setNavigationLoading] = useState(false)
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false)
  const [groupMenuOpen, setGroupMenuOpen] = useState(false)
  const [bulkGroupMenuOpen, setBulkGroupMenuOpen] = useState(false)
  const [bulkDownloadMenuOpen, setBulkDownloadMenuOpen] = useState(false)
  const [compareItems, setCompareItems] = useState([])
  const [compareLoading, setCompareLoading] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupColor, setNewGroupColor] = useState('green')
  const [editingGroupId, setEditingGroupId] = useState(null)
  const [editingGroupName, setEditingGroupName] = useState('')
  const [galleryPreferences, setGalleryPreferences] = useWorkspaceState(
    'gallery_preferences',
    DEFAULT_GALLERY_PREFERENCES,
  )
  const layoutMenuRef = useRef(null)
  const filterMenuRef = useRef(null)
  const groupMenuRef = useRef(null)
  const bulkGroupMenuRef = useRef(null)
  const bulkDownloadMenuRef = useRef(null)
  const fetchSequenceRef = useRef(0)
  const listRequestRef = useRef(null)
  const statusRequestRef = useRef(null)
  const detailRequestRef = useRef({ controller: null, sequence: 0 })
  const tasksRef = useRef(tasks)
  tasksRef.current = tasks
  const selectedItemRef = useRef(null)
  selectedItemRef.current = selectedKey ? selectedOverride : null
  const itemCacheRef = useRef(new WeakMap())
  const navigationRequestRef = useRef({ controller: null, sequence: 0 })
  const handledRefreshTokenRef = useRef(refreshToken)
  const cardSize = CARD_SIZE_OPTIONS.some(option => option.value === galleryPreferences?.cardSize)
    ? galleryPreferences.cardSize
    : DEFAULT_GALLERY_PREFERENCES.cardSize
  const cardDetails = CARD_DETAIL_OPTIONS.some(option => option.value === galleryPreferences?.cardDetails)
    ? galleryPreferences.cardDetails
    : DEFAULT_GALLERY_PREFERENCES.cardDetails
  const cardSort = SORT_OPTIONS.some(option => option.value === galleryPreferences?.sort)
    ? galleryPreferences.sort
    : DEFAULT_GALLERY_PREFERENCES.sort
  const createdAfter = useMemo(() => createdAfterForRange(filters.dateRange), [filters.dateRange])
  const statusFilter = failedView ? 'failed' : filters.status
  const failedChipActive = failedView
  const activeFilters = useMemo(() => [
    filters.status && {
      key: 'status',
      label: STATUS_FILTER_OPTIONS.find(option => option.value === filters.status)?.label || filters.status,
    },
    filters.provider && { key: 'provider', label: providerLabel(filters.provider) },
    filters.model && { key: 'model', label: filters.model },
    filters.dateRange && {
      key: 'dateRange',
      label: DATE_FILTER_OPTIONS.find(option => option.value === filters.dateRange)?.label || filters.dateRange,
    },
  ].filter(Boolean), [filters])

  const restoreMenuTriggerFocus = useCallback(containerRef => {
    const trigger = containerRef.current?.querySelector('button[aria-haspopup="menu"]')
    if (trigger?.isConnected) trigger.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (isMobile || (!layoutMenuOpen && !filterMenuOpen)) return undefined
    const closeMenu = event => {
      if (event.type === 'keydown') {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        if (document.querySelector('[aria-modal="true"]')) return
        event.preventDefault()
        event.stopPropagation()
        const wasFilter = filterMenuOpen
        const wasLayout = layoutMenuOpen
        setLayoutMenuOpen(false)
        setFilterMenuOpen(false)
        if (wasFilter) restoreMenuTriggerFocus(filterMenuRef)
        else if (wasLayout) restoreMenuTriggerFocus(layoutMenuRef)
        return
      }
      if (event.type === 'pointerdown' && (
        layoutMenuRef.current?.contains(event.target) || filterMenuRef.current?.contains(event.target)
      )) return
      setLayoutMenuOpen(false)
      setFilterMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeMenu)
    document.addEventListener('keydown', closeMenu)
    return () => {
      document.removeEventListener('pointerdown', closeMenu)
      document.removeEventListener('keydown', closeMenu)
    }
  }, [filterMenuOpen, isMobile, layoutMenuOpen, restoreMenuTriggerFocus])

  useEffect(() => {
    if (isMobile || (!groupMenuOpen && !bulkGroupMenuOpen && !bulkDownloadMenuOpen)) return undefined
    const closeMenus = event => {
      if (event.type === 'keydown') {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        if (document.querySelector('[aria-modal="true"]')) return
        event.preventDefault()
        event.stopPropagation()
        const wasGroup = groupMenuOpen
        const wasBulkGroup = bulkGroupMenuOpen
        const wasBulkDownload = bulkDownloadMenuOpen
        setGroupMenuOpen(false)
        setBulkGroupMenuOpen(false)
        setBulkDownloadMenuOpen(false)
        setEditingGroupId(null)
        if (wasGroup) restoreMenuTriggerFocus(groupMenuRef)
        else if (wasBulkGroup) restoreMenuTriggerFocus(bulkGroupMenuRef)
        else if (wasBulkDownload) restoreMenuTriggerFocus(bulkDownloadMenuRef)
        return
      }
      if (event.type === 'pointerdown' && (
        groupMenuRef.current?.contains(event.target) ||
        bulkGroupMenuRef.current?.contains(event.target) ||
        bulkDownloadMenuRef.current?.contains(event.target)
      )) return
      setGroupMenuOpen(false)
      setBulkGroupMenuOpen(false)
      setBulkDownloadMenuOpen(false)
      setEditingGroupId(null)
    }
    document.addEventListener('pointerdown', closeMenus)
    document.addEventListener('keydown', closeMenus)
    return () => {
      document.removeEventListener('pointerdown', closeMenus)
      document.removeEventListener('keydown', closeMenus)
    }
  }, [bulkDownloadMenuOpen, bulkGroupMenuOpen, groupMenuOpen, isMobile, restoreMenuTriggerFocus])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 280)
    return () => window.clearTimeout(timer)
  }, [query])

  const updateGalleryPreference = useCallback((key, value) => {
    setGalleryPreferences(previous => ({
      ...DEFAULT_GALLERY_PREFERENCES,
      ...(previous || {}),
      [key]: value,
    }))
  }, [setGalleryPreferences])

  const buildFilterParams = useCallback((search = debouncedQuery) => ({
    type: mode,
    sort: cardSort,
    ...(effectiveView === 'favorite' ? { favorite: true } : {}),
    ...(effectiveView === 'active' ? { active: true } : {}),
    ...(effectiveView === 'trash' ? { deleted: true } : {}),
    ...(effectiveView === 'favorite' && favoriteGroup === 'ungrouped' ? { ungrouped: true } : {}),
    ...(effectiveView === 'favorite' && Number.isInteger(Number(favoriteGroup)) && Number(favoriteGroup) > 0
      ? { favorite_group: Number(favoriteGroup) }
      : {}),
    ...(search ? { q: search } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(filters.provider ? { provider: filters.provider } : {}),
    ...(filters.model ? { model: filters.model } : {}),
    ...(createdAfter ? { created_after: createdAfter } : {}),
  }), [cardSort, createdAfter, debouncedQuery, effectiveView, favoriteGroup, filters, mode, statusFilter])

  const buildSelectionParams = useCallback((search = query.trim()) => ({
    type: mode,
    view: failedView ? 'all' : effectiveView,
    sort: cardSort,
    ...(effectiveView === 'favorite' && favoriteGroup === 'ungrouped' ? { ungrouped: true } : {}),
    ...(effectiveView === 'favorite' && Number.isInteger(Number(favoriteGroup)) && Number(favoriteGroup) > 0
      ? { favorite_group: Number(favoriteGroup) }
      : {}),
    ...(search ? { q: search } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(filters.provider ? { provider: filters.provider } : {}),
    ...(filters.model ? { model: filters.model } : {}),
    ...(createdAfter ? { created_after: createdAfter } : {}),
  }), [cardSort, createdAfter, effectiveView, failedView, favoriteGroup, filters, mode, query, statusFilter])

  const clearFilters = useCallback(() => setFilters(DEFAULT_TASK_FILTERS), [])
  const clearSearchAndFilters = useCallback(() => {
    setQuery('')
    setDebouncedQuery('')
    setFilters(DEFAULT_TASK_FILTERS)
  }, [])

  const fetchFilterOptions = useCallback(async () => {
    try {
      const response = await axios.get('/api/tasks/filter-options', {
        params: { type: mode, ...(effectiveView === 'trash' ? { deleted: true } : {}) },
      })
      if (response.data.success) {
        setFilterOptions({
          providers: response.data.providers || [],
          models: response.data.models || [],
        })
      }
    } catch (requestError) {
      console.warn('Task filter options unavailable', requestError.message)
    }
  }, [effectiveView, mode])

  const fetchFavoriteGroups = useCallback(async () => {
    try {
      const response = await axios.get('/api/favorite-groups', { params: { type: mode } })
      if (response.data.success) setFavoriteGroups(response.data.groups || [])
    } catch (requestError) {
      setError(requestError.response?.data?.error || '收藏分组加载失败')
    }
  }, [mode])

  useEffect(() => {
    fetchFavoriteGroups()
  }, [fetchFavoriteGroups])

  useEffect(() => {
    fetchFilterOptions()
  }, [fetchFilterOptions])

  const fetchTasks = useCallback(async ({ append = false, offset = 0, preserveLoaded = false } = {}) => {
    const requestScopeKey = currentScopeKey
    const sequence = ++fetchSequenceRef.current
    listRequestRef.current?.abort()
    statusRequestRef.current?.abort()
    const controller = new AbortController()
    listRequestRef.current = controller
    if (!preserveLoaded) setLoading(true)
    try {
      const targetCount = preserveLoaded ? Math.max(TASK_PAGE_SIZE, tasksRef.current.length) : TASK_PAGE_SIZE
      const fetched = []
      let fetchedTotal = 0
      do {
        const response = await axios.get('/api/tasks', {
          params: { ...buildFilterParams(), limit: TASK_PAGE_SIZE, offset: offset + fetched.length },
          signal: controller.signal,
        })
        if (sequence !== fetchSequenceRef.current || !response.data.success) return
        const page = response.data.tasks || []
        fetched.push(...page)
        fetchedTotal = Number(response.data.total) || 0
        if (page.length < TASK_PAGE_SIZE || offset + fetched.length >= fetchedTotal) break
      } while (fetched.length < targetCount)
      if (!controller.signal.aborted) {
        setTasks(previous => {
          const known = new Set(previous.map(task => Number(task.id)))
          const previousById = new Map(previous.map(task => [Number(task.id), task]))
          const next = append
            ? [...previous, ...fetched.filter(task => !known.has(Number(task.id)))]
            : fetched.map(task => {
              const existing = previousById.get(Number(task.id))
              return sameValue(existing, task) ? existing : task
            })
          return next.length === previous.length && next.every((task, index) => task === previous[index])
            ? previous : next
        })
        setTotal(fetchedTotal)
        setLoadedScopeKey(requestScopeKey)
        setError('')
      }
    } catch (requestError) {
      if (!controller.signal.aborted && sequence === fetchSequenceRef.current) {
        setLoadedScopeKey(requestScopeKey)
        setError(requestError.response?.data?.error || '任务列表加载失败')
      }
    } finally {
      if (listRequestRef.current === controller) listRequestRef.current = null
      if (sequence === fetchSequenceRef.current) setLoading(false)
    }
  }, [buildFilterParams, currentScopeKey])

  useEffect(() => {
    setTasks([])
    setTotal(0)
    fetchTasks()
  }, [fetchTasks])
  // MOB-TASKS-B-20261203: phone chip counts come from the server per view (type only; never narrowed by the
  // search, the filter sheet or another view), so 「全部 / 收藏 / 失败 / 回收站」 always mean the whole view.
  const [viewCounts, setViewCounts] = useState(null)
  const viewCountsSequenceRef = useRef(0)
  const refreshViewCounts = useLiveCallback(async () => {
    if (!isMobilePage) return
    const sequence = ++viewCountsSequenceRef.current
    const scopes = [['all', {}], ['favorite', { favorite: true }], ['failed', { status: 'failed' }], ...(allowTrash ? [['trash', { deleted: true }]] : [])]
    if (mode !== 'all') scopes.push(['active', { active: true }])
    try {
      const entries = await Promise.all(scopes.map(async ([key, params]) => {
        const response = await axios.get('/api/tasks', { params: { type: mode, limit: 1, offset: 0, ...params } })
        return [key, Number(response.data?.total) || 0]
      }))
      if (sequence === viewCountsSequenceRef.current) setViewCounts({ mode, ...Object.fromEntries(entries) })
    } catch (requestError) {
      console.warn('Task view counts unavailable', requestError.message)
    }
  })
  const typeCountRefresh = mode === 'all' ? null : globalActiveCount
  useEffect(() => {
    if (isMobilePage) refreshViewCounts()
  }, [isMobilePage, mode, total, refreshToken, refreshViewCounts, typeCountRefresh])
  const chipCount = key => {
    if (viewCounts?.mode === mode && Number.isFinite(viewCounts[key])) return viewCounts[key]
    return scopeReady && effectiveView === key ? categoryTotal : 0
  }

  useEffect(() => {
    if (handledRefreshTokenRef.current === refreshToken) return
    handledRefreshTokenRef.current = refreshToken
    fetchTasks({ preserveLoaded: true })
  }, [fetchTasks, refreshToken])
  const items = useMemo(() => tasks.map(task => {
    const cache = itemCacheRef.current
    if (!cache.has(task)) cache.set(task, serverItem(task))
    return cache.get(task)
  }), [tasks])

  const categoryItems = useMemo(() => items.filter(item => {
    if (effectiveView === 'favorite' && !item.favorite) return false
    if (effectiveView === 'active' && !ACTIVE_STATUSES.has(item.status)) return false
    if (statusFilter && item.status !== statusFilter) return false
    if (effectiveView === 'favorite' && favoriteGroup === 'ungrouped' && item.favoriteGroups?.length) return false
    if (effectiveView === 'favorite' && Number.isInteger(Number(favoriteGroup)) && Number(favoriteGroup) > 0 &&
      !item.favoriteGroups?.some(group => Number(group.id) === Number(favoriteGroup))) return false
    return true
  }), [effectiveView, favoriteGroup, statusFilter, items])

  // Search is server-side: a matching prompt may extend beyond the summary preview.
  const scopeReady = loadedScopeKey === currentScopeKey
  const effectiveLoading = loading || !scopeReady
  const visibleItems = scopeReady ? categoryItems : []

  const [showSkeleton, setShowSkeleton] = useState(false)
  useEffect(() => {
    if (!effectiveLoading || visibleItems.length > 0) {
      setShowSkeleton(false)
      return undefined
    }
    const timer = window.setTimeout(() => setShowSkeleton(true), 180)
    return () => window.clearTimeout(timer)
  }, [effectiveLoading, visibleItems.length])

  const categoryTotal = scopeReady ? total : 0
  const loadedActiveCount = useMemo(
    () => items.reduce((count, item) => count + (ACTIVE_STATUSES.has(item.status) ? 1 : 0), 0),
    [items],
  )
  const activeIndicatorCount = isMobilePage
    ? (mode === 'all' && Number.isFinite(globalActiveCount) ? globalActiveCount : chipCount('active'))
    : (effectiveView === 'active' && scopeReady ? categoryTotal : loadedActiveCount)
  const selectedTaskCount = [...selectedKeys].filter(token => token.startsWith('task-')).length
  const activeFavoriteGroup = favoriteGroups.find(group => Number(group.id) === Number(favoriteGroup))
  const favoriteGroupLabel = favoriteGroup === 'ungrouped'
    ? '未分组'
    : (activeFavoriteGroup?.name || '全部收藏')
  const allCategorySelected = selectionUniverse.size > 0 &&
    [...selectionUniverse].every(token => selectedKeys.has(token))

  const selectedItem = selectedKey ? selectedOverride : null
  const selectedPosition = Math.max(0, Number(navigation.position || 1) - 1)
  const selectedTotal = Math.max(
    Number(navigation.total || 0),
    selectedItem ? 1 : 0,
  )

  useEffect(() => {
    detailRequestRef.current.controller?.abort()
    detailRequestRef.current.sequence += 1
    setSelectedKey(null)
    setSelectedOverride(null)
    setNavigation(EMPTY_NAVIGATION)
  }, [cardSort, debouncedQuery, effectiveView, favoriteGroup, filters, mode])

  useEffect(() => {
    setSelectedKeys(new Set())
    setSelectionUniverse(new Set())
    setSelectionMode(false)
    setBulkDownloadMenuOpen(false)
    setBulkGroupMenuOpen(false)
    setBulkMoreOpen(false)
  }, [effectiveView, mode])

  useEffect(() => {
    if (!isCompactMobile || selectionMode) setCompactSearchOpen(false)
  }, [isCompactMobile, selectionMode])

  useEffect(() => {
    if (!compactSearchOpen) return undefined
    const frame = window.requestAnimationFrame(() => {
      compactSearchInputRef.current?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [compactSearchOpen])

  const loadNavigation = useCallback(async taskId => {
    navigationRequestRef.current.controller?.abort()
    const controller = new AbortController()
    const sequence = navigationRequestRef.current.sequence + 1
    navigationRequestRef.current = { controller, sequence }
    setNavigationLoading(true)
    setNavigation(EMPTY_NAVIGATION)
    const path = taskId ? `/api/tasks/${taskId}/navigation` : '/api/tasks/navigation'
    let requestError = null

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await axios.get(path, {
          params: buildSelectionParams(),
          signal: controller.signal,
        })
        if (navigationRequestRef.current.sequence !== sequence) return
        if (response.data.success) {
          setNavigation({ ...EMPTY_NAVIGATION, ...(response.data.navigation || {}) })
        }
        requestError = null
        break
      } catch (error) {
        if (controller.signal.aborted || axios.isCancel(error) || error.code === 'ERR_CANCELED') return
        requestError = error
        const retryable = !error.response || Number(error.response.status) >= 500
        if (!retryable || attempt === 1) break
        await new Promise(resolve => window.setTimeout(resolve, 180))
        if (controller.signal.aborted || navigationRequestRef.current.sequence !== sequence) return
      }
    }

    if (navigationRequestRef.current.sequence !== sequence) return
    if (requestError?.response) {
      setError(requestError.response.data?.error || '任务导航参数无效')
    } else if (requestError) {
      console.warn('Task navigation temporarily unavailable', requestError.message)
    }
    if (navigationRequestRef.current.sequence === sequence) {
      setNavigationLoading(false)
    }
  }, [buildSelectionParams])

  useEffect(() => {
    if (selectedKey) return
    detailRequestRef.current.controller?.abort()
    detailRequestRef.current.sequence += 1
    navigationRequestRef.current.controller?.abort()
    navigationRequestRef.current = {
      controller: null,
      sequence: navigationRequestRef.current.sequence + 1,
    }
    setNavigationLoading(false)
  }, [selectedKey])

  useEffect(() => () => {
    navigationRequestRef.current.controller?.abort()
    navigationRequestRef.current.sequence += 1
    detailRequestRef.current.controller?.abort()
    detailRequestRef.current.sequence += 1
    listRequestRef.current?.abort()
    fetchSequenceRef.current += 1
  }, [])

  const openItem = useLiveCallback(async (item, refreshNavigation = true) => {
    detailRequestRef.current.controller?.abort()
    const controller = new AbortController()
    const sequence = detailRequestRef.current.sequence + 1
    detailRequestRef.current = { controller, sequence }
    setSelectedKey(item.key)
    setSelectedOverride(previous => previous?.key === item.key ? previous : null)
    if (refreshNavigation) loadNavigation(item.taskId)
    try {
      const response = await axios.get(`/api/tasks/${item.taskId}`, { signal: controller.signal })
      if (response.data.success && detailRequestRef.current.sequence === sequence && !controller.signal.aborted) {
        const full = serverItem(response.data.task)
        setSelectedOverride(full)
      }
    } catch (requestError) {
      if (!controller.signal.aborted) setError(requestError.response?.data?.error || '任务详情加载失败')
    }
  })

  // MOB-M3-TABLET-20261203: the tablet split shows the first task of a list scope in the detail pane
  // (once per scope, so closing the pane is respected until the view / type / filters change).
  const autoOpenedScopeRef = useRef('')
  useEffect(() => {
    if (!isTabletSplit || selectionMode || selectedKey || !visibleItems.length) return
    const scope = `${currentScopeKey}:${JSON.stringify(filters)}:${query}`
    if (autoOpenedScopeRef.current === scope) return
    autoOpenedScopeRef.current = scope
    openItem(visibleItems[0])
  }, [currentScopeKey, filters, isTabletSplit, openItem, query, selectedKey, selectionMode, visibleItems])

  // NODE-ECHO-20261115: a task number clicked on the canvas opens that task here (taken once; after the
  // reset effect above so the selection is not cleared again). A missing task shows the detail error.
  useEffect(() => {
    const taskId = takeTaskCenterFocus(mode)
    if (taskId) openItem({ key: `task-${taskId}`, taskId })
  }, [mode, openItem])

  // "查看" on a restore toast: the view switch above resets the selection first, then this opens the task.
  useEffect(() => {
    const taskId = pendingOpenRef.current
    if (!taskId || effectiveView === 'trash') return
    pendingOpenRef.current = null
    openItem({ key: `task-${taskId}`, taskId })
  }, [effectiveView, openItem])

  useEffect(() => {
    if (!selectedOverride?.taskId) return
    const summary = tasks.find(task => Number(task.id) === Number(selectedOverride.taskId))
    if (!summary) return
    if (summary.updated_at && selectedOverride.source.updated_at && summary.updated_at < selectedOverride.source.updated_at) return
    const activeDetailChanged = ACTIVE_STATUSES.has(selectedOverride.status) && (
      selectedOverride.status !== summary.status || selectedOverride.source.updated_at !== summary.updated_at
    )
    setSelectedOverride(previous => {
      if (!previous || Number(previous.taskId) !== Number(summary.id)) return previous
      const source = mergeTaskStatus({
        ...previous.source,
        favorite: summary.favorite,
        favorite_groups: summary.favorite_groups,
      }, summary)
      return sameValue(source, previous.source) ? previous : serverItem(source)
    })
    // Only the open task needs full references and metadata while it progresses.
    if (activeDetailChanged) openItem(selectedOverride)
  }, [openItem, tasks])

  useEffect(() => {
    let disposed = false
    let timer
    let controller
    const schedule = () => {
      window.clearTimeout(timer)
      if (!disposed && !document.hidden) timer = window.setTimeout(poll, STATUS_POLL_DELAY)
    }
    const poll = async () => {
      window.clearTimeout(timer)
      if (disposed || document.hidden) return
      if (statusRequestRef.current || listRequestRef.current) {
        schedule()
        return
      }
      const active = tasksRef.current.filter(task => ACTIVE_STATUSES.has(task.status))
      const selectedAtStart = selectedItemRef.current
      if (selectedAtStart && ACTIVE_STATUSES.has(selectedAtStart.status) &&
        !active.some(task => Number(task.id) === Number(selectedAtStart.taskId))) {
        active.push(selectedAtStart.source)
      }
      if (!active.length) {
        schedule()
        return
      }
      controller = new AbortController()
      statusRequestRef.current = controller
      const updates = new Map()
      const missing = new Set()
      try {
        for (let offset = 0; offset < active.length; offset += STATUS_BATCH_SIZE) {
          const response = await axios.get('/api/tasks/status', {
            params: { ids: active.slice(offset, offset + STATUS_BATCH_SIZE).map(task => task.id).join(',') },
            signal: controller.signal,
          })
          if (disposed || controller.signal.aborted || document.hidden) return
          if (!response.data.success) throw new Error('Task status request failed')
          for (const task of response.data.tasks || []) updates.set(Number(task.id), task)
          for (const id of response.data.missing_ids || []) missing.add(Number(id))
        }
        const current = tasksRef.current
        const selected = selectedItemRef.current
        const offPage = selected && !current.some(task => Number(task.id) === Number(selected.taskId))
          ? selected : null
        const observed = offPage ? [...current, offPage.source] : current
        const update = offPage && updates.get(Number(offPage.taskId))
        if (update && !(update.updated_at && offPage.source.updated_at && update.updated_at < offPage.source.updated_at)) {
          setSelectedOverride(previous => {
            if (!previous || Number(previous.taskId) !== Number(update.id)) return previous
            const source = mergeTaskStatus(previous.source, update)
            return source === previous.source ? previous : {
              ...serverItem(source),
              favorite: previous.favorite,
              favoriteGroups: previous.favoriteGroups,
            }
          })
          if (ACTIVE_STATUSES.has(offPage.status) && (
            update.status !== offPage.status || update.updated_at !== offPage.source.updated_at
          )) openItem(offPage, update.status !== offPage.status)
        }
        const terminal = observed.some(task => ACTIVE_STATUSES.has(task.status) &&
          updates.has(Number(task.id)) && !ACTIVE_STATUSES.has(updates.get(Number(task.id)).status))
        const newlySucceeded = observed.some(task => ACTIVE_STATUSES.has(task.status) &&
          updates.get(Number(task.id))?.status === 'succeeded')
        if (newlySucceeded) notifyLibraryChanged({ source: 'task_gallery_succeeded', mode })
        const membershipChanged = missing.size > 0 || observed.some(task => {
          const update = updates.get(Number(task.id))
          return update && (
            ('deleted_at' in update && Boolean(update.deleted_at) !== Boolean(task.deleted_at)) ||
            (statusFilter && update.status !== task.status)
          )
        })
        setTasks(previous => {
          let changed = false
          const next = previous.filter(task => {
            if (!missing.has(Number(task.id))) return true
            changed = true
            return false
          }).map(task => {
            const update = updates.get(Number(task.id))
            const merged = update ? mergeTaskStatus(task, update) : task
            if (merged !== task) changed = true
            return merged
          })
          return changed ? next : previous
        })
        // Unfiltered totals do not change when an existing task finishes.
        if (membershipChanged || (terminal && (effectiveView === 'active' || cardSort === 'updated'))) {
          await fetchTasks({ preserveLoaded: true })
        }
      } catch (requestError) {
        if (!controller.signal.aborted) console.warn('Task statuses temporarily unavailable', requestError.message)
      } finally {
        if (statusRequestRef.current === controller) statusRequestRef.current = null
        schedule()
      }
    }
    const visibilityChanged = () => {
      window.clearTimeout(timer)
      if (document.hidden) controller?.abort()
      else poll()
    }
    schedule()
    document.addEventListener('visibilitychange', visibilityChanged)
    return () => {
      disposed = true
      window.clearTimeout(timer)
      controller?.abort()
      document.removeEventListener('visibilitychange', visibilityChanged)
    }
  }, [cardSort, effectiveView, fetchTasks, statusFilter, openItem])

  const navigate = useCallback(async direction => {
    if (!selectedItem || selectedTotal <= 1 || navigationLoading) return
    const adjacentId = direction < 0 ? navigation.previous_id : navigation.next_id
    const wrapId = direction < 0 ? navigation.last_id : navigation.first_id
    const taskId = Number(adjacentId || wrapId)
    if (!taskId) return
    openItem({ key: `task-${taskId}`, taskId })
  }, [
    loadNavigation,
    navigation,
    navigationLoading,
    openItem,
    selectedItem,
    selectedTotal,
  ])

  const toggleFavorite = useCallback(async item => {
    if (!item.taskId) return
    const favorite = !item.favorite
    try {
      const response = await axios.patch(`/api/tasks/${item.taskId}/favorite`, { favorite })
      const updatedTask = response.data.task
      setTasks(previous => effectiveView === 'favorite' && !favorite
        ? previous.filter(task => Number(task.id) !== Number(item.taskId))
        : previous.map(task => Number(task.id) === Number(item.taskId)
          ? { ...task, favorite, favorite_groups: updatedTask?.favorite_groups || [] }
          : task))
      if (effectiveView === 'favorite' && !favorite) setTotal(previous => Math.max(0, previous - 1))
      if (effectiveView === 'favorite' && !favorite) {
        setSelectedKey(null)
        setSelectedOverride(null)
      } else {
        setSelectedOverride(previous => previous && Number(previous.taskId) === Number(item.taskId)
          ? { ...previous, favorite, favoriteGroups: updatedTask?.favorite_groups || [] }
          : previous)
      }
      fetchFavoriteGroups()
      refreshViewCounts()
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '收藏状态更新失败')
    }
  }, [effectiveView, fetchFavoriteGroups, refreshViewCounts])

  const createFavoriteGroup = useCallback(async event => {
    event?.preventDefault()
    const name = newGroupName.trim()
    if (!name) return
    try {
      await axios.post('/api/favorite-groups', { name, color: newGroupColor })
      setNewGroupName('')
      await fetchFavoriteGroups()
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '收藏分组创建失败')
    }
  }, [fetchFavoriteGroups, newGroupColor, newGroupName])

  const saveFavoriteGroup = useCallback(async groupId => {
    const name = editingGroupName.trim()
    if (!name) return
    try {
      await axios.patch(`/api/favorite-groups/${groupId}`, { name })
      setEditingGroupId(null)
      setEditingGroupName('')
      await fetchFavoriteGroups()
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '收藏分组更新失败')
    }
  }, [editingGroupName, fetchFavoriteGroups])

  const removeFavoriteGroup = useCallback(async group => {
    if (!await askConfirm({ title: '删除收藏分组', message: `删除收藏分组“${group.name}”？任务仍会保留在收藏中。`, confirmLabel: '删除分组', danger: true })) return
    try {
      await axios.delete(`/api/favorite-groups/${group.id}`)
      if (Number(favoriteGroup) === Number(group.id)) setFavoriteGroup('all')
      await fetchFavoriteGroups()
      fetchTasks()
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '收藏分组删除失败')
    }
  }, [favoriteGroup, fetchFavoriteGroups, fetchTasks])

  const toggleItemGroup = useCallback(async (item, groupId) => {
    if (!item.taskId) return
    const current = new Set((item.favoriteGroups || []).map(group => Number(group.id)))
    if (current.has(Number(groupId))) current.delete(Number(groupId))
    else current.add(Number(groupId))
    try {
      const response = await axios.patch(`/api/tasks/${item.taskId}/favorite-groups`, {
        group_ids: [...current],
      })
      const updated = response.data.task
      setTasks(previous => previous.map(task => Number(task.id) === Number(item.taskId)
        ? { ...task, favorite: true, favorite_groups: updated.favorite_groups || [] }
        : task))
      setSelectedOverride(previous => previous && Number(previous.taskId) === Number(item.taskId)
        ? { ...previous, favorite: true, favoriteGroups: updated.favorite_groups || [] }
        : previous)
      await fetchFavoriteGroups()
      const updatedGroupIds = new Set((updated.favorite_groups || []).map(group => Number(group.id)))
      const noLongerMatches = effectiveView === 'favorite' && (
        (favoriteGroup === 'ungrouped' && updatedGroupIds.size > 0) ||
        (Number.isInteger(Number(favoriteGroup)) && Number(favoriteGroup) > 0 && !updatedGroupIds.has(Number(favoriteGroup)))
      )
      if (noLongerMatches) {
        setSelectedKey(null)
        setSelectedOverride(null)
      }
      fetchTasks()
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '任务收藏分组更新失败')
    }
  }, [effectiveView, favoriteGroup, fetchFavoriteGroups, fetchTasks])

  const deleteTask = useCallback(async (item, { quick = false } = {}) => {
    const permanent = allowTrash && effectiveView === 'trash'
    // GEN-RESULT-LIFECYCLE-20261119: trash hides the task's 生成历史 results; permanent deletion deletes them
    // (the server preview lists the canvases, groups and character cards referencing them).
    let message = allowTrash
      ? '将此任务移到回收站？它在素材库“生成历史”中的结果会暂时隐藏（画布上显示“结果在回收站”），恢复任务后原样回来。'
      : '将此任务移到回收站？它在素材库“生成历史”中的结果会暂时隐藏（画布上显示“结果在回收站”），可在顶部「任务中心 → 回收站」恢复或彻底删除。'
    if (permanent) {
      try { message = <TaskDeletePlan preview={await previewTaskDelete({ ids: [item.taskId] })} /> } catch (requestError) { setError(requestError.response?.data?.error || '无法读取删除影响，未删除'); return }
    }
    // MOB-TASKS-B-20261203 (制作人 12-03): a single 「移到回收站」 from a phone row (left swipe or "…") moves at
    // once and offers 撤销; bulk moves and permanent deletion keep their confirmation / impact preview.
    // MOB-TASKS-DETAIL-20261203 (制作人 12-03): the phone task detail's 「回收站」 button follows the same rule.
    if (!(quick && !permanent) && !await askConfirm({ title: permanent ? '彻底删除任务' : '移到回收站', message, confirmLabel: permanent ? '彻底删除' : '移到回收站', danger: permanent })) return
    try {
      const { data: moved } = await axios.delete(`/api/tasks/${item.taskId}`, { params: permanent ? { permanent: true } : {} })
      announceMediaStatusChange()
      setTasks(previous => previous.filter(task => Number(task.id) !== Number(item.taskId)))
      setTotal(previous => Math.max(0, previous - 1))
      setSelectedKey(null)
      setSelectedOverride(null)
      setNavigation(EMPTY_NAVIGATION)
      setError(moved?.provider_notice || '')
      setToast(permanent
        ? { text: `已彻底删除任务 #${item.taskId}`, tone: 'danger' }
        : { text: `已将任务 #${item.taskId} 移到回收站，生成历史结果已隐藏`, actionLabel: '撤销', onAction: () => undoTrash([item.taskId]), ...(quick ? { duration: 8000 } : {}) })
      refreshViewCounts()
    } catch (requestError) {
      setError(requestError.response?.data?.error || '任务删除失败')
    }
  }, [allowTrash, effectiveView, refreshViewCounts])
  const quickDeleteTask = useCallback(item => deleteTask(item, { quick: true }), [deleteTask])

  // Undo of "移到回收站" is the existing restore endpoint (same semantics as restoring from the trash).
  const undoTrash = useLiveCallback(async taskIds => {
    try {
      if (taskIds.length === 1) await axios.post(`/api/tasks/${taskIds[0]}/restore`)
      else {
        for (let offset = 0; offset < taskIds.length; offset += 250) {
          await axios.post('/api/tasks/bulk-restore', { ids: taskIds.slice(offset, offset + 250) })
        }
      }
      announceMediaStatusChange()
      await fetchTasks({ preserveLoaded: true })
      refreshViewCounts()
      setToast({ text: taskIds.length === 1 ? `已恢复任务 #${taskIds[0]}，生成历史结果已恢复` : `已恢复 ${taskIds.length} 个任务，生成历史结果已恢复` })
    } catch (requestError) {
      setError(requestError.response?.data?.error || '任务恢复失败')
    }
  })

  const cancelTask = useLiveCallback(async item => {
    if (!item.taskId || !await askConfirm({ title: '取消任务', message: '取消这个任务？已开始的上游请求可能仍会完成并计费，但结果不会写入本地任务。', confirmLabel: '取消任务', cancelLabel: '继续任务', danger: true })) return
    try {
      const response = await axios.post(`/api/tasks/${item.taskId}/cancel`)
      const updated = response.data.task
      setTasks(previous => previous.map(task => Number(task.id) === Number(item.taskId) ? updated : task))
      setSelectedOverride(previous => previous && Number(previous.taskId) === Number(item.taskId)
        ? { ...previous, ...serverItem(updated), key: previous.key }
        : previous)
      if (updated.status !== item.status && (effectiveView === 'active' || statusFilter)) {
        await fetchTasks({ preserveLoaded: true })
      }
      setError(response.data.provider_notice ? `任务已取消。${response.data.provider_notice}` : '')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '任务取消失败')
    }
  })

  const [retryConfirm, setRetryConfirm] = useState(null)
  const retryTask = useCallback(async (item, confirmed = false) => {
    if (!item.taskId) return
    // A result-unknown task may already have been billed upstream; never
    // resend it without the user's explicit duplicate-billing confirmation.
    if (item.resultUnknown && !confirmed) { setRetryConfirm(item); return }
    try {
      const response = await axios.post(`/api/tasks/${item.taskId}/retry`, confirmed ? { confirm_duplicate_billing: true } : undefined)
      const retried = response.data.task
      setTasks(previous => cardSort === 'oldest'
        ? [...previous.filter(task => Number(task.id) !== Number(retried.id)), retried]
        : [retried, ...previous.filter(task => Number(task.id) !== Number(retried.id))])
      setTotal(previous => previous + 1)
      setSelectedKey(null)
      setSelectedOverride(null)
      setRetryConfirm(null)
      fetchFavoriteGroups()
      setError('')
    } catch (requestError) {
      if (!confirmed && needsRetryConfirmation(requestError)) { setRetryConfirm({ ...item, resultUnknown: true }); return }
      if (confirmed) throw requestError
      setError(requestError.response?.data?.error || '任务重试失败')
    }
  }, [cardSort, fetchFavoriteGroups])

  const restoreTask = useCallback(async item => {
    if (!item.taskId) return
    try {
      await axios.post(`/api/tasks/${item.taskId}/restore`)
      announceMediaStatusChange()
      setTasks(previous => previous.filter(task => Number(task.id) !== Number(item.taskId)))
      setTotal(previous => Math.max(0, previous - 1))
      setSelectedKey(null)
      setSelectedOverride(null)
      setNavigation(EMPTY_NAVIGATION)
      setError('')
      refreshViewCounts()
      const taskId = item.taskId
      setToast({
        text: `已恢复任务 #${taskId}，生成历史结果已恢复`,
        actionLabel: '查看',
        onAction: () => { pendingOpenRef.current = taskId; changeViewRef.current('all') },
      })
    } catch (requestError) {
      setError(requestError.response?.data?.error || '任务恢复失败')
    }
  }, [])

  const toggleSelectionMode = useCallback(() => {
    if (selectionMode) {
      setSelectedKeys(new Set())
      setSelectionUniverse(new Set())
      setBulkDownloadMenuOpen(false)
      setBulkGroupMenuOpen(false)
      setBulkMoreOpen(false)
      setSelectionMode(false)
      return
    }
    setSelectedKey(null)
    setSelectedOverride(null)
    setSelectionMode(true)
  }, [selectionMode])

  // MOB-TASKS-B-20261203: long press on a phone row enters selection with that row checked (idempotent: the
  // long-press timer and a following contextmenu event may both arrive).
  const enterSelectionWith = useCallback(item => {
    const token = selectionToken(item)
    setSelectedKey(null)
    setSelectedOverride(null)
    setSelectionMode(true)
    setSelectedKeys(previous => {
      if (previous.has(token)) return previous
      const next = new Set(previous)
      next.add(token)
      return next
    })
  }, [])

  const toggleSelection = useCallback(key => {
    setSelectedKeys(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const toggleSelectAll = useCallback(async () => {
    if (allCategorySelected) {
      setSelectedKeys(new Set())
      setSelectionUniverse(new Set())
      return
    }
    setSelectingAll(true)
    try {
      const response = await axios.get('/api/tasks/selection', {
        params: buildSelectionParams(),
      })
      const next = new Set((response.data.ids || []).map(taskId => `task-${taskId}`))
      setSelectionUniverse(new Set(next))
      setSelectedKeys(next)
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '全选任务失败')
    } finally {
      setSelectingAll(false)
    }
  }, [allCategorySelected, buildSelectionParams])

  // Bulk move: loaded tasks give their library results directly; unloaded selected tasks (server-side
  // select all) are read one by one, capped so a huge selection does not flood the server.
  const moveSelectedResults = useLiveCallback(async () => {
    const taskIds = [...selectedKeys].filter(token => token.startsWith('task-')).map(token => Number(token.slice(5))).filter(Number.isInteger)
    const loaded = new Map(items.map(item => [Number(item.taskId), item]))
    const missing = taskIds.filter(taskId => !loaded.has(taskId))
    if (missing.length > 200) {
      setError('一次最多移动 200 个未加载任务的结果，请先加载更多或减少选择')
      return
    }
    setCollectingMedia(true)
    try {
      const fetched = []
      for (let offset = 0; offset < missing.length; offset += 10) {
        const responses = await Promise.all(missing.slice(offset, offset + 10).map(taskId => axios.get(`/api/tasks/${taskId}`)))
        fetched.push(...responses.filter(response => response.data.success).map(response => serverItem(response.data.task)))
      }
      const media = collectMedia([...taskIds.map(taskId => loaded.get(taskId)).filter(Boolean), ...fetched])
      if (!media.length) {
        setError('所选任务没有素材库中的结果（可能未成功或结果已删除）')
        return
      }
      setError('')
      setMoveMedia(media)
    } catch (requestError) {
      setError(requestError.response?.data?.error || '读取任务结果失败')
    } finally {
      setCollectingMedia(false)
    }
  })

  const openSelectedComparison = useCallback(async () => {
    const taskIds = [...selectedKeys]
      .filter(token => token.startsWith('task-'))
      .map(token => Number(token.slice(5)))
      .filter(Number.isInteger)
    if (taskIds.length < 2 || taskIds.length > 4) return
    setCompareLoading(true)
    try {
      const responses = await Promise.all(taskIds.map(taskId => axios.get(`/api/tasks/${taskId}`)))
      const compared = responses
        .filter(response => response.data.success)
        .map(response => serverItem(response.data.task))
      if (compared.length >= 2) setCompareItems(compared)
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '任务对比加载失败')
    } finally {
      setCompareLoading(false)
    }
  }, [selectedKeys])

  const deleteSelected = useCallback(async () => {
    if (!selectedKeys.size) return
    const taskIds = [...selectedKeys]
      .filter(token => token.startsWith('task-'))
      .map(token => Number(token.slice(5)))
      .filter(Number.isInteger)
    const label = `${selectedKeys.size} 个任务卡片`
    const permanent = allowTrash && effectiveView === 'trash'
    let prompt = allowTrash
      ? `将选中的 ${label} 移到回收站？它们在素材库“生成历史”中的结果会暂时隐藏，恢复任务后原样回来。`
      : `将选中的 ${label} 移到回收站？它们在素材库“生成历史”中的结果会暂时隐藏（画布上显示“结果在回收站”），可在顶部「任务中心 → 回收站」恢复或彻底删除。`
    if (permanent) {
      try { prompt = <TaskDeletePlan preview={await previewTaskDelete({ ids: taskIds })} /> } catch (requestError) { setError(requestError.response?.data?.error || '无法读取删除影响，未删除'); return }
    }
    if (!await askConfirm({ title: permanent ? '彻底删除任务' : '移到回收站', message: prompt, confirmLabel: permanent ? '彻底删除' : '移到回收站', danger: permanent })) return

    try {
      let deletedCount = 0
      const removedTaskIds = new Set(), notices = []
      for (let offset = 0; offset < taskIds.length; offset += 250) {
        const response = await axios.post('/api/tasks/bulk-delete', {
          ids: taskIds.slice(offset, offset + 250),
          permanent,
        })
        deletedCount += Number(response.data.deleted) || 0
        if (response.data.provider_notice) notices.push(response.data.provider_notice)
        ;[...(response.data.deleted_ids || []), ...(response.data.missing_ids || [])]
          .forEach(taskId => removedTaskIds.add(Number(taskId)))
      }
      announceMediaStatusChange()
      setTasks(previous => previous.filter(task => !removedTaskIds.has(Number(task.id))))
      setTotal(previous => Math.max(0, previous - deletedCount))
      setSelectedKeys(new Set())
      setSelectionUniverse(new Set())
      // MOB-TASKS-B-20261203: the phone page stays in selection for continued clean-up (「完成」 exits).
      if (!isMobilePage) setSelectionMode(false)
      fetchFavoriteGroups()
      refreshViewCounts()
      setError(notices.join('；'))
      const trashedIds = permanent ? [] : [...removedTaskIds]
      setToast(permanent
        ? { text: `已彻底删除 ${deletedCount} 个任务`, tone: 'danger' }
        : { text: `已将 ${deletedCount} 个任务移到回收站，生成历史结果已隐藏`, ...(trashedIds.length ? { actionLabel: '撤销', onAction: () => undoTrash(trashedIds) } : {}) })
    } catch (requestError) {
      setError(requestError.response?.data?.error || '批量删除失败')
    }
  }, [allowTrash, effectiveView, fetchFavoriteGroups, isMobilePage, refreshViewCounts, selectedKeys])

  const restoreSelected = useCallback(async () => {
    const taskIds = [...selectedKeys]
      .filter(token => token.startsWith('task-'))
      .map(token => Number(token.slice(5)))
      .filter(Number.isInteger)
    if (!taskIds.length) return
    try {
      const restored = new Set()
      for (let offset = 0; offset < taskIds.length; offset += 250) {
        const response = await axios.post('/api/tasks/bulk-restore', { ids: taskIds.slice(offset, offset + 250) })
        ;(response.data.restored_ids || []).forEach(taskId => restored.add(Number(taskId)))
      }
      announceMediaStatusChange()
      setTasks(previous => previous.filter(task => !restored.has(Number(task.id))))
      setTotal(previous => Math.max(0, previous - restored.size))
      setSelectedKeys(new Set())
      setSelectionUniverse(new Set())
      if (!isMobilePage) setSelectionMode(false)
      refreshViewCounts()
      setError('')
      setToast({ text: `已恢复 ${restored.size} 个任务，生成历史结果已恢复`, actionLabel: '查看', onAction: () => changeViewRef.current('all') })
    } catch (requestError) {
      setError(requestError.response?.data?.error || '批量恢复失败')
    }
  }, [isMobilePage, refreshViewCounts, selectedKeys])

  // MOB-TASKS-B-20261203: 「收藏」 in the phone selection bar (「取消收藏」 inside the 收藏 view). No bulk favorite
  // endpoint exists, so the per-task endpoint is called in small parallel batches; the list then reloads.
  const [bulkBusy, setBulkBusy] = useState(false)
  const favoriteSelected = useLiveCallback(async () => {
    const taskIds = [...selectedKeys].filter(token => token.startsWith('task-')).map(token => Number(token.slice(5))).filter(Number.isInteger)
    if (!taskIds.length) return
    if (taskIds.length > 200) {
      setError('一次最多收藏 200 个任务，请减少选择')
      return
    }
    const favorite = effectiveView !== 'favorite'
    setBulkBusy(true)
    try {
      for (let offset = 0; offset < taskIds.length; offset += 6) {
        await Promise.all(taskIds.slice(offset, offset + 6).map(taskId => axios.patch(`/api/tasks/${taskId}/favorite`, { favorite })))
      }
      if (!favorite) {
        setSelectedKeys(new Set())
        setSelectionUniverse(new Set())
      }
      await fetchTasks({ preserveLoaded: true })
      fetchFavoriteGroups()
      refreshViewCounts()
      setError('')
      setToast({ text: favorite ? `已收藏 ${taskIds.length} 个任务` : `已取消收藏 ${taskIds.length} 个任务` })
    } catch (requestError) {
      setError(requestError.response?.data?.error || '批量收藏失败')
      fetchTasks({ preserveLoaded: true })
    } finally {
      setBulkBusy(false)
    }
  })

  // MOB-TASKS-B-20261203: 「失败」 view → 「全部移到回收站（N）」. The ids come from the server-side select-all of
  // the current view (unloaded pages included); the dialog states the exact count before anything moves.
  const trashAllFailed = useLiveCallback(async () => {
    if (!failedView || bulkBusy) return
    setBulkBusy(true)
    try {
      let taskIds
      try {
        const response = await axios.get('/api/tasks/selection', { params: buildSelectionParams() })
        taskIds = (response.data.ids || []).map(Number).filter(Number.isInteger)
      } catch (requestError) {
        setError(requestError.response?.data?.error || '读取失败任务失败，未移动')
        return
      }
      if (!taskIds.length) {
        await fetchTasks()
        refreshViewCounts()
        return
      }
      const sample = taskIds.slice(0, 6).map(taskId => `#${taskId}`).join('、') + (taskIds.length > 6 ? ' 等' : '')
      const confirmed = await askConfirm({
        title: '全部移到回收站',
        message: `将「失败」中的 ${taskIds.length} 个任务（${sample}）全部移到回收站？它们在素材库“生成历史”中的结果会暂时隐藏，可在回收站恢复。`,
        confirmLabel: `移到回收站（${taskIds.length}）`,
      })
      if (!confirmed) return
      const moved = []
      for (let offset = 0; offset < taskIds.length; offset += 250) {
        const response = await axios.post('/api/tasks/bulk-delete', { ids: taskIds.slice(offset, offset + 250), permanent: false })
        ;(response.data.trashed_ids || response.data.deleted_ids || []).forEach(taskId => moved.push(Number(taskId)))
      }
      announceMediaStatusChange()
      setSelectedKey(null)
      setSelectedOverride(null)
      await fetchTasks()
      refreshViewCounts()
      setError('')
      setToast({
        text: `已将 ${moved.length} 个失败任务移到回收站，生成历史结果已隐藏`,
        ...(moved.length ? { actionLabel: '撤销', onAction: () => undoTrash(moved) } : {}),
      })
    } catch (requestError) {
      setError(requestError.response?.data?.error || '移到回收站失败')
      fetchTasks({ preserveLoaded: true })
      refreshViewCounts()
    } finally {
      setBulkBusy(false)
    }
  })

  const downloadSelected = useCallback(async (raw = false) => {
    const taskIds = [...selectedKeys]
      .filter(token => token.startsWith('task-'))
      .map(token => Number(token.slice(5)))
      .filter(Number.isInteger)
    if (!taskIds.length) return
    try {
      const response = await axios.post('/api/tasks/bulk-download', { ids: taskIds, raw }, { responseType: 'blob' })
      const disposition = response.headers['content-disposition'] || ''
      const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
      const plainName = disposition.match(/filename="?([^";]+)"?/i)?.[1]
      const timestamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
      const filename = encodedName ? decodeURIComponent(encodedName) : (plainName || `ink-traces-tasks-${timestamp}.zip`)
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setBulkDownloadMenuOpen(false)
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '批量下载失败')
    }
  }, [selectedKeys])

  const addSelectedToGroup = useCallback(async groupId => {
    const taskIds = [...selectedKeys]
      .filter(token => token.startsWith('task-'))
      .map(token => Number(token.slice(5)))
      .filter(Number.isInteger)
    if (!taskIds.length) return
    try {
      for (let offset = 0; offset < taskIds.length; offset += 250) {
        await axios.post('/api/tasks/bulk-favorite-groups', {
          ids: taskIds.slice(offset, offset + 250),
          group_ids: [groupId],
          mode: 'add',
        })
      }
      setBulkGroupMenuOpen(false)
      await fetchFavoriteGroups()
      fetchTasks()
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '批量收藏分组失败')
    }
  }, [fetchFavoriteGroups, fetchTasks, selectedKeys])

  const changeView = useCallback(nextView => {
    const targetView = (!allowTrash && nextView === 'trash') || (nextView === 'failed' && !isMobilePage) ? 'all' : nextView
    // MOB-TASKS-B-20261203: 全部 / 失败 / 回收站 are exclusive on the phone page — a status filter never carries over.
    if (isMobilePage && ['all', 'failed', 'trash'].includes(targetView)) {
      setFilters(previous => (previous.status ? { ...previous, status: '' } : previous))
    }
    if (targetView === effectiveView) return
    setTasks([])
    setTotal(0)
    setView(targetView)
    if (targetView !== 'favorite') setFavoriteGroup('all')
  }, [allowTrash, effectiveView, isMobilePage])
  const changeViewRef = useRef(changeView)
  changeViewRef.current = changeView

  const hasSearchOrFilters = Boolean(query.trim() || activeFilters.length)
  const emptyArtKind = hasSearchOrFilters
    ? 'empty-search'
    : effectiveView === 'trash'
      ? 'empty-trash'
      : effectiveView === 'favorite'
        ? 'empty-favorites'
        : effectiveView === 'active'
          ? 'empty-active'
          : 'empty-tasks'
  const emptyTitle = hasSearchOrFilters
    ? '没有匹配的任务'
    : failedView
      ? '没有失败的任务'
      : effectiveView === 'active'
      ? '没有正在生成的任务'
      : effectiveView === 'favorite'
        ? '当前收藏为空'
        : effectiveView === 'trash'
          ? '回收站为空'
          : mode === 'all'
            ? '还没有生成任务'
            : mode === 'video'
              ? '还没有视频任务'
              : mode === 'audio'
                ? '还没有音频任务'
                : mode === 'layer'
                  ? '还没有图层任务'
                  : '还没有图片任务'

  const filterFieldsContent = (
    <>
      {isMobilePage && (failedView || effectiveView === 'trash') ? null : isMobile ? (
        <ChipGroup label="状态" testId="mobile-filter-status-chips" options={STATUS_FILTER_OPTIONS} value={filters.status} onChange={value => setFilters(previous => ({ ...previous, status: value }))} />
      ) : (
        <label className="task-filter-field">
          <span>状态</span>
          <select aria-label="按任务状态筛选" value={filters.status} onChange={event => setFilters(previous => ({ ...previous, status: event.target.value }))}>
            {STATUS_FILTER_OPTIONS.map(option => <option key={option.value || 'all'} value={option.value}>{option.label}</option>)}
          </select>
        </label>
      )}
      {isMobile ? (
        <ChipGroup
          label="接口"
          testId="mobile-filter-provider-chips"
          options={[
            { value: '', label: '全部接口' },
            ...filterOptions.providers.map(provider => ({ value: provider, label: providerLabel(provider) })),
          ]}
          value={filters.provider}
          onChange={value => setFilters(previous => ({ ...previous, provider: value }))}
        />
      ) : (
        <label className="task-filter-field">
          <span>接口</span>
          <select aria-label="按任务端点筛选" value={filters.provider} onChange={event => setFilters(previous => ({ ...previous, provider: event.target.value }))}>
            <option value="">全部接口</option>
            {filterOptions.providers.map(provider => <option key={provider} value={provider}>{providerLabel(provider)}</option>)}
          </select>
        </label>
      )}
      {isMobile ? (
        <ChipGroup
          label="模型"
          testId="mobile-filter-model-chips"
          options={[
            { value: '', label: '全部模型' },
            ...filterOptions.models.map(model => ({ value: model, label: model })),
          ]}
          value={filters.model}
          onChange={value => setFilters(previous => ({ ...previous, model: value }))}
        />
      ) : (
        <label className="task-filter-field">
          <span>模型</span>
          <select aria-label="按任务模型筛选" value={filters.model} onChange={event => setFilters(previous => ({ ...previous, model: event.target.value }))}>
            <option value="">全部模型</option>
            {filterOptions.models.map(model => <option key={model} value={model}>{model}</option>)}
          </select>
        </label>
      )}
      {isMobile ? (
        <ChipGroup label="创建时间" testId="mobile-filter-date-chips" options={DATE_FILTER_OPTIONS} value={filters.dateRange} onChange={value => setFilters(previous => ({ ...previous, dateRange: value }))} />
      ) : (
        <label className="task-filter-field">
          <span>创建时间</span>
          <select aria-label="按任务日期筛选" value={filters.dateRange} onChange={event => setFilters(previous => ({ ...previous, dateRange: event.target.value }))}>
            {DATE_FILTER_OPTIONS.map(option => <option key={option.value || 'all'} value={option.value}>{option.label}</option>)}
          </select>
        </label>
      )}
    </>
  )

  const layoutMenuContent = (
    <>
      <div className="task-layout-heading">卡片尺寸</div>
      {CARD_SIZE_OPTIONS.map(option => (
        <button
          key={option.value}
          type="button"
          role="menuitemradio"
          aria-checked={cardSize === option.value}
          onClick={() => updateGalleryPreference('cardSize', option.value)}
          className="task-layout-option"
        >
          <span className="task-layout-check">{cardSize === option.value && <Check size={12} />}</span>
          {option.label}
        </button>
      ))}
      <div className="task-layout-divider" />
      <div className="task-layout-heading">卡片内容</div>
      {CARD_DETAIL_OPTIONS.map(option => (
        <button
          key={option.value}
          type="button"
          role="menuitemradio"
          aria-checked={cardDetails === option.value}
          onClick={() => updateGalleryPreference('cardDetails', option.value)}
          className="task-layout-option"
        >
          <span className="task-layout-check">{cardDetails === option.value && <Check size={12} />}</span>
          {option.label}
        </button>
      ))}
      <div className="task-layout-divider" />
      <div className="task-layout-heading flex items-center gap-1.5"><SortDesc size={11} /> 排序</div>
      {SORT_OPTIONS.map(option => (
        <button
          key={option.value}
          type="button"
          role="menuitemradio"
          aria-checked={cardSort === option.value}
          onClick={() => updateGalleryPreference('sort', option.value)}
          className="task-layout-option"
        >
          <span className="task-layout-check">{cardSort === option.value && <Check size={12} />}</span>
          {option.label}
        </button>
      ))}
    </>
  )

  const groupMenuContent = (
    <>
      <button type="button" role="menuitemradio" aria-checked={favoriteGroup === 'all'} onClick={() => { setFavoriteGroup('all'); setGroupMenuOpen(false) }} className="task-group-option">
        <span className="task-layout-check">{favoriteGroup === 'all' && <Check size={12} />}</span>
        <span className="truncate">全部收藏</span>
      </button>
      <button type="button" role="menuitemradio" aria-checked={favoriteGroup === 'ungrouped'} onClick={() => { setFavoriteGroup('ungrouped'); setGroupMenuOpen(false) }} className="task-group-option">
        <span className="task-layout-check">{favoriteGroup === 'ungrouped' && <Check size={12} />}</span>
        <span className="truncate">未分组</span>
      </button>
      {favoriteGroups.length > 0 && <div className="task-layout-divider" />}
      <div className="custom-scrollbar max-h-56 overflow-y-auto">
        {favoriteGroups.map(group => (
          <div key={group.id} className="task-group-row">
            {editingGroupId === group.id ? (
              <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={event => { event.preventDefault(); saveFavoriteGroup(group.id) }}>
                <input
                  value={editingGroupName}
                  onChange={event => setEditingGroupName(event.target.value)}
                  aria-label={`重命名分组 ${group.name}`}
                  autoFocus
                  maxLength={40}
                  className="task-group-input min-w-0 flex-1"
                />
                <IconButton label="保存分组名称" type="submit" className="btn-sm"><Check size={12} /></IconButton>
              </form>
            ) : (
              <>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={Number(favoriteGroup) === Number(group.id)}
                  onClick={() => { setFavoriteGroup(group.id); setGroupMenuOpen(false) }}
                  className="task-group-row-main"
                >
                  <span className="favorite-group-dot" data-color={group.color} />
                  <span className="min-w-0 flex-1 truncate">{group.name}</span>
                  <span className="tabular-nums text-xs text-fg-3">{group.task_count || 0}</span>
                </button>
                <IconButton label={`重命名分组 ${group.name}`} onClick={() => { setEditingGroupId(group.id); setEditingGroupName(group.name) }} className="size-7"><Pencil size={11} /></IconButton>
                <IconButton label={`删除分组 ${group.name}`} onClick={() => removeFavoriteGroup(group)} className="size-7 hover:text-danger"><Trash2 size={11} /></IconButton>
              </>
            )}
          </div>
        ))}
      </div>
      <div className="task-layout-divider" />
      <div className="favorite-group-swatches" role="radiogroup" aria-label="新分组颜色">
        {GROUP_COLORS.map(color => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-label={`${color} 分组颜色`}
            aria-checked={newGroupColor === color}
            onClick={() => setNewGroupColor(color)}
            className="favorite-group-swatch"
            data-color={color}
          >
            {newGroupColor === color && <Check size={10} />}
          </button>
        ))}
      </div>
      <form onSubmit={createFavoriteGroup} className="flex items-center gap-1.5 p-1">
        <input value={newGroupName} onChange={event => setNewGroupName(event.target.value)} maxLength={40} aria-label="新收藏分组名称" placeholder="新分组" className="task-group-input min-w-0 flex-1" />
        <IconButton label="创建收藏分组" type="submit" disabled={!newGroupName.trim()} className="btn-sm"><FolderPlus size={13} /></IconButton>
      </form>
    </>
  )

  const slottedHeader = Boolean(useHeaderSlot && headerSlotReady)
  const compactToolbarButtons = (
    <>
      <IconButton
        label={compactSearchOpen ? '收起搜索' : '搜索任务'}
        aria-expanded={compactSearchOpen}
        data-testid="mobile-compact-search-toggle"
        onClick={() => {
          setCompactSearchOpen(open => !open)
          setFilterMenuOpen(false)
          setLayoutMenuOpen(false)
          setGroupMenuOpen(false)
        }}
        className={`task-compact-icon-btn ${slottedHeader ? 'task-header-slot-btn' : ''} ${compactSearchOpen || query.trim() ? 'is-active' : ''}`.trim()}
      >
        <Search size={16} />
        {query.trim() && (
          <span className="task-compact-dot" data-testid="mobile-compact-search-dot" aria-hidden="true" />
        )}
      </IconButton>
      <IconButton
        label="筛选任务"
        aria-haspopup="dialog"
        aria-expanded={filterMenuOpen}
        data-testid="mobile-compact-filter-toggle"
        onClick={() => {
          setFilterMenuOpen(open => !open)
          setLayoutMenuOpen(false)
          setGroupMenuOpen(false)
        }}
        className={`task-compact-icon-btn ${slottedHeader ? 'task-header-slot-btn' : ''} ${filterMenuOpen || activeFilters.length > 0 ? 'is-active' : ''}`.trim()}
      >
        <Filter size={16} />
        {activeFilters.length > 0 && (
          <span className="task-compact-dot" data-testid="mobile-compact-filter-dot" aria-hidden="true" />
        )}
      </IconButton>
      {isMobilePage && (
        // TASK-REFRESH-20261223: same as the desktop button, but the pages already loaded (and the scroll position) stay.
        <IconButton
          label="刷新任务"
          aria-busy={loading}
          data-testid="mobile-compact-refresh"
          onClick={() => { fetchTasks({ preserveLoaded: true }); refreshViewCounts() }}
          className={`task-compact-icon-btn ${slottedHeader ? 'task-header-slot-btn' : ''}`.trim()}
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </IconButton>
      )}
      {isMobilePage ? (
        <button
          type="button"
          aria-label="批量选择任务"
          title="批量选择（也可长按一行）"
          aria-pressed={selectionMode}
          data-testid="mobile-compact-select-toggle"
          onClick={toggleSelectionMode}
          className={`btn task-compact-text-btn ${slottedHeader ? 'task-header-slot-select' : ''}`.trim()}
        >
          <ListChecks size={15} aria-hidden="true" />
          <span>选择</span>
        </button>
      ) : (
        <IconButton
          label="批量选择任务"
          aria-pressed={selectionMode}
          data-testid="mobile-compact-select-toggle"
          onClick={toggleSelectionMode}
          className="task-compact-icon-btn"
        >
          <ListChecks size={16} />
        </IconButton>
      )}
    </>
  )

  return (
    <div
      className={`task-gallery relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden ${isCompactMobile ? 'is-compact-mobile' : ''}`}
      data-card-size={cardSize}
      data-card-details={cardDetails}
      data-compact-mobile={isCompactMobile ? 'true' : undefined}
      data-mobile-page={isMobilePage ? 'true' : undefined}
      data-header-slotted={slottedHeader ? 'true' : undefined}
      data-selection-bar={isMobilePage && selectionMode ? 'true' : undefined}
      data-task-view={isMobilePage ? effectiveView : undefined}
      data-mode={mode}
      data-tablet-split={isTabletSplit ? 'true' : undefined}
    >
      {useHeaderSlot && (
        <MobileHeaderSlot active={useHeaderSlot}>
          {selectionMode ? (
            <button
              type="button"
              aria-label="退出批量选择"
              data-testid="task-selection-done"
              onClick={toggleSelectionMode}
              className="btn task-compact-text-btn task-header-slot-done is-done"
            >
              完成
            </button>
          ) : (
            <div className="task-header-slot-actions" data-testid="task-header-slot-actions">
              {typeTabs && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={typeSheetOpen}
                  data-testid="task-type-chip"
                  onClick={() => setTypeSheetOpen(true)}
                  className={`task-header-slot-type ${typeTab && typeTab !== 'all' ? 'is-active' : ''}`}
                >
                  <TaskTypeIcon type={typeTab && typeTab !== 'all' ? typeTab : 'all'} size={16} />
                  <span>{typeTab && typeTab !== 'all' ? taskTypeLabel(typeTab) : '类型'}</span>
                  <ChevronDown size={11} aria-hidden="true" />
                </button>
              )}
              {compactToolbarButtons}
            </div>
          )}
        </MobileHeaderSlot>
      )}
      <SplitListColumn split={isTabletSplit}>
      {isCompactMobile ? (
        <>
          {typeTabs && !selectionMode && !isMobilePage && (
            <div className="task-compact-type-row" data-testid="mobile-task-type-chips">{typeTabs}</div>
          )}
          <div
            data-testid="mobile-compact-gallery-bar"
            className={`task-gallery-toolbar task-gallery-compact-bar liquid-glass ${selectionMode ? 'task-gallery-toolbar-selection' : ''}`}
          >
            {selectionMode ? (
              <>
                {isMobilePage && !slottedHeader && (
                  <button
                    type="button"
                    aria-label="退出批量选择"
                    data-testid="task-selection-done"
                    onClick={toggleSelectionMode}
                    className="btn task-compact-text-btn is-done"
                  >
                    完成
                  </button>
                )}
                <div data-testid="selection-summary" className="task-selection-summary task-compact-selection-summary tabular-nums text-xs text-fg-2">
                  已选 <span className="text-accent">{selectedKeys.size}</span>
                  <span className="text-fg-3/60">/</span>
                  <span className="text-fg-3">{categoryTotal}</span>
                </div>
                {isMobilePage && slottedHeader && (
                  <span className="task-selection-hint">点按条目切换选择</span>
                )}
                {!isMobilePage && (
                <div className="task-compact-actions task-compact-selection-actions">
                  <IconButton
                    label="退出批量选择"
                    aria-pressed={selectionMode}
                    onClick={toggleSelectionMode}
                    className="task-compact-icon-btn is-active"
                  >
                    <X size={16} />
                  </IconButton>
                  <IconButton
                    label={allCategorySelected ? '取消全选' : '全选当前分类'}
                    onClick={toggleSelectAll}
                    disabled={selectingAll || categoryTotal === 0}
                    className={`task-compact-icon-btn ${allCategorySelected ? 'is-active' : ''}`}
                  >
                    <CheckCheck size={16} className={selectingAll ? 'animate-pulse' : ''} />
                  </IconButton>
                  <IconButton
                    label={selectedTaskCount >= 2 && selectedTaskCount <= 4 ? '对比已选任务' : '选择 2 到 4 个任务进行对比'}
                    onClick={openSelectedComparison}
                    disabled={compareLoading || selectedTaskCount < 2 || selectedTaskCount > 4}
                    className="task-compact-icon-btn"
                  >
                    <Columns3 size={16} className={compareLoading ? 'animate-pulse' : ''} />
                  </IconButton>
                  {mode === 'image' ? (
                    <IconButton
                      label="下载已选任务结果"
                      aria-haspopup="dialog"
                      aria-expanded={bulkDownloadMenuOpen}
                      onClick={() => setBulkDownloadMenuOpen(open => !open)}
                      disabled={selectedTaskCount === 0}
                      className={`task-compact-icon-btn ${bulkDownloadMenuOpen ? 'is-active' : ''}`}
                    >
                      <Download size={16} />
                    </IconButton>
                  ) : (
                    <IconButton
                      label="下载已选任务结果"
                      onClick={() => downloadSelected(false)}
                      disabled={selectedTaskCount === 0}
                      className="task-compact-icon-btn"
                    >
                      <Download size={16} />
                    </IconButton>
                  )}
                  {effectiveView !== 'trash' && favoriteGroups.length > 0 && (
                    <IconButton
                      label="将已选任务加入收藏分组"
                      aria-haspopup="dialog"
                      aria-expanded={bulkGroupMenuOpen}
                      onClick={() => setBulkGroupMenuOpen(open => !open)}
                      disabled={selectedTaskCount === 0}
                      className={`task-compact-icon-btn ${bulkGroupMenuOpen ? 'is-active' : ''}`}
                    >
                      <FolderHeart size={16} />
                    </IconButton>
                  )}
                  {effectiveView !== 'trash' && (
                    <IconButton
                      label="已选任务结果复制到文件夹"
                      onClick={moveSelectedResults}
                      disabled={selectedTaskCount === 0 || collectingMedia}
                      className="task-compact-icon-btn"
                    >
                      <FolderInput size={16} />
                    </IconButton>
                  )}
                  {allowTrash && effectiveView === 'trash' && (
                    <IconButton
                      label="恢复已选任务"
                      onClick={restoreSelected}
                      disabled={selectedTaskCount === 0}
                      className="task-compact-icon-btn"
                    >
                      <ArchiveRestore size={16} />
                    </IconButton>
                  )}
                  <IconButton
                    label={allowTrash && effectiveView === 'trash' ? '彻底删除已选任务' : '将已选任务移到回收站'}
                    onClick={deleteSelected}
                    disabled={!selectedKeys.size}
                    className="task-compact-icon-btn hover:text-danger"
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </div>
                )}
              </>
            ) : (
              <>
                <div className="task-compact-views" role="group" aria-label="任务视图">
                  <button
                    type="button"
                    aria-pressed={effectiveView === 'all' && !failedChipActive}
                    data-testid="task-status-chip-all"
                    onClick={() => changeView('all')}
                    className={`task-compact-pill ${effectiveView === 'all' && !failedChipActive ? 'is-active' : ''}`}
                  >
                    <span>全部</span>
                    {isMobilePage ? chipCount('all') > 0 && (
                      <span className="task-compact-pill-count" data-testid="task-status-chip-all-count">{chipCount('all')}</span>
                    ) : scopeReady && effectiveView === 'all' && categoryTotal > 0 && (
                      <span className="task-compact-pill-count">{categoryTotal}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-pressed={effectiveView === 'favorite'}
                    data-testid="task-status-chip-favorite"
                    onClick={() => changeView('favorite')}
                    className={`task-compact-pill ${effectiveView === 'favorite' ? 'is-active' : ''}`}
                  >
                    <span>收藏</span>
                    {isMobilePage ? chipCount('favorite') > 0 && (
                      <span className="task-compact-pill-count" data-testid="task-status-chip-favorite-count">{chipCount('favorite')}</span>
                    ) : scopeReady && effectiveView === 'favorite' && categoryTotal > 0 && (
                      <span className="task-compact-pill-count">{categoryTotal}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-pressed={effectiveView === 'active'}
                    onClick={() => changeView('active')}
                    data-active-count={activeIndicatorCount || undefined}
                    className={`task-compact-pill ${effectiveView === 'active' ? 'is-active' : ''} ${activeIndicatorCount > 0 ? 'has-live' : ''}`}
                  >
                    {activeIndicatorCount > 0 && (
                      <span className="task-compact-live-dot" data-testid="mobile-compact-active-dot" aria-hidden="true" />
                    )}
                    <span>进行中</span>
                    {activeIndicatorCount > 0 && (
                      <span className="task-compact-pill-count is-live">{activeIndicatorCount}</span>
                    )}
                  </button>
                  {isMobilePage && (
                    <button
                      type="button"
                      aria-pressed={failedChipActive}
                      data-testid="task-status-chip-failed"
                      onClick={() => changeView(failedChipActive ? 'all' : 'failed')}
                      className={`task-compact-pill ${failedChipActive ? 'is-active' : ''}`}
                    >
                      <span>失败</span>
                      {chipCount('failed') > 0 && (
                        <span className="task-compact-pill-count is-failed" data-testid="task-status-chip-failed-count">{chipCount('failed')}</span>
                      )}
                    </button>
                  )}
                  {allowTrash && (
                    <button
                      type="button"
                      aria-pressed={effectiveView === 'trash'}
                      data-testid="task-status-chip-trash"
                      onClick={() => changeView('trash')}
                      className={`task-compact-pill ${effectiveView === 'trash' ? 'is-active' : ''}`}
                    >
                      <span>回收站</span>
                      {isMobilePage ? chipCount('trash') > 0 && (
                        <span className="task-compact-pill-count" data-testid="task-status-chip-trash-count">{chipCount('trash')}</span>
                      ) : scopeReady && effectiveView === 'trash' && categoryTotal > 0 && (
                        <span className="task-compact-pill-count">{categoryTotal}</span>
                      )}
                    </button>
                  )}
                </div>
                {!slottedHeader && (
                <div className="task-compact-actions">
                  {isMobilePage && typeTabs && (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={typeSheetOpen}
                      data-testid="task-type-chip"
                      onClick={() => setTypeSheetOpen(true)}
                      className={`task-compact-pill task-type-chip ${typeTab && typeTab !== 'all' ? 'is-active' : ''}`}
                    >
                      <TaskTypeIcon type={typeTab && typeTab !== 'all' ? typeTab : 'all'} size={16} />
                      <span>{typeTab && typeTab !== 'all' ? taskTypeLabel(typeTab) : '类型'}</span>
                      <ChevronDown size={11} aria-hidden="true" />
                    </button>
                  )}
                  {compactToolbarButtons}
                </div>
                )}
              </>
            )}
          </div>
          {!selectionMode && compactSearchOpen && (
            <div className="task-compact-search-row" data-testid="mobile-compact-search-row">
              <div className="task-compact-search-box">
                <Search size={14} className="task-compact-search-icon" aria-hidden="true" />
                <input
                  ref={compactSearchInputRef}
                  type="search"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      setCompactSearchOpen(false)
                    }
                  }}
                  aria-label="搜索任务画廊"
                  placeholder="搜索提示词 / 任务 ID"
                  className="glass-input task-compact-search-input"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => {
                      setQuery('')
                      compactSearchInputRef.current?.focus({ preventScroll: true })
                    }}
                    className="task-compact-search-clear"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          )}
          {!selectionMode && effectiveView === 'favorite' && (favoriteGroups.length > 0 || favoriteGroup !== 'all') && (
            <div className="task-compact-group-row">
              <button
                type="button"
                aria-label="筛选收藏分组"
                aria-haspopup="dialog"
                aria-expanded={groupMenuOpen}
                onClick={() => {
                  setGroupMenuOpen(open => !open)
                  setFilterMenuOpen(false)
                  setLayoutMenuOpen(false)
                }}
                className="favorite-group-filter task-compact-group-trigger"
              >
                <FolderHeart size={13} />
                <span className="truncate">{favoriteGroupLabel}</span>
                <ChevronRight size={12} className={`transition-transform ${groupMenuOpen ? 'rotate-90' : ''}`} />
              </button>
            </div>
          )}
        </>
      ) : (
      <div className={`task-gallery-toolbar liquid-glass flex min-h-[44px] shrink-0 flex-wrap items-center gap-2 px-3 py-1 ${selectionMode ? 'task-gallery-toolbar-selection' : ''}`}>
        {typeTabs ? (
          // UI-W1-TASKS-20261203: global task center merges its type tabs into this single toolbar row.
          <div className="task-gallery-type-slot flex shrink-0 items-center gap-2" data-testid="task-toolbar-type-slot">
            {typeTabs}
            <span className="task-gallery-count tabular-nums text-xs font-normal" aria-label={`当前分类共 ${categoryTotal} 个任务`}>{categoryTotal}</span>
          </div>
        ) : (
          <div className="task-gallery-title flex shrink-0 items-center gap-2 text-sm font-semibold text-fg-1">
            <TaskTypeIcon type={mode} />
            {taskTypeLabel(mode)}任务
            <span className="task-gallery-count tabular-nums text-xs font-normal">{categoryTotal}</span>
          </div>
        )}
        {selectionMode ? (
          <div data-testid="selection-summary" className="task-selection-summary ml-3 shrink-0 tabular-nums text-xs text-fg-2">
            已选 <span className="text-accent">{selectedKeys.size}</span>
            <span className="text-fg-3/60">{' / '}</span>
            <span className="text-xs text-fg-3">共 {categoryTotal}</span>
          </div>
        ) : (
          <div ref={slideViews} className="task-view-segment ml-1 flex shrink-0 items-center gap-1" role="group" aria-label="任务视图">
            <button type="button" aria-pressed={effectiveView === 'all'} onClick={() => changeView('all')} className={`task-view-button ${effectiveView === 'all' ? 'task-view-button-active' : ''}`}>全部</button>
            <button type="button" aria-pressed={effectiveView === 'favorite'} onClick={() => changeView('favorite')} className={`task-view-button ${effectiveView === 'favorite' ? 'task-view-button-active' : ''}`}><Heart size={12} /> 收藏</button>
            <button type="button" aria-pressed={effectiveView === 'active'} onClick={() => changeView('active')} className={`task-view-button ${effectiveView === 'active' ? 'task-view-button-active' : ''}`}><LoaderCircle size={12} /> 进行中</button>
            {allowTrash && (
              <button type="button" aria-pressed={effectiveView === 'trash'} onClick={() => changeView('trash')} className={`task-view-button ${effectiveView === 'trash' ? 'task-view-button-active' : ''}`}><Trash2 size={12} /> 回收站</button>
            )}
          </div>
        )}
        {!selectionMode && effectiveView === 'favorite' && (
          <div ref={groupMenuRef} className="relative">
            <button
              type="button"
              aria-label="筛选收藏分组"
              aria-haspopup="menu"
              aria-expanded={groupMenuOpen}
              onClick={() => {
                setGroupMenuOpen(open => !open)
                setFilterMenuOpen(false)
                setLayoutMenuOpen(false)
              }}
              className="favorite-group-filter"
            >
              <FolderHeart size={13} />
              <span className="max-w-24 truncate">{favoriteGroupLabel}</span>
              <ChevronRight size={12} className={`transition-transform ${groupMenuOpen ? 'rotate-90' : ''}`} />
            </button>
            {!isMobile && (
              <AnimatePresence>
                {groupMenuOpen && (
                  <motion.div
                    role="menu"
                    aria-label="收藏分组"
                    className="task-group-menu absolute left-0 top-[calc(100%+8px)] z-50 w-64 p-2"
                    initial={{ opacity: 0, y: -5, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  >
                    {groupMenuContent}
                  </motion.div>
                )}
              </AnimatePresence>
            )}
          </div>
        )}
        <div className="task-gallery-toolbar-right ml-auto flex max-w-full shrink-0 items-center justify-end gap-1.5">
        {!selectionMode && (
          <div className="task-gallery-search relative w-[152px] min-w-[128px] shrink-0">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 z-10 -translate-y-1/2 text-fg-3" />
            <input value={query} onChange={event => setQuery(event.target.value)} aria-label="搜索任务画廊" placeholder="搜索任务 / ID" className="glass-input h-[30px] w-full pl-8 pr-2 text-xs outline-none" />
          </div>
        )}
        {!selectionMode && (
          <div ref={filterMenuRef} className="relative shrink-0">
            <IconButton
              label="筛选任务"
              aria-haspopup={isMobile ? 'dialog' : 'menu'}
              aria-expanded={filterMenuOpen}
              onClick={() => {
                setFilterMenuOpen(open => !open)
                setLayoutMenuOpen(false)
                setGroupMenuOpen(false)
              }}
              className={filterMenuOpen || activeFilters.length ? 'text-fg-2' : ''}
            >
              <Filter size={15} />
              {activeFilters.length > 0 && <span className="task-filter-count">{activeFilters.length}</span>}
            </IconButton>
            {!isMobile && (
              <AnimatePresence>
                {filterMenuOpen && (
                  <motion.div
                    role="menu"
                    aria-label="任务筛选"
                    className="task-filter-menu absolute right-0 top-[calc(100%+8px)] z-50 w-72 p-3"
                    initial={{ opacity: 0, y: -5, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  >
                    <div className="mb-3 flex items-center gap-2">
                      <Filter size={13} className="text-fg-2" />
                      <span className="text-xs font-semibold text-fg-1">筛选任务</span>
                      <button type="button" onClick={clearFilters} disabled={!activeFilters.length} className="ml-auto text-xs text-fg-3 hover:text-fg-1 disabled:opacity-35">全部清除</button>
                    </div>
                    {filterFieldsContent}
                  </motion.div>
                )}
              </AnimatePresence>
            )}
          </div>
        )}
        <div ref={layoutMenuRef} className="relative shrink-0">
          <IconButton
            label="任务卡片布局"
            aria-haspopup={isMobile ? 'dialog' : 'menu'}
            aria-expanded={layoutMenuOpen}
            onClick={() => {
              setLayoutMenuOpen(open => !open)
              setFilterMenuOpen(false)
              setGroupMenuOpen(false)
            }}
            className={layoutMenuOpen ? 'text-accent' : ''}
          >
            <LayoutGrid size={15} />
          </IconButton>
          {!isMobile && (
            <AnimatePresence>
              {layoutMenuOpen && (
                <motion.div
                  role="menu"
                  aria-label="任务卡片布局设置"
                  className="task-layout-menu absolute right-0 top-[calc(100%+8px)] z-50 w-48 p-2"
                  initial={{ opacity: 0, y: -5, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.98 }}
                >
                  {layoutMenuContent}
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </div>
        <IconButton
          label={selectionMode ? '退出批量选择' : '批量选择任务'}
          aria-pressed={selectionMode}
          onClick={toggleSelectionMode}
          className={`shrink-0 ${selectionMode ? 'text-accent' : ''}`}
        >
          {selectionMode ? <X size={15} /> : <ListChecks size={15} />}
        </IconButton>
        {selectionMode ? (
          <>
            <IconButton
              label={allCategorySelected ? '取消全选' : '全选当前分类'}
              onClick={toggleSelectAll}
              disabled={selectingAll || categoryTotal === 0}
              className={allCategorySelected ? 'text-accent' : ''}
            >
              <CheckCheck size={15} className={selectingAll ? 'animate-pulse' : ''} />
            </IconButton>
            <IconButton
              label={selectedTaskCount >= 2 && selectedTaskCount <= 4 ? '对比已选任务' : '选择 2 到 4 个任务进行对比'}
              onClick={openSelectedComparison}
              disabled={compareLoading || selectedTaskCount < 2 || selectedTaskCount > 4}
              className="hover:text-fg-2"
            >
              <Columns3 size={15} className={compareLoading ? 'animate-pulse' : ''} />
            </IconButton>
            {mode === 'image' ? (
              <div ref={bulkDownloadMenuRef} className="relative">
                <IconButton
                  label="下载已选任务结果"
                  aria-haspopup={isMobile ? 'dialog' : 'menu'}
                  aria-expanded={bulkDownloadMenuOpen}
                  onClick={() => setBulkDownloadMenuOpen(open => !open)}
                  disabled={selectedTaskCount === 0}
                  className={bulkDownloadMenuOpen ? 'text-accent' : ''}
                >
                  <Download size={15} />
                </IconButton>
                {!isMobile && (
                  <AnimatePresence>
                    {bulkDownloadMenuOpen && (
                      <motion.div
                        role="menu"
                        aria-label="批量图片下载选项"
                        className="task-layout-menu absolute right-0 top-[calc(100%+8px)] z-50 w-48 p-2"
                        initial={{ opacity: 0, y: -5, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -4, scale: 0.98 }}
                      >
                        <button type="button" role="menuitem" onClick={() => downloadSelected(false)} className="task-group-option">
                          <Download size={14} /> 带生成参数
                        </button>
                        <button type="button" role="menuitem" onClick={() => downloadSelected(true)} className="task-group-option">
                          <ImageIcon size={14} /> 原始生成图
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                )}
              </div>
            ) : (
              <IconButton
                label="下载已选任务结果"
                onClick={() => downloadSelected(false)}
                disabled={selectedTaskCount === 0}
              >
                <Download size={15} />
              </IconButton>
            )}
            {effectiveView !== 'trash' && favoriteGroups.length > 0 && (
              <div ref={bulkGroupMenuRef} className="relative">
                <IconButton
                  label="将已选任务加入收藏分组"
                  aria-haspopup={isMobile ? 'dialog' : 'menu'}
                  aria-expanded={bulkGroupMenuOpen}
                  onClick={() => setBulkGroupMenuOpen(open => !open)}
                  disabled={selectedTaskCount === 0}
                  className={bulkGroupMenuOpen ? 'text-fg-2' : ''}
                >
                  <FolderHeart size={15} />
                </IconButton>
                {!isMobile && (
                  <AnimatePresence>
                    {bulkGroupMenuOpen && (
                      <motion.div
                        role="menu"
                        aria-label="批量加入收藏分组"
                        className="task-group-menu absolute right-0 top-[calc(100%+8px)] z-50 w-52 p-2"
                        initial={{ opacity: 0, y: -5, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -4, scale: 0.98 }}
                      >
                        <div className="task-layout-heading">加入分组</div>
                        {favoriteGroups.map(group => (
                          <button key={group.id} type="button" role="menuitem" onClick={() => addSelectedToGroup(group.id)} className="task-group-option">
                            <span className="favorite-group-dot" data-color={group.color} />
                            <span className="truncate">{group.name}</span>
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                )}
              </div>
            )}
            {effectiveView !== 'trash' && (
              <IconButton label="已选任务结果复制到文件夹" onClick={moveSelectedResults} disabled={selectedTaskCount === 0 || collectingMedia}>
                <FolderInput size={15} />
              </IconButton>
            )}
            {allowTrash && effectiveView === 'trash' && (
              <IconButton label="恢复已选任务" onClick={restoreSelected} disabled={selectedTaskCount === 0}>
                <ArchiveRestore size={15} />
              </IconButton>
            )}
            <IconButton
              label={allowTrash && effectiveView === 'trash' ? '彻底删除已选任务' : '将已选任务移到回收站'}
              onClick={deleteSelected}
              disabled={!selectedKeys.size}
              className="hover:text-danger"
            >
              <Trash2 size={15} />
            </IconButton>
          </>
        ) : (
          <IconButton label="刷新任务" className="shrink-0" onClick={() => fetchTasks()}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /></IconButton>
        )}
        </div>
      </div>
      )}

      {!selectionMode && allowTrash && effectiveView === 'trash' && (
        <div
          className="task-trash-strip flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-black/25 px-3 py-1.5"
          data-testid="task-trash-strip"
          role="region"
          aria-label="回收站操作"
        >
          <span className="text-xs text-fg-3">
            {mode === 'all'
              ? '当前显示全部类型回收站；回收站中任务的「生成历史」结果已隐藏，恢复任务可重新可见。'
              : '回收站中任务的「生成历史」结果已隐藏，恢复任务可重新可见。'}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <EmptyTrashButton key={mode} mode={mode} revision={total} onEmptied={fetchTasks} />
          </div>
        </div>
      )}

      {!selectionMode && failedView && (
        <div className="task-failed-strip" data-testid="task-failed-strip" role="region" aria-label="失败任务操作">
          <span className="task-failed-strip-text">{scopeReady ? `共 ${categoryTotal} 个失败任务` : '正在统计失败任务…'}</span>
          <button
            type="button"
            className="btn btn-secondary task-failed-trash-all"
            data-testid="task-failed-trash-all"
            onClick={trashAllFailed}
            disabled={!scopeReady || categoryTotal === 0 || bulkBusy}
          >
            <Trash2 size={15} aria-hidden="true" />
            全部移到回收站（{scopeReady ? categoryTotal : 0}）
          </button>
        </div>
      )}

      {!selectionMode && activeFilters.length > 0 && (
        <div className="task-filter-strip flex h-10 shrink-0 items-center gap-2 px-3" aria-label="已应用筛选">
          <span className="flex items-center gap-1.5 text-xs text-fg-3"><Filter size={11} /> 已筛选</span>
          {activeFilters.map(filter => (
            <button
              key={filter.key}
              type="button"
              aria-label={`移除筛选 ${filter.label}`}
              onClick={() => setFilters(previous => ({ ...previous, [filter.key]: '' }))}
              className="task-filter-chip"
            >
              <span className="max-w-36 truncate">{filter.label}</span><X size={11} />
            </button>
          ))}
          <button type="button" onClick={clearFilters} className="ml-auto text-xs text-fg-3 hover:text-fg-1">清除全部</button>
        </div>
      )}

      <div className="custom-scrollbar flex-1 overflow-y-auto p-3">
        {error && (
          <div role="alert" className="mb-3 flex min-h-9 items-center gap-2 rounded border border-danger/25 bg-danger/10 px-3 text-xs text-danger">
            <AlertTriangle size={13} /> {error}
          </div>
        )}
        {libraryNotice && (
          <div role="status" className="mb-3 flex min-h-9 items-center gap-2 rounded border border-line bg-white/5 px-3 text-xs text-fg-1" data-testid="task-library-notice">
            {libraryNotice}
            <button type="button" aria-label="关闭提示" title="关闭提示" onClick={event => {
              const container = event.currentTarget.closest('section, aside, .flex.h-full') || document
              setLibraryNotice('')
              requestAnimationFrame(() => {
                const target = container.querySelector('button[aria-label="刷新任务"]:not(:disabled), button[aria-label="批量选择任务"]:not(:disabled), button:not(:disabled)')
                target?.focus({ preventScroll: true })
              })
            }} className="ml-auto text-fg-3 hover:text-fg-1"><X size={12} /></button>
          </div>
        )}
        <TaskCardList
          items={visibleItems}
          loading={showSkeleton}
          detailed={isMobilePage || cardDetails === 'detailed'}
          showTypeBadge={showTypeBadge}
          rowLayout={mode === 'audio'}
          rowList={isMobilePage}
          compactTouch={isTabletSplit}
          activeKey={isTabletSplit ? selectedKey : null}
          selectionMode={selectionMode}
          selectedKeys={selectedKeys}
          onOpen={openItem}
          onToggleSelection={toggleSelection}
          onFavorite={toggleFavorite}
          onCancel={cancelTask}
          onDelete={isMobilePage ? quickDeleteTask : deleteTask}
          onRestore={restoreTask}
          onReveal={revealTaskResults}
          onMove={moveTaskResults}
          onLongPressSelect={isMobilePage ? enterSelectionWith : null}
          swipeActions={isMobilePage}
          quickTrash={isMobilePage && effectiveView !== 'trash'}
          trash={allowTrash && effectiveView === 'trash'}
        />
        {!effectiveLoading && visibleItems.length === 0 && (
          <div className="task-empty-state" data-empty-kind={emptyArtKind}>
            <TaskEmptyArt kind={emptyArtKind} className="mb-1" />
            <div className="text-sm font-medium text-fg-1">{emptyTitle}</div>
            {isMobilePage ? (
              <p className="task-empty-hint">
                {hasSearchOrFilters ? '换个关键词或调整筛选条件。'
                  : effectiveView === 'trash' ? '移到回收站的任务会显示在这里。'
                  : effectiveView === 'favorite' ? '在任务行左滑，点「收藏」后可在这里查看。'
                  : effectiveView === 'active' || failedView ? '可以返回全部任务查看其他结果。'
                  : '在创作或画布提交后，到这里查看进度和结果。'}
              </p>
            ) : (
              <div className="tabular-nums text-xs text-fg-3">{hasSearchOrFilters ? '筛选结果 0 条' : `${mode === 'all' ? '全部' : ({ image: '图片', video: '视频', audio: '音频', layer: '图层' })[mode] || ''}任务 0 条`}</div>
            )}
            {hasSearchOrFilters && (
              <button type="button" onClick={clearSearchAndFilters} className="btn btn-secondary btn-sm mt-2">清除筛选</button>
            )}
            {isMobilePage && !hasSearchOrFilters && effectiveView !== 'all' && (
              <button type="button" onClick={() => changeView('all')} className="btn btn-secondary mt-2">查看全部任务</button>
            )}
          </div>
        )}
        {scopeReady && !selectionMode && tasks.length < total && (
          <button
            type="button"
            disabled={loading}
            onClick={() => fetchTasks({ append: true, offset: tasks.length })}
            className="btn btn-secondary btn-sm mx-auto mt-3 min-w-40"
          >
            {loading ? '加载中' : `加载更多 (${tasks.length}/${total})`}
          </button>
        )}
      </div>
      {isMobilePage && selectionMode && (
        <div className="task-selection-bar" role="toolbar" aria-label="批量操作" data-testid="task-selection-bar">
          <button type="button" className="task-selection-bar-btn" data-testid="task-selection-bar-all" onClick={toggleSelectAll} disabled={selectingAll || categoryTotal === 0} aria-pressed={allCategorySelected}>
            <CheckCheck size={19} aria-hidden="true" className={selectingAll ? 'animate-pulse' : ''} />
            <span>{allCategorySelected ? '取消全选' : `全选（${categoryTotal}）`}</span>
          </button>
          {allowTrash && effectiveView === 'trash' ? (
            <>
              <button type="button" className="task-selection-bar-btn" data-testid="task-selection-bar-restore" onClick={restoreSelected} disabled={selectedTaskCount === 0}>
                <ArchiveRestore size={19} aria-hidden="true" />
                <span>恢复{selectedTaskCount ? `（${selectedTaskCount}）` : ''}</span>
              </button>
              <button type="button" className="task-selection-bar-btn is-danger" data-testid="task-selection-bar-delete" onClick={deleteSelected} disabled={!selectedKeys.size}>
                <Trash2 size={19} aria-hidden="true" />
                <span>彻底删除{selectedKeys.size ? `（${selectedKeys.size}）` : ''}</span>
              </button>
            </>
          ) : (
            <>
              <button type="button" className="task-selection-bar-btn" data-testid="task-selection-bar-favorite" onClick={favoriteSelected} disabled={selectedTaskCount === 0 || bulkBusy}>
                <Heart size={19} aria-hidden="true" />
                <span>{effectiveView === 'favorite' ? '取消收藏' : '收藏'}</span>
              </button>
              <button type="button" className="task-selection-bar-btn" data-testid="task-selection-bar-copy" onClick={moveSelectedResults} disabled={selectedTaskCount === 0 || collectingMedia}>
                <FolderInput size={19} aria-hidden="true" />
                <span>复制到文件夹</span>
              </button>
              <button type="button" className="task-selection-bar-btn is-danger" data-testid="task-selection-bar-delete" onClick={deleteSelected} disabled={!selectedKeys.size}>
                <Trash2 size={19} aria-hidden="true" />
                <span>移到回收站{selectedKeys.size ? `（${selectedKeys.size}）` : ''}</span>
              </button>
              <button
                type="button"
                className="task-selection-bar-btn"
                data-testid="task-selection-bar-more"
                aria-haspopup="dialog"
                aria-expanded={bulkMoreOpen}
                onClick={() => setBulkMoreOpen(true)}
                disabled={selectedTaskCount === 0}
              >
                <MoreHorizontal size={19} aria-hidden="true" />
                <span>更多</span>
              </button>
            </>
          )}
        </div>
      )}
      </SplitListColumn>

      {isTabletSplit && (
        <div className="task-split-detail" data-testid="task-split-detail">
          {selectedItem ? (
            <TaskDetailModal
              docked
              item={selectedItem}
              position={selectedPosition}
              total={selectedTotal}
              onPrevious={() => navigate(-1)}
              onNext={() => navigate(1)}
              onClose={() => { setSelectedKey(null); setSelectedOverride(null) }}
              onFavorite={toggleFavorite}
              onDelete={isMobilePage ? quickDeleteTask : deleteTask}
              onReuse={onReuseTask}
              onCancel={cancelTask}
              onRetry={retryTask}
              onRestore={restoreTask}
              onSetGroup={toggleItemGroup}
              onReveal={revealTaskResults}
              onMove={moveTaskResults}
              onUseAsReference={onUseAsReference}
              onDecompose={onDecompose}
              favoriteGroups={favoriteGroups}
              trash={allowTrash && effectiveView === 'trash'}
            />
          ) : (
            <div className="task-split-empty" data-testid="task-split-empty">
              {selectedKey ? '正在载入任务详情…' : visibleItems.length ? '选择左侧任务查看详情' : '暂无任务'}
            </div>
          )}
        </div>
      )}

      <AnimatePresence onExitComplete={() => {
        // Open the library only after the detail has gone and returned focus, so focus lands in the library.
        if (pendingRevealRef.current) { setReveal(pendingRevealRef.current); pendingRevealRef.current = null }
      }}>
        {selectedItem && !isTabletSplit && (
          <TaskDetailModal
            item={selectedItem}
            position={selectedPosition}
            total={selectedTotal}
            onPrevious={() => navigate(-1)}
            onNext={() => navigate(1)}
            onClose={() => { setSelectedKey(null); setSelectedOverride(null) }}
            onFavorite={toggleFavorite}
            onDelete={isMobilePage ? quickDeleteTask : deleteTask}
            onReuse={onReuseTask}
            onCancel={cancelTask}
            onRetry={retryTask}
            onRestore={restoreTask}
            onSetGroup={toggleItemGroup}
            onReveal={revealTaskResults}
            onMove={moveTaskResults}
            onUseAsReference={isMobilePage ? onUseAsReference : null}
            onDecompose={isMobilePage ? onDecompose : null}
            favoriteGroups={favoriteGroups}
            trash={allowTrash && effectiveView === 'trash'}
          />
        )}
      </AnimatePresence>
      {moveMedia && (
        <MoveToFolderDialog
          media={moveMedia}
          overlay
          showOutcome
          onClose={() => setMoveMedia(null)}
          onDone={summary => {
            setLibraryNotice(summary.text)
            fetchTasks({ preserveLoaded: true })
            if (selectedItemRef.current?.taskId) openItem(selectedItemRef.current, false)
          }}
        />
      )}
      {reveal && (
        <ToolAssetLibrary
          browseOnly
          remote={false}
          title="素材库"
          initialSource="local"
          initialFolderId={reveal.folderId}
          focusMediaIds={reveal.mediaIds}
          onClose={() => setReveal(null)}
        />
      )}
      {retryConfirm && (
        <ConfirmDialog
          title="重试结果未知的任务？"
          confirmLabel="确认重试（可能重复计费）"
          danger
          onClose={() => setRetryConfirm(null)}
          onConfirm={() => retryTask(retryConfirm, true)}
        >
          <p>任务 #{retryConfirm.taskId} 的请求已发出但未确认结果{retryConfirm.resultUnknownReason ? `（${retryConfirm.resultUnknownReason}）` : ''}，<strong>供应商可能已经计费</strong>。</p>
          <p>重试会创建新的任务并再次提交，<strong>可能重复计费</strong>。建议先到供应商控制台核查原任务结果。</p>
        </ConfirmDialog>
      )}
      <AnimatePresence>
        {compareItems.length >= 2 && (
          <TaskCompareModal
            items={compareItems}
            onClose={() => setCompareItems([])}
            onReuse={onReuseTask}
          />
        )}
      </AnimatePresence>
      <TaskToast toast={toast} onDismiss={dismissToast} />
      {isMobile && (
        <>
          <BottomSheet
            open={filterMenuOpen}
            onClose={() => setFilterMenuOpen(false)}
            title="筛选任务"
            height="auto"
            testId="mobile-task-filter-sheet"
            footer={
              <>
                <button type="button" className="btn btn-secondary task-mobile-sheet-footer-btn" onClick={clearFilters} disabled={!activeFilters.length}>全部清除</button>
                <button type="button" className="btn btn-primary task-mobile-sheet-footer-btn" onClick={() => setFilterMenuOpen(false)}>完成</button>
              </>
            }
          >
            <div className="task-mobile-sheet-fields">
              {filterFieldsContent}
            </div>
          </BottomSheet>
          {isMobilePage && typeTabs && (
            <BottomSheet
              open={typeSheetOpen}
              onClose={() => setTypeSheetOpen(false)}
              title="任务类型"
              height="auto"
              testId="mobile-task-type-sheet"
            >
              <div className="task-mobile-type-sheet">{typeTabs}</div>
            </BottomSheet>
          )}
          <BottomSheet
            open={layoutMenuOpen}
            onClose={() => setLayoutMenuOpen(false)}
            title="卡片布局与排序"
            height="auto"
            testId="mobile-task-layout-sheet"
          >
            <div className="task-mobile-sheet-list">
              {layoutMenuContent}
            </div>
          </BottomSheet>
          <BottomSheet
            open={groupMenuOpen}
            onClose={() => { setGroupMenuOpen(false); setEditingGroupId(null) }}
            title="收藏分组"
            height="tall"
            testId="mobile-task-group-sheet"
          >
            <div className="task-mobile-sheet-list">
              {groupMenuContent}
            </div>
          </BottomSheet>
          <BottomSheet
            open={bulkDownloadMenuOpen}
            onClose={() => setBulkDownloadMenuOpen(false)}
            title="批量图片下载选项"
            height="auto"
            testId="mobile-task-bulk-download-sheet"
          >
            <div className="task-mobile-sheet-list">
              <button type="button" onClick={() => downloadSelected(false)} className="task-group-option">
                <Download size={16} /> 带生成参数
              </button>
              <button type="button" onClick={() => downloadSelected(true)} className="task-group-option">
                <ImageIcon size={16} /> 原始生成图
              </button>
            </div>
          </BottomSheet>
          <BottomSheet
            open={bulkGroupMenuOpen}
            onClose={() => setBulkGroupMenuOpen(false)}
            title="批量加入收藏分组"
            height="auto"
            testId="mobile-task-bulk-group-sheet"
          >
            <div className="task-mobile-sheet-list">
              {favoriteGroups.map(group => (
                <button key={group.id} type="button" onClick={() => addSelectedToGroup(group.id)} className="task-group-option">
                  <span className="favorite-group-dot" data-color={group.color} />
                  <span className="truncate">{group.name}</span>
                </button>
              ))}
            </div>
          </BottomSheet>
          {isMobilePage && (
            <BottomSheet
              open={bulkMoreOpen}
              onClose={() => setBulkMoreOpen(false)}
              title={`更多批量操作（已选 ${selectedTaskCount} 项）`}
              height="auto"
              testId="mobile-task-bulk-more-sheet"
            >
              <div className="task-card-more-actions">
                <button
                  type="button"
                  className="task-card-more-option"
                  disabled={compareLoading || selectedTaskCount < 2 || selectedTaskCount > 4}
                  onClick={() => { setBulkMoreOpen(false); openSelectedComparison() }}
                >
                  <Columns3 size={18} aria-hidden="true" />
                  <span>
                    <strong>对比已选任务</strong>
                    <small>{selectedTaskCount >= 2 && selectedTaskCount <= 4 ? `并排查看 ${selectedTaskCount} 项结果与参数差异` : '需选择 2 到 4 个任务进行对比'}</small>
                  </span>
                </button>
                {mode === 'image' ? (
                  <>
                    <button
                      type="button"
                      className="task-card-more-option"
                      disabled={selectedTaskCount === 0}
                      onClick={() => { setBulkMoreOpen(false); downloadSelected(false) }}
                    >
                      <Download size={18} aria-hidden="true" />
                      <span>
                        <strong>批量下载（带生成参数）</strong>
                        <small>打包下载所选图片，保留 PNG Info 元数据</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="task-card-more-option"
                      disabled={selectedTaskCount === 0}
                      onClick={() => { setBulkMoreOpen(false); downloadSelected(true) }}
                    >
                      <ImageIcon size={18} aria-hidden="true" />
                      <span>
                        <strong>批量下载（原始生成图）</strong>
                        <small>打包下载未重写元数据的原始文件</small>
                      </span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="task-card-more-option"
                    disabled={selectedTaskCount === 0}
                    onClick={() => { setBulkMoreOpen(false); downloadSelected(false) }}
                  >
                    <Download size={18} aria-hidden="true" />
                    <span>
                      <strong>批量下载任务结果</strong>
                      <small>将所选任务结果打包下载</small>
                    </span>
                  </button>
                )}
                {effectiveView !== 'trash' && favoriteGroups.length > 0 && (
                  <button
                    type="button"
                    className="task-card-more-option"
                    disabled={selectedTaskCount === 0}
                    onClick={() => { setBulkMoreOpen(false); setBulkGroupMenuOpen(true) }}
                  >
                    <FolderHeart size={18} aria-hidden="true" />
                    <span>
                      <strong>加入收藏分组…</strong>
                      <small>将所选任务批量归入指定收藏分组</small>
                    </span>
                  </button>
                )}
              </div>
            </BottomSheet>
          )}
        </>
      )}
    </div>
  )
}

const MemoTaskGallery = React.memo(TaskGallery)

export { TaskGallery }

export default function TaskGalleryBoundary({ mode, showTypeBadge = false, allowTrash = false, compactMobile = false, refreshToken, onReuseTask, typeTab = null, onTypeTabChange, initialView = 'all', mobilePage = false, globalActiveCount, onUseAsReference = null, onDecompose = null }) {
  const reuseTask = useLiveCallback(onReuseTask)
  const changeTypeTab = useLiveCallback(onTypeTabChange || (() => {}))
  const useAsReference = useLiveCallback(onUseAsReference || (() => false))
  const decompose = useLiveCallback(onDecompose || (() => {}))
  return <MemoTaskGallery mode={mode} showTypeBadge={showTypeBadge} allowTrash={allowTrash} compactMobile={compactMobile} refreshToken={refreshToken} onReuseTask={reuseTask} typeTab={typeTab} onTypeTabChange={changeTypeTab} initialView={initialView} mobilePage={mobilePage} globalActiveCount={globalActiveCount} onUseAsReference={onUseAsReference ? useAsReference : null} onDecompose={onDecompose ? decompose : null} />
}
