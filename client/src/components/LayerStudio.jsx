import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import LayerOcrDetails from './LayerOcrDetails'
import './layer-options.css'
import './properties/propertiesPrimitives.css'
import './mobile/mobileLayer.css'
import {renderLayerDocument} from '../lib/layerExport'
import {isSeedream55} from '../lib/imageGenerationRules'
import LayerCostEstimate from './LayerCostEstimate'
import { Group, Image as KonvaImage, Layer, Stage, Transformer } from 'react-konva'
import {
  AlertCircle, Check, ChevronDown, Download, Eye, EyeOff, FolderOpen, GripVertical,
  ImagePlus, Layers3, Library, Lock, LockOpen, Maximize, MoreHorizontal, MousePointer2,
  Package, Plus, Redo2, RotateCcw, Save, Sparkles, Trash2, Undo2, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import CodeRainCanvas from './CodeRainCanvas'
import { LayerExplodeArt } from './art/ShellEmptyArt'
import BottomSheet from './ui/BottomSheet'
import MobileHeaderSlot, { MOBILE_HEADER_SLOT_EVENT, MOBILE_HEADER_SLOT_ID } from './mobile/MobileHeaderSlot.jsx'
import IconButton from './ui/IconButton'
import Select from './ui/Select'
import askConfirm from './ui/askConfirm'
import UnifiedAssetLibrary from './library/UnifiedAssetLibrary'
import LayerSaveToLibraryDialog from './LayerSaveToLibraryDialog'
import useViewportMode from '../lib/useViewportMode'
import { getLayerProjectStatusLabel } from './mobile/mobileShellHelpers.js'
import { CLIENT_IN_FLIGHT_TASK_STATUSES } from '../lib/taskStatus.js'
import {
  LAYER_OPEN_SOURCE_EVENT,
  requestCanvasAssetFromLayer,
  takePendingLayerSource,
} from '../lib/canvasBridge.js'
import { layerHistoryShortcut } from './layerHistoryShortcut.js'

// Server in-flight statuses plus the optimistic local "submitting" placeholder.
const ACTIVE_STATUSES = new Set(CLIENT_IN_FLIGHT_TASK_STATUSES)
const DEFAULT_MAX_IMAGES = 12
const LAST_PROJECT_STORAGE_KEY = 'ink-traces.layer-last-project.v1'
const LAYER_PROVIDER_STORAGE_KEY = 'ink-traces.layer-provider-selection.v1'
const STALE_PROVIDER_LABEL = '所选接口已停用或已删除'
const STALE_PROVIDER_REASON = '所选 BytePlus Ark 接口已停用或已删除，请重新选择'
const EMPTY_PROVIDER_REASON = '暂无可用的 BytePlus Ark 图像接口，请先在「接口管理」中启用并配置 API Key'
const EMPTY_DOCUMENT = { canvas: { width: 1600, height: 900, background: 'transparent' }, layers: [], selected_layer_id: null }

function readSessionValue(key) {
  try {
    return window.sessionStorage.getItem(key) || ''
  } catch (_) {
    return ''
  }
}

function writeSessionValue(key, value) {
  try {
    if (value == null || value === '') window.sessionStorage.removeItem(key)
    else window.sessionStorage.setItem(key, String(value))
  } catch (_) {}
}

export function buildLayerProviderOptions(providerData, profilesData) {
  const ark = providerData?.providers?.ark
  const rawProfiles = Array.isArray(profilesData?.profiles) ? profilesData.profiles : []
  const profileOptions = rawProfiles
    .filter(p => p && p.kind === 'image' && p.adapter === 'ark' && p.enabled && p.has_api_key)
    .sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)) || String(a.name || '').localeCompare(String(b.name || '')))
    .map(p => {
      const settings = p.settings || {}
      const capabilityModel = p.capability_model !== undefined && p.capability_model !== null
        ? p.capability_model
        : settings.model && settings.model === ark?.model
          ? ark.capability_model
          : (settings.model || 'seedream-5-0-pro')
      return {
        id: `profile:${p.id}`,
        profile_id: p.id,
        is_default: Boolean(p.is_default),
        source_key: p.source_key || null,
        name: `${p.name}${p.is_default ? ' · 默认' : ''}`,
        model: settings.model || 'seedream-5-0-pro',
        capability_model: capabilityModel,
      }
    })
  const hasImportedArk = profileOptions.some(p => p.source_key === 'config:image:ark')
  if (ark?.available && !ark?.managed_by_profiles && !hasImportedArk) {
    profileOptions.push({
      id: 'ark',
      profile_id: null,
      is_default: false,
      source_key: null,
      name: `${ark.name || 'BytePlus Ark'}（原配置）`,
      model: ark.model || 'seedream-5-0-pro',
      capability_model: ark.capability_model || ark.model || 'seedream-5-0-pro',
    })
  }
  return profileOptions
}

export function resolveLayerProvider(options, selectedId, ready) {
  if (!ready) {
    return { status: 'loading', option: null, selectValue: selectedId || '', reason: '' }
  }
  if (selectedId) {
    const exact = options.find(item => item.id === selectedId)
    if (exact) return { status: 'ready', option: exact, selectValue: exact.id, reason: '' }
    if (selectedId === 'ark') {
      const migrated = options.find(item => item.source_key === 'config:image:ark')
      if (migrated) return { status: 'ready', option: migrated, selectValue: migrated.id, reason: '' }
    }
    return { status: 'unavailable', option: null, selectValue: selectedId, reason: STALE_PROVIDER_REASON }
  }
  if (options.length > 0) {
    return { status: 'ready', option: options[0], selectValue: options[0].id, reason: '' }
  }
  return { status: 'empty', option: null, selectValue: '', reason: EMPTY_PROVIDER_REASON }
}

// Seedream 5.5 default account limit; max_images is deducted from it up front.
const ARK_DEFAULT_IMAGES_PER_MINUTE = 50

export const MOBILE_MAX_LAYER_OPTIONS = [
  { value: 'auto', label: '自动' },
  { value: 4, label: '4' },
  { value: 6, label: '6' },
  { value: 8, label: '8' },
  { value: 12, label: '12' },
]

export const MOBILE_SIZE_OPTIONS = [
  { value: 'auto', label: '自动' },
  { value: '1K', label: '1K' },
  { value: '1.5K', label: '1.5K' },
  { value: '2K', label: '2K' },
]

export function resolveMobileMaxLayerChoice(maxImages, modern) {
  if (!modern) return 'auto'
  const numeric = Number(maxImages)
  if ([4, 6, 8, 12].includes(numeric)) return numeric
  return 'auto'
}

export function resolveEffectiveMaxImages(choice) {
  if (choice === 'auto' || choice == null || choice === '') return DEFAULT_MAX_IMAGES
  const numeric = Number(choice)
  return Number.isInteger(numeric) && numeric >= 2 && numeric <= 100 ? numeric : DEFAULT_MAX_IMAGES
}

export function buildLayerDecomposePayload({
  prompt = '',
  size = 'auto',
  activeProvider = null,
  modern = false,
  maxLayerChoice = 'auto',
  recognize = false,
  sourceMediaId = null,
  name = '',
} = {}) {
  const payload = {
    prompt,
    size: size || 'auto',
    ...(activeProvider?.profile_id ? { profile_id: activeProvider.profile_id } : {}),
  }
  if (sourceMediaId) {
    payload.source_media_id = sourceMediaId
    payload.decompose = true
    const trimmedName = String(name || '').replace(/\.[^.]+$/, '').trim()
    if (trimmedName) payload.name = trimmedName
  }
  if (modern) {
    if (maxLayerChoice !== 'auto' && Number.isInteger(Number(maxLayerChoice))) {
      payload.max_images = Number(maxLayerChoice)
    }
    payload.text_recognition = Boolean(recognize)
  }
  return payload
}

export function buildLayerUploadFormData({
  file,
  prompt = '',
  size = 'auto',
  activeProvider = null,
  modern = false,
  maxLayerChoice = 'auto',
  recognize = false,
} = {}) {
  const data = new FormData()
  data.append('image', file)
  data.append('name', String(file?.name || '图片').replace(/\.[^.]+$/, '') || '未命名项目')
  data.append('decompose', '1')
  data.append('prompt', prompt)
  data.append('size', size || 'auto')
  if (activeProvider?.profile_id) data.append('profile_id', String(activeProvider.profile_id))
  if (modern) {
    if (maxLayerChoice !== 'auto' && Number.isInteger(Number(maxLayerChoice))) {
      data.append('max_images', String(Number(maxLayerChoice)))
    }
    data.append('text_recognition', String(Boolean(recognize)))
  }
  return data
}

export function toggleMobileSoloLayer(currentSoloId, layerId) {
  if (!layerId) return null
  return currentSoloId === layerId ? null : layerId
}

export function toggleLayerVisibilityInDoc(doc, layerId) {
  if (!doc || !Array.isArray(doc.layers)) return doc
  return {
    ...doc,
    layers: doc.layers.map(layer => (layer.id === layerId ? { ...layer, visible: layer.visible === false } : layer)),
  }
}

export function getMobileStageState({
  project = null,
  documentState = EMPTY_DOCUMENT,
  processing = false,
  soloLayerId = null,
  compositeUrl = '',
} = {}) {
  const layers = Array.isArray(documentState?.layers) ? documentState.layers : []
  const hasLayers = layers.length > 0
  const visibleLayerCount = layers.filter(layer => layer.visible !== false).length
  const soloLayer = soloLayerId ? layers.find(layer => layer.id === soloLayerId) || null : null
  const sourceUrl = project?.id ? `/api/layer/projects/${project.id}/source` : ''
  if (!project) {
    return { mode: 'empty', hasLayers: false, visibleLayerCount: 0, soloLayer: null, previewSrc: '' }
  }
  if (processing) {
    return { mode: 'processing', hasLayers, visibleLayerCount, soloLayer: null, previewSrc: sourceUrl }
  }
  if (project.current_task?.status === 'failed' && !hasLayers) {
    return { mode: 'failed', hasLayers: false, visibleLayerCount: 0, soloLayer: null, previewSrc: sourceUrl }
  }
  if (!hasLayers) {
    return { mode: 'source', hasLayers: false, visibleLayerCount: 0, soloLayer: null, previewSrc: sourceUrl }
  }
  if (soloLayer) {
    return {
      mode: 'solo',
      hasLayers: true,
      visibleLayerCount,
      soloLayer,
      previewSrc: soloLayer.local_url || soloLayer.thumbnail_url || sourceUrl,
    }
  }
  if (visibleLayerCount === 0) {
    return { mode: 'all-hidden', hasLayers: true, visibleLayerCount: 0, soloLayer: null, previewSrc: '' }
  }
  return {
    mode: 'composite',
    hasLayers: true,
    visibleLayerCount,
    soloLayer: null,
    previewSrc: compositeUrl || sourceUrl,
  }
}

export function findActiveRevisionId(project, documentState, explicitRevisionId = null) {
  const revisions = Array.isArray(project?.revisions) ? project.revisions : []
  if (revisions.length === 0) return null
  if (explicitRevisionId != null && revisions.some(rev => rev.id === explicitRevisionId)) {
    return explicitRevisionId
  }
  const firstLayerUrl = documentState?.layers?.[0]?.local_url
  if (firstLayerUrl) {
    const matchedByDoc = revisions.find(rev => rev?.document?.layers?.[0]?.local_url === firstLayerUrl)
    if (matchedByDoc) return matchedByDoc.id
  }
  const currentTaskId = project?.current_task?.id
  if (currentTaskId != null) {
    const matchedByTask = revisions.find(rev => rev.task_id === currentTaskId)
    if (matchedByTask) return matchedByTask.id
  }
  return revisions[0]?.id ?? null
}

export function formatMobileFileSize(bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}

function projectCanvasContext(project) {
  const meta = project?.source_metadata
  if (!meta || typeof meta !== 'object') return null
  const workflowId = typeof meta.canvas_workflow_id === 'string' ? meta.canvas_workflow_id.trim() : ''
  if (!workflowId) return null
  const projectId = typeof meta.canvas_project_id === 'string' ? meta.canvas_project_id.trim() : ''
  const nodeId = typeof meta.canvas_node_id === 'string' ? meta.canvas_node_id.trim() : ''
  return {
    workflowId,
    ...(projectId ? { projectId } : {}),
    ...(nodeId ? { nodeId } : {}),
  }
}

function useLoadedImage(src) {
  const [image, setImage] = useState(null)
  useEffect(() => {
    if (!src) {
      setImage(null)
      return undefined
    }
    const next = new window.Image()
    next.onload = () => setImage(next)
    next.src = src
    return () => { next.onload = null }
  }, [src])
  return image
}

function CanvasLayer({ item, selected, interactive, onSelect, onChange, nodeRef }) {
  const image = useLoadedImage(item.visible ? (selected ? item.local_url : item.thumbnail_url || item.local_url) : null)
  if (!image || !item.visible) return null
  return (
    <KonvaImage
      id={`studio-layer-${String(item.id).replace(/[^a-zA-Z0-9_-]/g, '-')}`}
      ref={nodeRef}
      image={image}
      x={Number(item.x) || 0}
      y={Number(item.y) || 0}
      width={Math.max(1, Number(item.display_width) || image.width)}
      height={Math.max(1, Number(item.display_height) || image.height)}
      rotation={Number(item.rotation) || 0}
      opacity={Number(item.opacity) ?? 1}
      draggable={interactive && !item.locked}
      listening={interactive && (!item.locked || selected)}
      onClick={onSelect}
      onTap={onSelect}
      onDragEnd={event => onChange({ x: event.target.x(), y: event.target.y() })}
      onTransformEnd={event => {
        const node = event.target
        const scaleX = node.scaleX()
        const scaleY = node.scaleY()
        node.scaleX(1)
        node.scaleY(1)
        onChange({
          x: node.x(), y: node.y(), rotation: node.rotation(),
          display_width: Math.max(1, node.width() * scaleX),
          display_height: Math.max(1, node.height() * scaleY),
        })
      }}
    />
  )
}

function downloadDataUrl(dataUrl, filename) {
  const anchor = document.createElement('a')
  anchor.href = dataUrl
  anchor.download = filename
  anchor.click()
}

export default function LayerStudio({ notify }) {
  const { isMobile, isTablet } = useViewportMode()
  const [hasMobileHeaderSlot, setHasMobileHeaderSlot] = useState(() =>
    typeof document !== 'undefined' && Boolean(document.getElementById(MOBILE_HEADER_SLOT_ID))
  )
  const [tabletPanel, setTabletPanel] = useState(null)
  const [mobileCompositeUrl, setMobileCompositeUrl] = useState('')
  const [mobilePreviewLoading, setMobilePreviewLoading] = useState(false)
  const [mobileProjectSheetOpen, setMobileProjectSheetOpen] = useState(false)
  const [mobileDecomposeOpen, setMobileDecomposeOpen] = useState(false)
  const [mobileDecomposeMode, setMobileDecomposeMode] = useState('new')
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)
  const [mobileSoloLayerId, setMobileSoloLayerId] = useState(null)
  const [mobileActiveRevisionId, setMobileActiveRevisionId] = useState(null)
  const [mobileDraftSource, setMobileDraftSource] = useState(null)
  const [mobileLibraryPickOpen, setMobileLibraryPickOpen] = useState(false)
  const [mobileMaxLayerChoice, setMobileMaxLayerChoice] = useState('auto')
  const [mobileSubmitting, setMobileSubmitting] = useState(false)
  const [mobileDecomposeError, setMobileDecomposeError] = useState('')
  const [mobileRestoringRevId, setMobileRestoringRevId] = useState(null)
  const mobileFileInputRef = useRef(null)
  const mobileCompositeUrlRef = useRef('')
  const [projectsLoaded, setProjectsLoaded] = useState(false)
  const mobileAutoOpenedRef = useRef(false)
  const [projects, setProjects] = useState([])
  const [project, setProject] = useState(null)
  const [documentState, setDocumentState] = useState(EMPTY_DOCUMENT)
  const [prompt, setPrompt] = useState('')
  const [size, setSize] = useState('auto')
  const [maxImages, setMaxImages] = useState(DEFAULT_MAX_IMAGES)
  const [recognize, setRecognize] = useState(false)
  const [providerOptions, setProviderOptions] = useState([])
  const [selectedProviderId, setSelectedProviderId] = useState(() => readSessionValue(LAYER_PROVIDER_STORAGE_KEY))
  const [modelKnown, setModelKnown] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [restoringProject, setRestoringProject] = useState(() => Boolean(readSessionValue(LAST_PROJECT_STORAGE_KEY)))
  const providerLoadSeq = useRef(0)

  useEffect(() => {
    if (!isMobile || typeof document === 'undefined') {
      setHasMobileHeaderSlot(false)
      return undefined
    }
    const syncSlot = () => setHasMobileHeaderSlot(Boolean(document.getElementById(MOBILE_HEADER_SLOT_ID)))
    syncSlot()
    window.addEventListener(MOBILE_HEADER_SLOT_EVENT, syncSlot)
    return () => window.removeEventListener(MOBILE_HEADER_SLOT_EVENT, syncSlot)
  }, [isMobile])

  const loadLayerProviders = useCallback(async () => {
    const seq = ++providerLoadSeq.current
    try {
      const [providerResp, profilesResp] = await Promise.all([
        axios.get('/api/provider').catch(() => ({ data: {} })),
        axios.get('/api/provider-profiles').catch(() => ({ data: { profiles: [] } })),
      ])
      if (seq !== providerLoadSeq.current) return
      const nextOptions = buildLayerProviderOptions(providerResp.data, profilesResp.data)
      setProviderOptions(nextOptions)
      // Pin the initially shown option so a later disable/delete never silently switches to another paid account.
      setSelectedProviderId(current => current || (nextOptions[0]?.id || ''))
      setModelKnown(true)
    } catch (_) {
      if (seq !== providerLoadSeq.current) return
      setModelKnown(true)
    }
  }, [])

  useEffect(() => {
    loadLayerProviders()
    const onFocus = () => { loadLayerProviders() }
    const onVisibility = () => { if (document.visibilityState === 'visible') loadLayerProviders() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      providerLoadSeq.current += 1
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [loadLayerProviders])

  const resolvedProvider = useMemo(
    () => resolveLayerProvider(providerOptions, selectedProviderId, modelKnown),
    [providerOptions, selectedProviderId, modelKnown],
  )
  const activeProvider = resolvedProvider.option
  const providerUnavailable = modelKnown && resolvedProvider.status !== 'ready'
  const modern = activeProvider ? isSeedream55(activeProvider.capability_model || activeProvider.model) : false
  const providerSelectOptions = useMemo(() => {
    const base = providerOptions.map(item => ({ value: item.id, label: item.name }))
    if (resolvedProvider.status === 'unavailable' && resolvedProvider.selectValue) {
      return [{ value: resolvedProvider.selectValue, label: STALE_PROVIDER_LABEL, disabled: true }, ...base]
    }
    return base
  }, [providerOptions, resolvedProvider.selectValue, resolvedProvider.status])
  const incomingSourceRef = useRef(false)
  const [sourceFile, setSourceFile] = useState(null)
  const [sourcePreview, setSourcePreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [saveState, setSaveState] = useState('saved')
  const [zoom, setZoom] = useState(1)
  const [tool, setTool] = useState('select')
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [viewport, setViewport] = useState({ width: 900, height: 600 })
  const [draggedLayerId, setDraggedLayerId] = useState(null)
  const [sourceDragging, setSourceDragging] = useState(false)
  const sourceDragDepthRef = useRef(0)
  const [showLibraryPicker, setShowLibraryPicker] = useState(false)
  const [saveToLibraryMode, setSaveToLibraryMode] = useState(null)
  const [locateLibrary, setLocateLibrary] = useState(null)
  const fileInputRef = useRef(null)
  const viewportRef = useRef(null)
  const stageRef = useRef(null)
  const transformerRef = useRef(null)
  const layerNodes = useRef(new Map())
  const history = useRef([])
  const future = useRef([])

  const currentTask = project?.current_task
  const processing = Boolean(currentTask && ACTIVE_STATUSES.has(currentTask.status))
  const selectedLayer = documentState.layers.find(layer => layer.id === documentState.selected_layer_id) || null

  const loadProjects = useCallback(async () => {
    const response = await axios.get('/api/layer/projects')
    const list = response.data.projects || []
    setProjects(list)
    return list
  }, [])

  const openProject = useCallback(async (projectId, silent = false) => {
    const response = await axios.get(`/api/layer/projects/${projectId}`)
    const next = response.data.project
    setProject(next)
    writeSessionValue(LAST_PROJECT_STORAGE_KEY, next?.id)
    setDocumentState(next.document?.layers ? next.document : EMPTY_DOCUMENT)
    if (!silent) {
      setPrompt(next.current_task?.prompt || '')
      setSize(next.current_task?.params?.size || 'auto')
      const nextMaxImages = next.current_task?.params?.layer_decomposition_options?.max_images ?? DEFAULT_MAX_IMAGES
      setMaxImages(nextMaxImages)
      setMobileMaxLayerChoice(
        next.current_task?.params?.layer_decomposition_options?.max_images != null
          ? resolveMobileMaxLayerChoice(nextMaxImages, true)
          : 'auto'
      )
      setRecognize(next.current_task?.params?.layer_decomposition_options?.text_recognition ?? false)
      setMobileSoloLayerId(null)
      setMobileActiveRevisionId(null)
      history.current = []
      future.current = []
      setDirty(false)
      setSaveState('saved')
    }
    return next
  }, [])

  useEffect(() => {
    if (!isTablet) setTabletPanel(null)
  }, [isTablet])

  useEffect(() => {
    if (!isTablet || !tabletPanel) return undefined
    const onKeyDown = event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('[aria-modal="true"]')) return
      event.preventDefault()
      setTabletPanel(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isTablet, tabletPanel])

  useEffect(() => {
    if (!isMobile || project || restoringProject || mobileAutoOpenedRef.current || !projects.length) return
    mobileAutoOpenedRef.current = true
    openProject(projects[0].id).catch(() => {})
  }, [isMobile, openProject, project, projects, restoringProject])

  useEffect(() => {
    if (!isMobile || !project?.id || !documentState.layers.length) {
      if (mobileCompositeUrlRef.current) {
        URL.revokeObjectURL(mobileCompositeUrlRef.current)
        mobileCompositeUrlRef.current = ''
      }
      setMobileCompositeUrl('')
      setMobilePreviewLoading(false)
      return undefined
    }
    let cancelled = false
    setMobilePreviewLoading(true)
    renderLayerDocument(documentState, 'png')
      .then(blob => {
        if (cancelled) return
        const nextUrl = URL.createObjectURL(blob)
        const prevUrl = mobileCompositeUrlRef.current
        mobileCompositeUrlRef.current = nextUrl
        setMobileCompositeUrl(nextUrl)
        if (prevUrl) URL.revokeObjectURL(prevUrl)
      })
      .catch(() => {
        if (!cancelled) setMobileCompositeUrl(mobileCompositeUrlRef.current || '')
      })
      .finally(() => {
        if (!cancelled) setMobilePreviewLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isMobile, project?.id, project?.document_revision, documentState])

  useEffect(() => () => {
    if (mobileCompositeUrlRef.current) {
      URL.revokeObjectURL(mobileCompositeUrlRef.current)
      mobileCompositeUrlRef.current = ''
    }
  }, [])

  useEffect(() => () => {
    if (mobileDraftSource?.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(mobileDraftSource.previewUrl)
    }
  }, [mobileDraftSource])

  useEffect(() => {
    const element = viewportRef.current
    if (!element) return undefined
    const observer = new ResizeObserver(entries => {
      const rect = entries[0]?.contentRect
      if (rect) setViewport({ width: Math.max(1, rect.width), height: Math.max(1, rect.height) })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [isMobile])

  useEffect(() => {
    if (!project?.id || !processing) return undefined
    const timer = window.setInterval(async () => {
      try {
        const next = await openProject(project.id, true)
        if (!ACTIVE_STATUSES.has(next.current_task?.status)) {
          await loadProjects()
          if (next.current_task?.status === 'succeeded') notify?.('图层分解完成')
          if (next.current_task?.status === 'failed') notify?.(next.current_task.error || '图层分解失败', 'error')
        }
      } catch (_) {}
    }, 1800)
    return () => window.clearInterval(timer)
  }, [loadProjects, notify, openProject, processing, project?.id])

  useEffect(() => {
    const transformer = transformerRef.current
    const node = selectedLayer ? layerNodes.current.get(selectedLayer.id) : null
    if (transformer) {
      transformer.nodes(node && !selectedLayer.locked ? [node] : [])
      transformer.getLayer()?.batchDraw()
    }
  }, [selectedLayer, documentState.layers])

  useEffect(() => {
    if (!dirty || !project?.id) return undefined
    setSaveState('saving')
    const timer = window.setTimeout(async () => {
      try {
        const response = await axios.put(`/api/layer/projects/${project.id}`, {
          document: documentState,
          revision: project.document_revision,
        })
        setProject(current => ({ ...current, document_revision: response.data.project.document_revision }))
        setDirty(false)
        setSaveState('saved')
      } catch (error) {
        setSaveState('error')
        notify?.(error.response?.data?.error || '项目自动保存失败', 'error')
      }
    }, 500)
    return () => window.clearTimeout(timer)
  }, [dirty, documentState, notify, project?.document_revision, project?.id])

  useEffect(() => () => {
    if (sourcePreview?.startsWith('blob:')) URL.revokeObjectURL(sourcePreview)
  }, [sourcePreview])

  const commit = useCallback((updater) => {
    setDocumentState(current => {
      history.current.push(current)
      if (history.current.length > 60) history.current.shift()
      future.current = []
      return typeof updater === 'function' ? updater(current) : updater
    })
    setDirty(true)
  }, [])

  const updateLayer = useCallback((id, updates) => {
    commit(current => ({
      ...current,
      layers: current.layers.map(layer => layer.id === id ? { ...layer, ...updates } : layer),
    }))
  }, [commit])

  const undo = () => {
    const previous = history.current.pop()
    if (!previous) return
    future.current.push(documentState)
    setDocumentState(previous)
    setDirty(true)
  }

  const redo = () => {
    const next = future.current.pop()
    if (!next) return
    history.current.push(documentState)
    setDocumentState(next)
    setDirty(true)
  }

  // UI-W1-TASKS-20261203 (I-16): keyboard undo/redo, skipped while typing or with a dialog open.
  const historyKeysRef = useRef({ undo, redo })
  historyKeysRef.current = { undo, redo }
  useEffect(() => {
    const onKeyDown = event => {
      const action = layerHistoryShortcut(event, { modalOpen: Boolean(document.querySelector('[aria-modal="true"]')) })
      if (!action) return
      event.preventDefault()
      historyKeysRef.current[action]()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Loading a source stores it as a project right away (no task, no provider call),
  // so it is listed and shown at once; decomposition is queued only on the button.
  const loadLibrarySource = useCallback(async (sourceRef, name = '', fromCanvas = false, canvasContext = null) => {
    if (!sourceRef) return false
    setBusy(true)
    try {
      const payload = { source_media_id: sourceRef, decompose: false }
      const trimmedName = String(name || '').replace(/\.[^.]+$/, '').trim()
      if (trimmedName) payload.name = trimmedName
      if (canvasContext && typeof canvasContext === 'object') {
        if (canvasContext.projectId) payload.canvas_project_id = canvasContext.projectId
        if (canvasContext.workflowId) payload.canvas_workflow_id = canvasContext.workflowId
        if (canvasContext.nodeId) payload.canvas_node_id = canvasContext.nodeId
      }
      const response = await axios.post('/api/layer/projects', payload)
      await openProject(response.data.project_id, true)
      history.current = []
      future.current = []
      setDirty(false)
      setSaveState('saved')
      setSourceFile(null)
      setSourcePreview('')
      await loadProjects()
      notify?.(fromCanvas ? '已载入画布图片，可调整参数后点击“分解图层”' : '已从素材库载入源图')
      return true
    } catch (error) {
      const msg = error.response?.data?.error || error.message || '从素材库载入源图失败'
      notify?.(msg, 'error')
      throw new Error(msg)
    } finally {
      setBusy(false)
    }
  }, [loadProjects, notify, openProject])

  useEffect(() => {
    const consumePending = () => {
      const pending = takePendingLayerSource()
      if (!pending?.ref) return
      incomingSourceRef.current = true
      loadLibrarySource(pending.ref, pending.name, true, pending.canvasContext || null).catch(() => {})
    }
    consumePending()
    window.addEventListener(LAYER_OPEN_SOURCE_EVENT, consumePending)
    return () => window.removeEventListener(LAYER_OPEN_SOURCE_EVENT, consumePending)
  }, [loadLibrarySource])

  useEffect(() => {
    let alive = true
    loadProjects()
      .then(async list => {
        if (!alive || incomingSourceRef.current) return
        const lastId = readSessionValue(LAST_PROJECT_STORAGE_KEY)
        if (!lastId) return
        const match = list.find(item => String(item.id) === String(lastId))
        if (!match) {
          writeSessionValue(LAST_PROJECT_STORAGE_KEY, null)
          return
        }
        try {
          await openProject(match.id)
        } catch {
          if (alive) writeSessionValue(LAST_PROJECT_STORAGE_KEY, null)
        }
      })
      .catch(() => notify?.('图层工作室项目加载失败', 'error'))
      .finally(() => {
        if (alive) {
          setProjectsLoaded(true)
          setRestoringProject(false)
        }
      })
    return () => { alive = false }
  }, [loadProjects, notify, openProject])

  const handleApplyLibrarySource = async items => {
    const chosen = items?.[0]
    const mediaId = chosen?.media_id || chosen?.asset?.id
    if (!mediaId) throw new Error('请选择一张图片素材')
    await loadLibrarySource(mediaId, chosen?.asset?.name || '', false)
    setShowLibraryPicker(false)
  }

  const chooseSource = async file => {
    if (!file || !String(file.type).startsWith('image/') || busy) return
    if (sourcePreview?.startsWith('blob:')) URL.revokeObjectURL(sourcePreview)
    setSourceFile(file)
    setSourcePreview(URL.createObjectURL(file))
    setBusy(true)
    try {
      const data = new FormData()
      data.append('image', file)
      data.append('name', file.name.replace(/\.[^.]+$/, ''))
      data.append('decompose', '0')
      const response = await axios.post('/api/layer/projects', data)
      await openProject(response.data.project_id, true)
      history.current = []
      future.current = []
      setDirty(false)
      setSaveState('saved')
      setSourceFile(null)
      setSourcePreview('')
      await loadProjects()
    } catch (error) {
      setSourceFile(null)
      setSourcePreview('')
      notify?.(error.response?.data?.error || '源图片载入失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const decomposeAgain = async () => {
    if (!project?.id || processing || !activeProvider) return
    setBusy(true)
    try {
      const body = {
        prompt,
        size,
        ...(activeProvider.profile_id ? { profile_id: activeProvider.profile_id } : {}),
        ...(modern ? { max_images: maxImages, text_recognition: recognize } : {}),
      }
      const response = await axios.post(`/api/layer/projects/${project.id}/decompose`, body)
      const first = !project.current_task
      await openProject(project.id, true)
      await loadProjects()
      notify?.(first ? `图层任务 #${response.data.task_id} 已创建` : `新的分解版本 #${response.data.task_id} 已创建`)
    } catch (error) {
      const status = error.response?.status
      if (status === 400 || status === 409) loadLayerProviders()
      notify?.(error.response?.data?.error || '重新分解失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const deleteProjectTarget = async target => {
    if (!target?.id) return false
    const confirmed = await askConfirm({
      title: '删除图层项目',
      message: `确定删除项目“${target.name}”？此操作会移除该项目及其分解结果，不会删除全局素材库中的原图或已另存的素材。`,
      confirmLabel: '确认删除',
      cancelLabel: '取消',
      danger: true,
    })
    if (!confirmed) return false
    try {
      await axios.delete(`/api/layer/projects/${target.id}`)
      if (project?.id === target.id) {
        writeSessionValue(LAST_PROJECT_STORAGE_KEY, null)
        setProject(null)
        setDocumentState(EMPTY_DOCUMENT)
        setMobileSoloLayerId(null)
        setMobileActiveRevisionId(null)
      }
      await loadProjects()
      notify?.(`已删除项目“${target.name}”`)
      return true
    } catch (error) {
      notify?.(error.response?.data?.error || '删除项目失败', 'error')
      return false
    }
  }

  const deleteProject = async () => {
    await deleteProjectTarget(project)
  }

  const openMobileDecomposeSheet = (preferredMode = null) => {
    setMobileDecomposeError('')
    const hasPendingSourceProject = Boolean(project?.id && !project.current_task && documentState.layers.length === 0)
    const nextMode = preferredMode === 'existing' && project?.id
      ? 'existing'
      : preferredMode === 'new'
        ? 'new'
        : (hasPendingSourceProject ? 'existing' : 'new')
    setMobileDecomposeMode(nextMode)
    setMobileDecomposeOpen(true)
  }

  const closeMobileDecomposeSheet = () => {
    if (mobileSubmitting) return
    setMobileDecomposeOpen(false)
    setMobileDecomposeError('')
  }

  const handleMobilePickFile = file => {
    if (!file) return
    if (!String(file.type || '').startsWith('image/')) {
      setMobileDecomposeError('请选择 PNG 或 JPEG 格式的图片文件')
      return
    }
    setMobileDecomposeError('')
    setMobileDraftSource({
      kind: 'file',
      file,
      name: file.name || '相册图片.png',
      sizeBytes: file.size || 0,
      previewUrl: URL.createObjectURL(file),
    })
  }

  const handleMobileApplyLibrarySource = async items => {
    const chosen = items?.[0]
    const mediaId = chosen?.media_id || chosen?.asset?.id
    if (!mediaId) throw new Error('请选择一张图片素材')
    const name = chosen?.asset?.name || '素材库图片'
    const previewUrl = chosen?.thumbnail_url || chosen?.asset?.thumbnail_url || chosen?.asset?.url || `/api/canvas/media/${mediaId}`
    setMobileDecomposeError('')
    setMobileDraftSource({
      kind: 'library',
      mediaId,
      name,
      previewUrl,
    })
    setMobileLibraryPickOpen(false)
  }

  const createAndDecompose = async () => {
    if (!mobileDraftSource || !activeProvider || providerUnavailable || mobileSubmitting || busy) return
    setMobileSubmitting(true)
    setBusy(true)
    setMobileDecomposeError('')
    try {
      let response
      if (mobileDraftSource.kind === 'file') {
        const formData = buildLayerUploadFormData({
          file: mobileDraftSource.file,
          prompt,
          size,
          activeProvider,
          modern,
          maxLayerChoice: mobileMaxLayerChoice,
          recognize,
        })
        response = await axios.post('/api/layer/projects', formData)
      } else {
        const payload = buildLayerDecomposePayload({
          prompt,
          size,
          activeProvider,
          modern,
          maxLayerChoice: mobileMaxLayerChoice,
          recognize,
          sourceMediaId: mobileDraftSource.mediaId,
          name: mobileDraftSource.name,
        })
        response = await axios.post('/api/layer/projects', payload)
      }
      setMobileDecomposeOpen(false)
      setMobileDraftSource(null)
      setMobileSoloLayerId(null)
      setMobileActiveRevisionId(null)
      history.current = []
      future.current = []
      setDirty(false)
      setSaveState('saved')
      await openProject(response.data.project_id, true)
      await loadProjects()
      notify?.(`图层任务 #${response.data.task_id} 已开始分解`)
    } catch (error) {
      const status = error.response?.status
      if (status === 400 || status === 409) loadLayerProviders()
      const msg = error.response?.data?.error || error.message || '图层分解提交失败'
      setMobileDecomposeError(msg)
      notify?.(msg, 'error')
    } finally {
      setMobileSubmitting(false)
      setBusy(false)
    }
  }

  const decomposeExisting = async () => {
    if (!project?.id || processing || !activeProvider || providerUnavailable || mobileSubmitting || busy) return
    setMobileSubmitting(true)
    setBusy(true)
    setMobileDecomposeError('')
    try {
      const body = buildLayerDecomposePayload({
        prompt,
        size,
        activeProvider,
        modern,
        maxLayerChoice: mobileMaxLayerChoice,
        recognize,
      })
      const response = await axios.post(`/api/layer/projects/${project.id}/decompose`, body)
      const first = !project.current_task
      setMobileDecomposeOpen(false)
      setMobileSoloLayerId(null)
      setMobileActiveRevisionId(null)
      await openProject(project.id, true)
      await loadProjects()
      notify?.(first ? `图层任务 #${response.data.task_id} 已创建` : `新的分解版本 #${response.data.task_id} 已创建`)
    } catch (error) {
      const status = error.response?.status
      if (status === 400 || status === 409) loadLayerProviders()
      const msg = error.response?.data?.error || error.message || '重新分解失败'
      setMobileDecomposeError(msg)
      notify?.(msg, 'error')
    } finally {
      setMobileSubmitting(false)
      setBusy(false)
    }
  }

  const restoreMobileRevision = async (revision, label) => {
    if (!project?.id || !revision?.id || mobileRestoringRevId != null) return
    setMobileRestoringRevId(revision.id)
    try {
      await axios.post(`/api/layer/projects/${project.id}/revisions/${revision.id}/restore`)
      await openProject(project.id)
      setMobileActiveRevisionId(revision.id)
      setMobileSoloLayerId(null)
      notify?.(`已切换到 ${label}`)
    } catch (error) {
      notify?.(error.response?.data?.error || '版本切换失败', 'error')
    } finally {
      setMobileRestoringRevId(null)
    }
  }

  const exportSingleLayerPng = async layer => {
    if (!layer?.local_url || exporting) return
    setExporting(true)
    try {
      const response = await fetch(layer.local_url)
      if (!response.ok) throw new Error('单层图像读取失败')
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const safeProject = String(project?.name || `layer-${project?.id || 'export'}`).replace(/[\\/:*?"<>|]+/g, '_')
      const safeLayer = String(layer.name || layer.id || 'layer').replace(/[\\/:*?"<>|]+/g, '_')
      downloadDataUrl(url, `${safeProject}-${safeLayer}.png`)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      notify?.(error.message || '单层 PNG 导出失败', 'error')
    } finally {
      setExporting(false)
    }
  }

  const currentCanvasContext = useMemo(() => projectCanvasContext(project), [project])

  const handleReturnSavedAssetToCanvas = useCallback(media => {
    if (!currentCanvasContext?.workflowId || !media) return
    setSaveToLibraryMode(null)
    requestCanvasAssetFromLayer({
      workflowId: currentCanvasContext.workflowId,
      projectId: currentCanvasContext.projectId,
      sourceNodeId: currentCanvasContext.nodeId,
      asset: {
        id: media.id,
        name: media.name,
        kind: media.kind || 'image',
        url: media.url || `/api/canvas/media/${media.id}`,
        thumbnail_url: media.thumbnail_url || undefined,
        mime_type: media.mime_type || 'image/png',
        size_bytes: media.size_bytes,
        width: media.width,
        height: media.height,
      },
    })
  }, [currentCanvasContext])

  const exportCanvas = async format => {
    if(exporting)return
    setExporting(true)
    try{const blob=await renderLayerDocument(documentState,format),url=URL.createObjectURL(blob);downloadDataUrl(url,`ink-traces-layer-${project.id}.${format==='jpeg'?'jpg':'png'}`);setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(error){notify?.(error.message||'导出失败','error')}finally{setExporting(false)}
  }

  const fitScale = useMemo(() => Math.min(
    (viewport.width - 72) / Math.max(1, documentState.canvas.width),
    (viewport.height - 72) / Math.max(1, documentState.canvas.height),
  ), [documentState.canvas.height, documentState.canvas.width, viewport.height, viewport.width])
  const stageScale = Math.max(0.02, fitScale * zoom)
  const stagePosition = {
    x: (viewport.width - documentState.canvas.width * stageScale) / 2 + pan.x,
    y: (viewport.height - documentState.canvas.height * stageScale) / 2 + pan.y,
  }

  const reorderLayer = (sourceId, targetId) => {
    if (!sourceId || sourceId === targetId) return
    commit(current => {
      const layers = [...current.layers]
      const from = layers.findIndex(layer => layer.id === sourceId)
      const to = layers.findIndex(layer => layer.id === targetId)
      if (from < 0 || to < 0) return current
      const [moved] = layers.splice(from, 1)
      layers.splice(to, 0, moved)
      return { ...current, layers }
    })
  }

  if (isMobile) {
    const stageState = getMobileStageState({
      project,
      documentState,
      processing,
      soloLayerId: mobileSoloLayerId,
      compositeUrl: mobileCompositeUrl,
    })
    const { hasLayers, visibleLayerCount, soloLayer, previewSrc: mobilePreviewSrc } = stageState
    const revisions = Array.isArray(project?.revisions) ? project.revisions : []
    const activeRevisionId = findActiveRevisionId(project, documentState, mobileActiveRevisionId)
    const effectiveMobileMaxChoice = modern ? mobileMaxLayerChoice : 'auto'
    const effectiveMobileMaxImages = resolveEffectiveMaxImages(effectiveMobileMaxChoice)
    const canSubmitMobileDecompose = !mobileSubmitting
      && !busy
      && modelKnown
      && !providerUnavailable
      && (mobileDecomposeMode === 'existing' ? Boolean(project?.id && !processing) : Boolean(mobileDraftSource))
    const projectBadgeText = !project
      ? `${projects.length} 项目`
      : hasLayers
        ? `${documentState.layers.length} 层`
        : getLayerProjectStatusLabel(project)
    const projectBadgeTone = !project
      ? 'is-muted'
      : project.current_task?.status === 'failed' && !hasLayers
        ? 'is-danger'
        : hasLayers || processing
          ? ''
          : 'is-muted'
    const reversedLayers = [...documentState.layers].reverse()
    const mobileHeaderControls = (
      <>
        <button
          type="button"
          className="ml-project-trigger"
          data-testid="layer-mobile-project-trigger"
          aria-haspopup="dialog"
          aria-expanded={mobileProjectSheetOpen}
          aria-label={project ? `切换图层项目，当前：${project.name}` : '选择或新建图层项目'}
          onClick={() => setMobileProjectSheetOpen(true)}
        >
          <Layers3 size={15} className="ml-project-trigger-icon" aria-hidden="true" />
          <span className="ml-project-trigger-name">
            {project ? project.name : (projectsLoaded ? '选择项目' : '载入中…')}
          </span>
          {project && saveState !== 'saved' && (
            <span
              className={`ml-save-dot ${saveState === 'error' ? 'is-error' : ''}`}
              title={saveState === 'saving' ? '自动保存中' : '保存失败'}
              aria-label={saveState === 'saving' ? '自动保存中' : '保存失败'}
            />
          )}
          {(project || projects.length > 0) && <span className={`ml-project-badge ${projectBadgeTone}`.trim()}>{projectBadgeText}</span>}
          <ChevronDown size={14} className="ml-project-chevron" aria-hidden="true" />
        </button>

        {project && (
          <button
            type="button"
            className="btn btn-primary ml-new-btn"
            data-testid="layer-mobile-new-btn"
            onClick={() => openMobileDecomposeSheet()}
          >
            <Plus size={15} aria-hidden="true" />
            <span>分解</span>
          </button>
        )}
      </>
    )

    return (
      <section className={`layer-studio is-mobile ${hasMobileHeaderSlot ? 'has-header-slot' : ''}`.trim()} data-testid="layer-studio">
        <div className="layer-mobile-readonly" data-testid="layer-mobile-readonly">
          <div className="ml-studio" data-testid="layer-mobile-studio">
            {hasMobileHeaderSlot ? (
              <MobileHeaderSlot active={isMobile}>
                <div className="ml-header-actions" data-testid="layer-mobile-header-actions">
                  {mobileHeaderControls}
                </div>
              </MobileHeaderSlot>
            ) : (
              <header className="ml-topbar">
                {mobileHeaderControls}
              </header>
            )}

            <div className="ml-scroll">
              {!project ? (
                !projectsLoaded || restoringProject ? (
                  <div className="ml-empty-card" role="status">
                    <span>正在加载图层项目…</span>
                  </div>
                ) : (
                  <div className="ml-empty-card" data-testid="layer-mobile-empty">
                    <LayerExplodeArt />
                    <strong>将图片拆分为图层</strong>
                    <p>从相册或素材库选图，逐层查看和导出。</p>
                    <button
                      type="button"
                      className="btn btn-primary ml-empty-cta"
                      data-testid="layer-mobile-empty-decompose-btn"
                      onClick={() => openMobileDecomposeSheet('new')}
                    >
                      <ImagePlus size={17} aria-hidden="true" />
                      <span>选择图片</span>
                    </button>
                  </div>
                )
              ) : (
                <>
                  <div className="ml-stage-card" data-testid="layer-mobile-stage-card">
                    {hasLayers && !processing && (
                      <div className="ml-stage-head">
                        <div className="ml-stage-mode" role="tablist" aria-label="舞台预览模式" data-testid="layer-mobile-stage-mode">
                          <button
                            type="button"
                            role="tab"
                            aria-selected={!soloLayer}
                            data-testid="layer-mobile-mode-composite"
                            className={`ml-stage-mode-btn ${!soloLayer ? 'is-active' : ''}`}
                            onClick={() => setMobileSoloLayerId(null)}
                          >
                            合成预览
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={Boolean(soloLayer)}
                            data-testid="layer-mobile-mode-solo"
                            className={`ml-stage-mode-btn ${soloLayer ? 'is-active' : ''}`}
                            onClick={() => {
                              if (soloLayer) return
                              const fallbackLayer = selectedLayer || reversedLayers[0]
                              if (fallbackLayer) {
                                setMobileSoloLayerId(fallbackLayer.id)
                                setDocumentState(current => ({ ...current, selected_layer_id: fallbackLayer.id }))
                              }
                            }}
                          >
                            单层独显
                          </button>
                        </div>
                        <span className="ml-stage-spec">
                          {visibleLayerCount}/{documentState.layers.length} 层 · {documentState.canvas.width}×{documentState.canvas.height}
                        </span>
                      </div>
                    )}

                    <div className={`ml-stage ${stageState.mode === 'solo' ? 'is-solo-mode' : ''}`.trim()} data-testid="layer-mobile-stage">
                      {stageState.mode === 'processing' ? (
                        <div className="ml-stage-processing" data-testid="layer-mobile-processing">
                          <img src={mobilePreviewSrc} alt="正在分解的源图" />
                          <div className="layer-processing-rain"><CodeRainCanvas status="submitting" /></div>
                          <div className="layer-processing-status">
                            <Sparkles size={14} aria-hidden="true" />
                            <span>正在构建图层 · {currentTask?.progress || 0}%</span>
                          </div>
                        </div>
                      ) : stageState.mode === 'failed' ? (
                        <div className="ml-stage-state-box is-error" data-testid="layer-mobile-failed">
                          <strong>图层分解失败</strong>
                          <span>{currentTask?.error || '任务执行异常，请调整参数后重试'}</span>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => openMobileDecomposeSheet('existing')}
                          >
                            <Sparkles size={13} aria-hidden="true" />
                            <span>重新分解</span>
                          </button>
                        </div>
                      ) : stageState.mode === 'all-hidden' ? (
                        <div className="ml-stage-state-box" data-testid="layer-mobile-all-hidden">
                          <strong>所有图层均已隐藏</strong>
                          <span>打开任意图层眼睛开关即可恢复合成预览</span>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => commit(current => ({
                              ...current,
                              layers: current.layers.map(layer => ({ ...layer, visible: true })),
                            }))}
                          >
                            <Eye size={13} aria-hidden="true" />
                            <span>全部显示</span>
                          </button>
                        </div>
                      ) : stageState.mode === 'solo' && soloLayer ? (
                        <>
                          <img
                            src={mobilePreviewSrc}
                            alt={`单层预览 ${soloLayer.name}`}
                            className="ml-stage-img is-solo"
                            data-testid="layer-mobile-stage-solo-img"
                          />
                          <div className="ml-stage-solo-bar" data-testid="layer-mobile-solo-bar">
                            <div className="ml-stage-solo-info">
                              <span className="ml-stage-solo-tag">独显</span>
                              {!soloLayer.visible && <span className="ml-stage-solo-tag is-hidden-tag">已隐藏</span>}
                              <span className="ml-stage-solo-name">{soloLayer.name}</span>
                            </div>
                            <button
                              type="button"
                              className="ml-stage-exit-solo"
                              data-testid="layer-mobile-exit-solo"
                              onClick={() => setMobileSoloLayerId(null)}
                            >
                              查看合成
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <img
                            src={mobilePreviewSrc}
                            alt={hasLayers ? `合成预览 ${project.name}` : `源图 ${project.source_name || project.name}`}
                            className="ml-stage-img"
                            data-testid="layer-mobile-stage-composite-img"
                          />
                          {mobilePreviewLoading && hasLayers && (
                            <div className="ml-stage-overlay-pill" role="status">合成预览更新中…</div>
                          )}
                        </>
                      )}
                    </div>

                    {stageState.mode === 'source' && (
                      <div className="ml-stage-source-cta">
                        <span>源图已就绪，尚未分解图层</span>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          data-testid="layer-mobile-start-source-decompose"
                          onClick={() => openMobileDecomposeSheet('existing')}
                        >
                          <Sparkles size={13} aria-hidden="true" />
                          <span>开始分解</span>
                        </button>
                      </div>
                    )}

                    {revisions.length > 1 && (
                      <div className="ml-versions" role="group" aria-label="历史分解版本" data-testid="layer-mobile-revisions">
                        <span className="ml-versions-label">
                          <RotateCcw size={12} aria-hidden="true" />
                          <span>版本</span>
                        </span>
                        {revisions.map((revision, index) => {
                          const versionNum = revisions.length - index
                          const label = `v${versionNum}`
                          const isActiveRev = activeRevisionId === revision.id
                          return (
                            <button
                              key={revision.id}
                              type="button"
                              data-testid={`layer-mobile-rev-${revision.id}`}
                              aria-pressed={isActiveRev}
                              disabled={mobileRestoringRevId != null || processing}
                              className={`ml-version-pill ${isActiveRev ? 'is-active' : ''}`}
                              onClick={() => restoreMobileRevision(revision, label)}
                            >
                              <span>{label}</span>
                              <small>{revision.size === 'auto' ? '自动' : revision.size}</small>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {hasLayers && (
                    <section className="ml-layers-section" aria-label="图层列表" data-testid="layer-mobile-list-section">
                      <div className="ml-layers-head">
                        <span className="ml-layers-title">
                          <strong>图层</strong>
                          <span className="ml-layers-count">{visibleLayerCount}/{documentState.layers.length} 可见</span>
                        </span>
                        {soloLayer ? (
                          <button
                            type="button"
                            className="ml-layers-quick-btn"
                            onClick={() => setMobileSoloLayerId(null)}
                          >
                            查看合成
                          </button>
                        ) : visibleLayerCount < documentState.layers.length ? (
                          <button
                            type="button"
                            className="ml-layers-quick-btn"
                            onClick={() => commit(current => ({
                              ...current,
                              layers: current.layers.map(layer => ({ ...layer, visible: true })),
                            }))}
                          >
                            全部显示
                          </button>
                        ) : null}
                      </div>

                      <div className="ml-layer-list" role="list" data-testid="layer-mobile-list">
                        {reversedLayers.map(item => {
                          const isSolo = soloLayer?.id === item.id
                          const isSelected = documentState.selected_layer_id === item.id
                          const isVisible = item.visible !== false
                          const dimLabel = item.size
                            || (item.display_width && item.display_height
                              ? `${Math.round(item.display_width)}×${Math.round(item.display_height)}`
                              : '')
                          return (
                            <div
                              key={item.id}
                              role="listitem"
                              data-testid={`layer-mobile-row-${item.id}`}
                              className={[
                                'ml-layer-row',
                                isSelected ? 'is-selected' : '',
                                isSolo ? 'is-solo' : '',
                                !isVisible ? 'is-hidden-layer' : '',
                              ].filter(Boolean).join(' ')}
                            >
                              <button
                                type="button"
                                className="ml-layer-row-main"
                                aria-pressed={isSolo}
                                onClick={() => {
                                  const nextSolo = toggleMobileSoloLayer(mobileSoloLayerId, item.id)
                                  setMobileSoloLayerId(nextSolo)
                                  setDocumentState(current => ({ ...current, selected_layer_id: item.id }))
                                }}
                              >
                                <span className="ml-layer-thumb">
                                  <img loading="lazy" src={item.thumbnail_url || item.local_url} alt="" />
                                </span>
                                <span className="ml-layer-meta">
                                  <span className="ml-layer-name-row">
                                    <span className="ml-layer-name">{item.name}</span>
                                    {isSolo && <span className="ml-layer-solo-pill">独显</span>}
                                  </span>
                                  <span className="ml-layer-sub">
                                    {[dimLabel, !isVisible ? '已隐藏' : ''].filter(Boolean).join(' · ') || '独立透明图层'}
                                  </span>
                                </span>
                              </button>

                              <div className="ml-layer-row-actions">
                                <button
                                  type="button"
                                  className={`ml-layer-icon-btn ${isVisible ? 'is-visible' : 'is-hidden-state'}`}
                                  data-testid={`layer-mobile-toggle-vis-${item.id}`}
                                  aria-label={isVisible ? `隐藏图层 ${item.name}` : `显示图层 ${item.name}`}
                                  aria-pressed={isVisible}
                                  title={isVisible ? '隐藏图层' : '显示图层'}
                                  onClick={event => {
                                    event.stopPropagation()
                                    updateLayer(item.id, { visible: !isVisible })
                                  }}
                                >
                                  {isVisible ? <Eye size={17} aria-hidden="true" /> : <EyeOff size={17} aria-hidden="true" />}
                                </button>
                                <button
                                  type="button"
                                  className="ml-layer-icon-btn"
                                  data-testid={`layer-mobile-export-layer-${item.id}`}
                                  aria-label={`导出图层 ${item.name} PNG`}
                                  title="导出单层 PNG"
                                  disabled={exporting || !item.local_url}
                                  onClick={event => {
                                    event.stopPropagation()
                                    exportSingleLayerPng(item)
                                  }}
                                >
                                  <Download size={16} aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      <p className="ml-list-footnote" data-testid="layer-mobile-footnote">
                        如需自由拖动、旋转或缩放单层位置，可在平板或桌面端继续编辑
                      </p>
                    </section>
                  )}
                </>
              )}
            </div>

            {project && (
              <div className="ml-bottom-bar" data-testid="layer-mobile-bottom-bar">
                <button
                  type="button"
                  className="btn btn-primary ml-bar-primary"
                  data-testid="layer-mobile-export-png"
                  disabled={exporting || (!project?.document?.layers?.length && !hasLayers)}
                  onClick={() => exportCanvas('png')}
                >
                  <Download size={15} aria-hidden="true" />
                  <span>导出 PNG</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary ml-bar-secondary"
                  data-testid="layer-save-composite-to-library"
                  disabled={exporting || !hasLayers}
                  onClick={() => setSaveToLibraryMode(soloLayer ? 'layer' : 'composite')}
                >
                  <Library size={15} aria-hidden="true" />
                  <span>存到素材库</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary ml-bar-more"
                  data-testid="layer-mobile-more-btn"
                  aria-haspopup="dialog"
                  aria-expanded={mobileMoreOpen}
                  aria-label="更多操作"
                  onClick={() => setMobileMoreOpen(true)}
                >
                  <MoreHorizontal size={16} aria-hidden="true" />
                  <span>更多</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Project Switcher BottomSheet */}
        <BottomSheet
          open={mobileProjectSheetOpen}
          onClose={() => setMobileProjectSheetOpen(false)}
          title="图层项目"
          subtitle={`共 ${projects.length} 个项目`}
          height="tall"
          className="ml-sheet"
          testId="layer-mobile-project-sheet"
          footer={(
            <button
              type="button"
              className="btn btn-primary btn-block ml-submit-btn"
              data-testid="layer-mobile-project-sheet-new"
              onClick={() => {
                setMobileProjectSheetOpen(false)
                openMobileDecomposeSheet('new')
              }}
            >
              <Plus size={15} aria-hidden="true" />
              <span>新建图层分解</span>
            </button>
          )}
        >
          {!projectsLoaded ? (
            <div className="ml-empty-card" role="status">
              <span>正在加载图层项目…</span>
            </div>
          ) : projects.length === 0 ? (
            <div className="ml-empty-card">
              <LayerExplodeArt />
              <strong>暂无图层项目</strong>
              <p>点击下方按钮从手机相册或素材库选图，发起首次图层分解。</p>
            </div>
          ) : (
            <div className="ml-project-sheet-list" role="list" aria-label="图层项目列表">
              {projects.map(item => {
                const isActive = project?.id === item.id
                const isItemProcessing = Boolean(item.current_task && ACTIVE_STATUSES.has(item.current_task.status))
                return (
                  <div
                    key={item.id}
                    role="listitem"
                    className={`ml-project-sheet-row ${isActive ? 'is-active' : ''}`}
                    data-testid={`layer-mobile-project-item-${item.id}`}
                  >
                    <button
                      type="button"
                      className="ml-project-sheet-main"
                      onClick={() => {
                        setMobileProjectSheetOpen(false)
                        openProject(item.id).catch(() => notify?.('项目载入失败', 'error'))
                      }}
                    >
                      <img
                        loading="lazy"
                        src={`/api/layer/projects/${item.id}/source`}
                        alt=""
                        className="ml-project-sheet-thumb"
                      />
                      <span className="ml-project-sheet-info">
                        <span className="ml-project-sheet-name">{item.name}</span>
                        <span className="ml-project-sheet-sub">{getLayerProjectStatusLabel(item)}</span>
                      </span>
                      {isActive && <Check size={16} className="ml-project-sheet-check" aria-hidden="true" />}
                    </button>
                    <button
                      type="button"
                      className="ml-project-sheet-del"
                      aria-label={`删除项目 ${item.name}`}
                      title={isItemProcessing ? '分解中暂不可删除' : '删除项目'}
                      disabled={isItemProcessing}
                      onClick={() => deleteProjectTarget(item)}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </BottomSheet>

        {/* New Decompose / New Version BottomSheet */}
        <BottomSheet
          open={mobileDecomposeOpen && !mobileLibraryPickOpen}
          onClose={closeMobileDecomposeSheet}
          closeDisabled={mobileSubmitting}
          title={mobileDecomposeMode === 'existing' ? (project?.current_task ? '创建新分解版本' : '分解当前源图') : '新建图层分解'}
          subtitle={mobileDecomposeMode === 'existing' && project ? `项目：${project.name}` : '选图并配置参数后立即提交后台分解'}
          height="tall"
          className="ml-sheet"
          testId="layer-mobile-decompose-sheet"
          footer={(
            <div className="ml-sheet-decompose-footer">
              <div className="ml-sheet-cost-row">
                <span>预估费用</span>
                <LayerCostEstimate
                  modern={modern}
                  modelKnown={modelKnown}
                  size={size}
                  maxImages={effectiveMobileMaxImages}
                  providerUnavailable={providerUnavailable}
                  unavailableReason={resolvedProvider.reason}
                />
              </div>
              <button
                type="button"
                className="btn btn-primary btn-block ml-submit-btn"
                data-testid="layer-mobile-submit-decompose"
                disabled={!canSubmitMobileDecompose}
                onClick={() => (mobileDecomposeMode === 'existing' ? decomposeExisting() : createAndDecompose())}
              >
                <Sparkles size={15} aria-hidden="true" />
                <span>
                  {mobileSubmitting
                    ? '提交中…'
                    : mobileDecomposeMode === 'existing' && project?.current_task
                      ? '创建新版本'
                      : '开始分解图层'}
                </span>
              </button>
            </div>
          )}
        >
          {project && (
            <div className="ml-sheet-mode-switch" role="tablist" aria-label="分解方式">
              <button
                type="button"
                role="tab"
                aria-selected={mobileDecomposeMode === 'new'}
                data-testid="layer-mobile-mode-new"
                className={`ml-sheet-mode-btn ${mobileDecomposeMode === 'new' ? 'is-active' : ''}`}
                onClick={() => {
                  setMobileDecomposeError('')
                  setMobileDecomposeMode('new')
                }}
              >
                新图片分解
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileDecomposeMode === 'existing'}
                data-testid="layer-mobile-mode-existing"
                className={`ml-sheet-mode-btn ${mobileDecomposeMode === 'existing' ? 'is-active' : ''}`}
                onClick={() => {
                  setMobileDecomposeError('')
                  setMobileDecomposeMode('existing')
                }}
              >
                {project.current_task ? '当前项目新版本' : '分解当前源图'}
              </button>
            </div>
          )}

          <div className="ml-field">
            <div className="ml-field-head">
              <span className="ml-field-label">源图片</span>
              <span className="ml-field-hint">PNG / JPEG · 512–6000px</span>
            </div>

            {mobileDecomposeMode === 'existing' && project ? (
              <div className="ml-source-preview" data-testid="layer-mobile-existing-source-preview">
                <img
                  src={`/api/layer/projects/${project.id}/source`}
                  alt={project.source_name || project.name}
                  className="ml-source-preview-thumb"
                />
                <div className="ml-source-preview-info">
                  <span className="ml-source-preview-name">{project.source_name || project.name}</span>
                  <span className="ml-source-preview-meta">
                    {processing ? '当前项目正在分解中，请稍候或切换新图片' : '复用当前项目源图生成新版本'}
                  </span>
                </div>
              </div>
            ) : (
              <>
                <div className="ml-source-buttons">
                  <button
                    type="button"
                    className="ml-source-btn"
                    data-testid="layer-mobile-pick-file"
                    disabled={mobileSubmitting}
                    onClick={() => mobileFileInputRef.current?.click()}
                  >
                    <ImagePlus size={16} aria-hidden="true" />
                    <span>从手机相册选择</span>
                  </button>
                  <button
                    type="button"
                    className="ml-source-btn"
                    data-testid="layer-mobile-pick-library"
                    disabled={mobileSubmitting}
                    onClick={() => setMobileLibraryPickOpen(true)}
                  >
                    <Library size={16} aria-hidden="true" />
                    <span>从素材库选择</span>
                  </button>
                </div>
                <input
                  ref={mobileFileInputRef}
                  className="ml-source-file-input"
                  data-testid="layer-mobile-file-input"
                  type="file"
                  accept="image/*"
                  onChange={event => {
                    handleMobilePickFile(event.target.files?.[0])
                    event.target.value = ''
                  }}
                />
                {mobileDraftSource && (
                  <div className="ml-source-preview" data-testid="layer-mobile-source-preview">
                    <img
                      src={mobileDraftSource.previewUrl}
                      alt={mobileDraftSource.name}
                      className="ml-source-preview-thumb"
                    />
                    <div className="ml-source-preview-info">
                      <span className="ml-source-preview-name">{mobileDraftSource.name}</span>
                      <span className="ml-source-preview-meta">
                        {mobileDraftSource.kind === 'file'
                          ? ['手机相册', formatMobileFileSize(mobileDraftSource.sizeBytes)].filter(Boolean).join(' · ')
                          : '全局素材库'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="ml-source-clear-btn"
                      aria-label="清除已选源图"
                      disabled={mobileSubmitting}
                      onClick={() => setMobileDraftSource(null)}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="ml-field">
            <div className="ml-field-head">
              <label className="ml-field-label" htmlFor="layer-mobile-prompt-textarea">拆分说明提示词</label>
              <span className="ml-field-hint">选填</span>
            </div>
            <textarea
              id="layer-mobile-prompt-textarea"
              className="ml-sheet-textarea"
              data-testid="layer-mobile-prompt-input"
              aria-label="图层分解提示词"
              value={prompt}
              disabled={mobileSubmitting}
              onChange={event => setPrompt(event.target.value)}
              placeholder="描述需要如何拆分主体、文字、前景与背景..."
            />
          </div>

          <details className="ml-settings" data-testid="layer-mobile-settings" open={providerUnavailable || undefined}>
            <summary>
              <span>分解设置</span>
              <span className="ml-settings-value">{[activeProvider?.name, size, modern && recognize ? 'OCR' : ''].filter(Boolean).join(' · ')}</span>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <div className="ml-settings-controls">
              <div className="ml-field">
                <div className="ml-field-head">
                  <span className="ml-field-label">分解接口</span>
                  <span className="ml-field-hint">BytePlus Ark 图像接口</span>
                </div>
                {!modelKnown ? (
                  <span className="ml-field-hint" role="status">正在载入接口配置…</span>
                ) : providerOptions.length > 0 ? (
                  <div className="ml-chip-strip" role="radiogroup" aria-label="图层分解接口" data-testid="layer-mobile-provider-chips">
                    {providerOptions.map(item => {
                      const selected = resolvedProvider.selectValue === item.id
                      const is55 = isSeedream55(item.capability_model || item.model)
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`layer-mobile-provider-${item.id}`}
                          className={`ml-provider-chip ${selected ? 'is-active' : ''}`}
                          onClick={() => {
                            setSelectedProviderId(item.id)
                            writeSessionValue(LAYER_PROVIDER_STORAGE_KEY, item.id)
                          }}
                        >
                          <span>{item.name}</span>
                          {is55 && <span className="ml-provider-chip-tag">5.5</span>}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </div>

              <div className="ml-field">
                <div className="ml-field-head">
                  <span className="ml-field-label">最大图层数</span>
                  <span className="ml-field-hint">{modern ? '含底图 · 一键点选' : '当前模型自动决定'}</span>
                </div>
                <div className="ml-segment-capsule" role="radiogroup" aria-label="最大图层数" data-testid="layer-mobile-max-layers">
                  {MOBILE_MAX_LAYER_OPTIONS.map(option => {
                    const isActive = effectiveMobileMaxChoice === option.value
                    const disabledOption = mobileSubmitting || (!modern && option.value !== 'auto')
                    return (
                      <button
                        key={String(option.value)}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        disabled={disabledOption}
                        data-testid={`layer-mobile-max-layer-${option.value}`}
                        className={`ml-segment-option ${isActive ? 'is-active' : ''}`}
                        onClick={() => {
                          setMobileMaxLayerChoice(option.value)
                          setMaxImages(resolveEffectiveMaxImages(option.value))
                        }}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
                {modelKnown && activeProvider && !modern && (
                  <span className="ml-field-hint">切换 Seedream 5.5 接口后可自定义最大图层数与 OCR 文字识别</span>
                )}
              </div>

              <div className="ml-field">
                <div className="ml-field-head">
                  <span className="ml-field-label">输出分辨率</span>
                </div>
                <div className="ml-segment-capsule cols-4" role="radiogroup" aria-label="图层分解分辨率" data-testid="layer-mobile-size-options">
                  {MOBILE_SIZE_OPTIONS.map(option => {
                    const isActive = size === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        disabled={mobileSubmitting}
                        data-testid={`layer-mobile-size-${option.value}`}
                        className={`ml-segment-option ${isActive ? 'is-active' : ''}`}
                        onClick={() => setSize(option.value)}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {modern && (
                <label className="ml-toggle-row" data-testid="layer-mobile-ocr-toggle">
                  <span>识别图层文字（OCR）</span>
                  <input
                    type="checkbox"
                    checked={recognize}
                    disabled={mobileSubmitting}
                    onChange={event => setRecognize(event.target.checked)}
                  />
                </label>
              )}
            </div>
          </details>
          {providerUnavailable && resolvedProvider.reason && (
            <div className="ml-alert" role="alert" data-testid="layer-mobile-provider-alert">
              <AlertCircle size={15} aria-hidden="true" />
              <span>{resolvedProvider.reason}</span>
            </div>
          )}

          {mobileDecomposeError && (
            <div className="ml-alert" role="alert" data-testid="layer-mobile-decompose-error">
              <AlertCircle size={15} aria-hidden="true" />
              <span>{mobileDecomposeError}</span>
            </div>
          )}
        </BottomSheet>

        {/* More Actions BottomSheet */}
        <BottomSheet
          open={mobileMoreOpen}
          onClose={() => setMobileMoreOpen(false)}
          title={project?.name || '更多操作'}
          subtitle="导出与项目管理"
          height="auto"
          className="ml-sheet"
          testId="layer-mobile-more-sheet"
        >
          <div className="ml-more-list">
            <button
              type="button"
              className="ml-more-item"
              data-testid="layer-mobile-more-jpeg"
              disabled={exporting || !hasLayers}
              onClick={() => {
                setMobileMoreOpen(false)
                exportCanvas('jpeg')
              }}
            >
              <span className="ml-more-item-icon"><Download size={16} aria-hidden="true" /></span>
              <span className="ml-more-item-text">
                <span>导出 JPEG</span>
                <small>白底合并导出全部可见图层</small>
              </span>
            </button>

            <a
              className="ml-more-item"
              data-testid="layer-mobile-more-zip"
              aria-disabled={!hasLayers || !project ? 'true' : undefined}
              href={project && hasLayers ? `/api/layer/projects/${project.id}/layers.zip` : '#'}
              onClick={event => {
                if (!project || !hasLayers) {
                  event.preventDefault()
                  return
                }
                setMobileMoreOpen(false)
              }}
            >
              <span className="ml-more-item-icon"><Package size={16} aria-hidden="true" /></span>
              <span className="ml-more-item-text">
                <span>下载图层包 ZIP</span>
                <small>打包下载当前项目所有透明图层</small>
              </span>
            </a>

            <button
              type="button"
              className="ml-more-item"
              data-testid="layer-mobile-more-new-version"
              disabled={!project || processing}
              onClick={() => {
                setMobileMoreOpen(false)
                openMobileDecomposeSheet('existing')
              }}
            >
              <span className="ml-more-item-icon"><Sparkles size={16} aria-hidden="true" /></span>
              <span className="ml-more-item-text">
                <span>新建版本</span>
                <small>基于当前源图重新配置参数分解</small>
              </span>
            </button>

            <div className="ml-more-divider" role="separator" />

            <button
              type="button"
              className="ml-more-item is-danger"
              data-testid="layer-mobile-more-delete"
              disabled={!project || processing}
              onClick={() => {
                setMobileMoreOpen(false)
                deleteProject()
              }}
            >
              <span className="ml-more-item-icon"><Trash2 size={16} aria-hidden="true" /></span>
              <span className="ml-more-item-text">
                <span>删除当前项目</span>
                <small>仅移除本项目，不影响全局素材库原图</small>
              </span>
            </button>
          </div>
        </BottomSheet>

        {mobileLibraryPickOpen && (
          <UnifiedAssetLibrary
            title="从素材库选择源图"
            applyLabel="选为源图"
            allowedKinds={['image']}
            initialKind="image"
            selectionLimit={1}
            onApply={handleMobileApplyLibrarySource}
            onClose={() => setMobileLibraryPickOpen(false)}
          />
        )}

        {saveToLibraryMode && project && (
          <LayerSaveToLibraryDialog
            project={project}
            documentState={documentState}
            selectedLayer={selectedLayer}
            initialTarget={saveToLibraryMode}
            canvasContext={currentCanvasContext}
            onReturnToCanvas={currentCanvasContext ? handleReturnSavedAssetToCanvas : null}
            onClose={() => setSaveToLibraryMode(null)}
            onLocate={media => {
              setSaveToLibraryMode(null)
              setLocateLibrary({ folderId: media.folder_id || 'root', mediaId: media.id })
            }}
            notify={notify}
          />
        )}
        {locateLibrary && (
          <UnifiedAssetLibrary
            browseOnly
            initialFolderId={locateLibrary.folderId}
            focusMediaIds={[locateLibrary.mediaId]}
            onClose={() => setLocateLibrary(null)}
          />
        )}
      </section>
    )
  }

  return (
    <section className={`layer-studio ${isTablet ? 'is-tablet' : ''}`.trim()} data-testid="layer-studio">
      <header className="layer-studio-commandbar liquid-glass">
        <div className="layer-project-identity">
          {isTablet && (
            <button
              type="button"
              data-testid="layer-tablet-toggle-left"
              aria-expanded={tabletPanel === 'left'}
              className={`layer-tablet-toggle-btn ${tabletPanel === 'left' ? 'is-active' : ''}`}
              onClick={() => setTabletPanel(current => current === 'left' ? null : 'left')}
            >
              <FolderOpen size={14} aria-hidden="true" />
              <span>项目</span>
            </button>
          )}
          <Layers3 size={16} className="text-accent" aria-hidden="true" />
          <strong>{project?.name || '图层工作室'}</strong>
          {project && <span className={`layer-save-state state-${saveState}`}><Save size={11} />{saveState === 'saving' ? '保存中' : saveState === 'error' ? '保存失败' : '已保存'}</span>}
        </div>
        <div className="layer-command-tools">
          <IconButton label="撤销 (Ctrl+Z)" onClick={undo} disabled={history.current.length === 0}><Undo2 size={15} /></IconButton>
          <IconButton label="重做 (Ctrl+Shift+Z)" onClick={redo} disabled={future.current.length === 0}><Redo2 size={15} /></IconButton>
          <span className="layer-command-divider" />
          <IconButton label="缩小" onClick={() => setZoom(value => Math.max(0.25, value - 0.15))}><ZoomOut size={15} /></IconButton>
          <button type="button" className="layer-zoom-value" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
          <IconButton label="放大" onClick={() => setZoom(value => Math.min(4, value + 0.15))}><ZoomIn size={15} /></IconButton>
          <IconButton label="适应画布" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }) }}><Maximize size={15} /></IconButton>
        </div>
        <div className="layer-export-actions">
          {isTablet && (
            <button
              type="button"
              data-testid="layer-tablet-toggle-right"
              aria-expanded={tabletPanel === 'right'}
              className={`layer-tablet-toggle-btn ${tabletPanel === 'right' ? 'is-active' : ''}`}
              onClick={() => setTabletPanel(current => current === 'right' ? null : 'right')}
            >
              <Layers3 size={14} aria-hidden="true" />
              <span>图层 ({documentState.layers.length})</span>
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" data-testid="layer-save-composite-to-library" disabled={exporting || !documentState.layers.length} onClick={() => setSaveToLibraryMode('composite')}><Library size={14} /> 存到素材库</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={exporting||(!project?.document?.layers?.length && !documentState.layers.length)} onClick={() => exportCanvas('png')}><Download size={14} /> PNG</button>
          {!isTablet && <button type="button" className="btn btn-secondary btn-sm" disabled={exporting||!documentState.layers.length} onClick={() => exportCanvas('jpeg')}><Download size={14} /> JPEG</button>}
          <a className={`btn btn-sm ${documentState.layers.length ? 'btn-primary' : 'btn-secondary pointer-events-none opacity-40'}`} href={project ? `/api/layer/projects/${project.id}/layers.zip` : '#'}><Download size={14} /> 图层包</a>
        </div>
      </header>

      {isTablet && tabletPanel && (
        <div
          className="layer-tablet-drawer-backdrop"
          aria-hidden="true"
          onClick={() => setTabletPanel(null)}
        />
      )}

      <aside className={`layer-studio-left liquid-glass ${isTablet && tabletPanel === 'left' ? 'is-tablet-open' : ''}`.trim()}>
        <div className="layer-panel-heading">
          <FolderOpen size={14} />项目
          <span className="layer-heading-actions">
            <button type="button" data-testid="layer-sidebar-pick-library" onClick={() => setShowLibraryPicker(true)} title="从素材库选择源图" aria-label="从素材库选择源图"><Library size={14} /></button>
            <button type="button" onClick={() => { writeSessionValue(LAST_PROJECT_STORAGE_KEY, null); setProject(null); setSourceFile(null); setSourcePreview(''); setDocumentState(EMPTY_DOCUMENT); if (isTablet) setTabletPanel(null) }} title="新建项目" aria-label="新建项目"><Plus size={14} /></button>
            {isTablet && <button type="button" onClick={() => setTabletPanel(null)} title="关闭项目列表" aria-label="关闭项目列表"><X size={14} /></button>}
          </span>
        </div>
        <div className="layer-project-list custom-scrollbar">
          {projects.map(item => (
            <button key={item.id} type="button" className={project?.id === item.id ? 'active' : ''} onClick={() => { openProject(item.id); if (isTablet) setTabletPanel(null) }}>
              <span>{item.name}</span>
              <small>{getLayerProjectStatusLabel(item)}</small>
            </button>
          ))}
        </div>
        {project && <>
          <div className="layer-panel-heading layer-versions-heading"><RotateCcw size={14} />版本</div>
          <div className="layer-version-list custom-scrollbar">
            {(project.revisions || []).map((revision, index) => (
              <button key={revision.id} type="button" onClick={async () => {
                await axios.post(`/api/layer/projects/${project.id}/revisions/${revision.id}/restore`)
                await openProject(project.id)
                notify?.(`已恢复到 V${project.revisions.length - index}`)
              }}>
                <span>V{project.revisions.length - index}</span><small>{revision.size === 'auto' ? '自动' : revision.size}</small>
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-danger layer-delete-project" onClick={deleteProject}><Trash2 size={13} />删除项目</button>
        </>}
      </aside>

      <div className="layer-tool-rail liquid-glass">
        <IconButton label="选择图层" onClick={() => setTool('select')} className={tool === 'select' ? 'is-active' : ''}><MousePointer2 size={16} /></IconButton>
        <IconButton label="移动画布" onClick={() => setTool('pan')} className={tool === 'pan' ? 'is-active' : ''}><GripVertical size={16} /></IconButton>
      </div>

      <main
        ref={viewportRef}
        className="layer-studio-canvas"
        data-pan-x={pan.x}
        data-pan-y={pan.y}
        onDragEnter={event => {
          if (project) return
          event.preventDefault()
          sourceDragDepthRef.current += 1
          setSourceDragging(true)
        }}
        onDragOver={event => { if (!project) event.preventDefault() }}
        onDragLeave={event => {
          if (project) return
          event.preventDefault()
          sourceDragDepthRef.current = Math.max(0, sourceDragDepthRef.current - 1)
          if (sourceDragDepthRef.current === 0) setSourceDragging(false)
        }}
        onDrop={event => {
          if (!project) {
            event.preventDefault()
            sourceDragDepthRef.current = 0
            setSourceDragging(false)
            chooseSource(event.dataTransfer.files?.[0])
          }
        }}
      >
        {!project && sourcePreview ? (
          <div className="layer-source-stage" data-testid="layer-source-stage">
            <img src={sourcePreview} alt={sourceFile ? `源图 ${sourceFile.name}` : '源图'} />
            <div className="layer-source-status" role="status">正在载入源图…</div>
          </div>
        ) : !project && restoringProject ? (
          null
        ) : !project ? (
          <div
            className="layer-studio-empty"
            data-testid="layer-source-drop-zone"
            data-dragging={sourceDragging ? 'true' : undefined}
            onClick={() => fileInputRef.current?.click()}
          >
            <LayerExplodeArt />
            <strong>添加一张源图片</strong>
            <span>PNG / JPEG · 512×512 至 6000×6000</span>
            <div className="layer-empty-actions" onClick={event => event.stopPropagation()}>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => fileInputRef.current?.click()}>选择本地图片</button>
              <button type="button" className="btn btn-primary btn-sm" data-testid="layer-pick-from-library" disabled={busy} onClick={() => setShowLibraryPicker(true)}><Library size={14} />从素材库选择</button>
            </div>
            <input ref={fileInputRef} type="file" accept="image/png,image/jpeg" onChange={event => { chooseSource(event.target.files?.[0]); event.target.value = '' }} />
          </div>
        ) : !currentTask && documentState.layers.length === 0 ? (
          <div className="layer-source-stage" data-testid="layer-source-stage">
            <img src={`/api/layer/projects/${project.id}/source`} alt={`源图 ${project.source_name || project.name}`} />
          </div>
        ) : processing ? (
          <div className="layer-processing-stage">
            <img src={`/api/layer/projects/${project.id}/source`} alt="正在分解的源图" />
            <div className="layer-processing-rain"><CodeRainCanvas status="submitting" /></div>
            <div className="layer-processing-status"><Sparkles size={15} />正在构建图层 · {currentTask?.progress || 0}%</div>
          </div>
        ) : currentTask?.status === 'failed' && documentState.layers.length === 0 ? (
          <div className="layer-studio-failed"><strong>图层分解失败</strong><span>{currentTask.error}</span></div>
        ) : (
          <Stage
            ref={stageRef}
            width={viewport.width}
            height={viewport.height}
            scaleX={stageScale}
            scaleY={stageScale}
            x={stagePosition.x}
            y={stagePosition.y}
            draggable={tool === 'pan'}
            onDragEnd={event => {
              if (event.target !== event.target.getStage()) return
              const centeredX = (viewport.width - documentState.canvas.width * stageScale) / 2
              const centeredY = (viewport.height - documentState.canvas.height * stageScale) / 2
              setPan({ x: event.target.x() - centeredX, y: event.target.y() - centeredY })
            }}
            onMouseDown={event => { if (event.target === event.target.getStage()) commit(current => ({ ...current, selected_layer_id: null })) }}
          >
            <Layer>
              <Group clip={{ x: 0, y: 0, width: documentState.canvas.width, height: documentState.canvas.height }}>
                {documentState.layers.map(item => (
                  <CanvasLayer
                    key={item.id}
                    item={item}
                    selected={item.id === documentState.selected_layer_id}
                    interactive={tool === 'select'}
                    nodeRef={node => { if (node) layerNodes.current.set(item.id, node); else layerNodes.current.delete(item.id) }}
                    onSelect={() => commit(current => ({ ...current, selected_layer_id: item.id }))}
                    onChange={updates => updateLayer(item.id, updates)}
                  />
                ))}
              </Group>
              <Transformer ref={transformerRef} rotateEnabled enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right']} />
            </Layer>
          </Stage>
        )}
      </main>

      <aside className={`layer-studio-right ${isTablet && tabletPanel === 'right' ? 'is-tablet-open' : ''}`.trim()}>
        <div className="layer-panel-heading layer-studio-right-head">
          <span className="pf-kind-box"><Layers3 size={14} aria-hidden="true" className="pf-kind-icon" /></span>
          <strong>图层</strong>
          <span className="layer-count-badge">{documentState.layers.length}</span>
          {isTablet && (
            <button type="button" onClick={() => setTabletPanel(null)} title="关闭图层与属性栏" aria-label="关闭图层与属性栏" className="ml-1 inline-flex items-center justify-center rounded p-1 text-fg-2 hover:text-fg-1">
              <X size={14} />
            </button>
          )}
        </div>
        <div className="studio-layer-list custom-scrollbar">
          {[...documentState.layers].reverse().map(item => (
            <div
              key={item.id}
              className={`studio-layer-row ${item.id === documentState.selected_layer_id ? 'active' : ''}`}
              draggable
              onDragStart={() => setDraggedLayerId(item.id)}
              onDragOver={event => event.preventDefault()}
              onDrop={() => { reorderLayer(draggedLayerId, item.id); setDraggedLayerId(null) }}
              onClick={() => commit(current => ({ ...current, selected_layer_id: item.id }))}
            >
              <GripVertical size={12} className="layer-row-grip" />
              <button type="button" title={item.visible ? '隐藏图层' : '显示图层'} onClick={event => { event.stopPropagation(); updateLayer(item.id, { visible: !item.visible }) }}>{item.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
              <img loading="lazy" src={item.thumbnail_url || item.local_url} alt="" />
              <span><strong>{item.name}</strong><small>{item.size}</small></span>
              <button type="button" title={item.locked ? '解锁图层' : '锁定图层'} onClick={event => { event.stopPropagation(); updateLayer(item.id, { locked: !item.locked }) }}>{item.locked ? <Lock size={13} /> : <LockOpen size={13} />}</button>
            </div>
          ))}
        </div>
        <div className="layer-properties">
          <div className="layer-panel-heading layer-properties-heading">属性</div>
          {selectedLayer ? <>
            <label>名称<input value={selectedLayer.name} onChange={event => updateLayer(selectedLayer.id, { name: event.target.value })} /></label>
            <div className="layer-property-grid">
              <label>X<input type="number" value={Math.round(selectedLayer.x)} onChange={event => updateLayer(selectedLayer.id, { x: Number(event.target.value) })} /></label>
              <label>Y<input type="number" value={Math.round(selectedLayer.y)} onChange={event => updateLayer(selectedLayer.id, { y: Number(event.target.value) })} /></label>
              <label>W<input type="number" min="1" value={Math.round(selectedLayer.display_width)} onChange={event => updateLayer(selectedLayer.id, { display_width: Number(event.target.value) })} /></label>
              <label>H<input type="number" min="1" value={Math.round(selectedLayer.display_height)} onChange={event => updateLayer(selectedLayer.id, { display_height: Number(event.target.value) })} /></label>
              <label>角度<input type="number" value={Math.round(selectedLayer.rotation || 0)} onChange={event => updateLayer(selectedLayer.id, { rotation: Number(event.target.value) })} /></label>
              <label>透明度<input type="number" min="0" max="100" value={Math.round((selectedLayer.opacity ?? 1) * 100)} onChange={event => updateLayer(selectedLayer.id, { opacity: Number(event.target.value) / 100 })} /></label>
            </div>
            <LayerOcrDetails value={selectedLayer.text_recognition} notify={notify}/>
            {selectedLayer.description && <p>{selectedLayer.description}</p>}
            <div className="layer-property-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                data-testid="layer-save-layer-to-library"
                disabled={busy}
                onClick={() => setSaveToLibraryMode('layer')}
              >
                <Library size={13} />存此图层到素材库
              </button>
              {!selectedLayer.locked && <button type="button" className="btn btn-ghost btn-danger layer-property-delete" onClick={() => commit(current => ({ ...current, layers: current.layers.filter(layer => layer.id !== selectedLayer.id), selected_layer_id: null }))}><Trash2 size={13} />删除图层</button>}
            </div>
          </> : <div className="layer-properties-empty">选择一个图层</div>}
        </div>
      </aside>

      <footer className={`layer-prompt-dock liquid-glass-strong ${modern ? 'layer-prompt-modern' : ''}`}>
        <div className="layer-provider-field">
          <span className="layer-provider-field-label"><Sparkles size={13} />图层接口</span>
          <Select
            className={`layer-provider-select ${providerUnavailable ? 'is-invalid' : ''}`}
            value={resolvedProvider.selectValue}
            onChange={nextId => {
              setSelectedProviderId(nextId)
              writeSessionValue(LAYER_PROVIDER_STORAGE_KEY, nextId)
            }}
            ariaLabel="图层分解接口"
            placeholder={!modelKnown ? '载入接口…' : '暂无可用接口'}
            disabled={!modelKnown || providerSelectOptions.length === 0}
            options={providerSelectOptions}
          />
        </div>
        <textarea value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="描述需要如何拆分主体、文字、前景与背景..." aria-label="图层分解提示词" />
        {modern && (
          <>
            <label className="layer-dock-field">
              <span>最大输出数（含底图）</span>
              <input
                aria-label="最大输出数"
                type="number"
                min="2"
                max="100"
                step="1"
                value={maxImages}
                onChange={e => setMaxImages(e.target.value === '' ? '' : Number(e.target.value))}
              />
              {maxImages > ARK_DEFAULT_IMAGES_PER_MINUTE && maxImages <= 100 && (
                <small role="status">BytePlus 默认每分钟限 {ARK_DEFAULT_IMAGES_PER_MINUTE} 张，超过可能被拒绝</small>
              )}
            </label>
            <label className="layer-dock-check">
              <input aria-label="识别文字" type="checkbox" checked={recognize} onChange={e => setRecognize(e.target.checked)} />
              <span>识别文字</span>
            </label>
          </>
        )}
        <Select className="layer-size-select" value={size} onChange={setSize} ariaLabel="图层分解分辨率" options={[{ value: 'auto', label: '自动' }, '1K', '1.5K', '2K']} />
        <div className="layer-decompose-action">
          <button
            type="button"
            className="btn btn-primary btn-lg"
            disabled={busy || processing || !modelKnown || providerUnavailable || (modern && (!Number.isInteger(maxImages) || maxImages < 2 || maxImages > 100)) || !project}
            onClick={decomposeAgain}
          >
            <Sparkles size={14} />{processing ? '分解中' : project?.current_task ? '创建新版本' : '分解图层'}
          </button>
          <LayerCostEstimate
            modern={modern}
            modelKnown={modelKnown}
            size={size}
            maxImages={maxImages}
            providerUnavailable={providerUnavailable}
            unavailableReason={resolvedProvider.reason}
          />
        </div>
        {providerUnavailable && resolvedProvider.reason && (
          <div className="layer-provider-alert" role="alert" data-testid="layer-provider-alert">
            {resolvedProvider.reason}
          </div>
        )}
      </footer>

      {showLibraryPicker && (
        <UnifiedAssetLibrary
          title="从素材库选择源图"
          applyLabel="载入为源图"
          allowedKinds={['image']}
          initialKind="image"
          selectionLimit={1}
          onApply={handleApplyLibrarySource}
          onClose={() => setShowLibraryPicker(false)}
        />
      )}
      {saveToLibraryMode && project && (
        <LayerSaveToLibraryDialog
          project={project}
          documentState={documentState}
          selectedLayer={selectedLayer}
          initialTarget={saveToLibraryMode}
          canvasContext={currentCanvasContext}
          onReturnToCanvas={currentCanvasContext ? handleReturnSavedAssetToCanvas : null}
          onClose={() => setSaveToLibraryMode(null)}
          onLocate={media => {
            setSaveToLibraryMode(null)
            setLocateLibrary({ folderId: media.folder_id || 'root', mediaId: media.id })
          }}
          notify={notify}
        />
      )}
      {locateLibrary && (
        <UnifiedAssetLibrary
          browseOnly
          initialFolderId={locateLibrary.folderId}
          focusMediaIds={[locateLibrary.mediaId]}
          onClose={() => setLocateLibrary(null)}
        />
      )}
    </section>
  )
}
