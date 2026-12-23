import React, { useState, useEffect, useRef, useCallback } from 'react'
import axios from 'axios'
import TextToImage from './components/TextToImage'
const ImageToImage = lazyPanel(() => import('./components/ImageToImage'))
import ImageOutputControls from './components/image-parameters/ImageOutputControls'
import useImageDimensionDraft from './components/image-parameters/useImageDimensionDraft'
import {imageCapabilities,imageResolutionOptions,imageTabParams,imageTabPatch,imageParameterIssues,imageRequestFields,imageSizePatch,imageSizeSummary as getImageSizeSummary,isSeedream55,sanitizeImageTabForProvider} from './lib/imageGenerationRules'
const PromptCollection = lazyPanel(() => import('./components/PromptCollection'))
import TaskGallery from './components/TaskGallery'
import GlobalTaskCenter from './components/GlobalTaskCenter'
const PngInfoModal = lazyPanel(() => import('./components/PngInfoModal'))
import useModalFocus, { isTopModal } from './components/ui/useModalFocus'
const ReferenceMediaModal = lazyPanel(() => import('./components/ReferenceMediaModal'))
const ToolAssetLibrary = lazyPanel(() => import('./components/library/ToolAssetLibrary'))
import PromptMentionTextarea from './components/PromptMentionTextarea'
import useCharacterLibrary from './components/canvas/useCharacterLibrary'
import { characterMentionItems } from './lib/canvasCharacters'
import { applyStandaloneCharacterInsert } from './lib/standaloneCharacters'
import { insertTextNatively } from './lib/promptLibrary'
import SortableReferenceItem, { moveArrayItem } from './components/SortableReferenceItem'
import IconButton from './components/ui/IconButton'
import BrandMark from './components/ui/BrandMark'
import SegmentedControl from './components/ui/SegmentedControl'
import useSlidingIndicator from './components/ui/slidingIndicator.js'
import { usePageEnter } from './lib/useArrivals.js'
import BottomSheet from './components/ui/BottomSheet'
import askConfirm from './components/ui/askConfirm'
import MobileBottomNav from './components/mobile/MobileBottomNav'
import MobileHeaderMenu, { CreateTypeSwitch } from './components/mobile/MobileHeaderMenu'
import MobileMePage from './components/mobile/MobileMePage'
import { hidesShellTabBar, isCreationMode, isShellOnlyMode, modeForShellTab, shellPageTitle, canExpandShellRail } from './components/mobile/mobileShellTabs.js'
const CostLedgerPanel = lazyPanel(() => import('./components/canvas/CostLedgerPanel'))
import MobileToolShell from './components/mobile/MobileToolShell'
import {
  MobileAudioParams,
  MobileAudioRefsStrip,
  MobileImageParams,
  MobileImageRefsStrip,
  MobileParamsSheetFooter,
  MobileVideoParams,
  MobileVideoRefsStrip,
} from './components/mobile/MobileParamControls'
import './components/mobile/mobileShell.css'
import {
  buildAudioMobileSummary,
  buildImageMobileSummary,
  buildVideoMobileSummary,
  formatAudioSampleRateShort,
  formatAudioSpeakerLabel,
  formatRatioShortLabel,
  formatVideoModelShortName,
  isStandaloneToolMode,
  nextImageResolution,
  resolveMobileToolTabAfterReuse,
  resolveMobileToolTabAfterSubmit,
} from './components/mobile/mobileShellHelpers.js'
import useViewportMode from './lib/useViewportMode'
import useReferenceVideoDurations from './components/canvas/useReferenceVideoDurations'
import { RatioGlyph, imageRatioPrefix, PanelHeader, PanelSection, PanelField, PanelToggle, CollapsibleAdvanced, CostEstimateFooter } from './components/properties/PropertiesPrimitives'
import { motion, AnimatePresence } from 'framer-motion'
import ReactDOM from 'react-dom'
import { Play, Settings, Cpu, Grid3X3, X, Maximize2, Save, ImageDown, Film, LogOut, Check, Image as ImageIcon, Images, Library, ListTodo, Plus, AudioLines, CircleAlert, AlertTriangle, FileSearch, Layers3, Plug, Clock3, Mic, Music, SlidersHorizontal, Volume2, VolumeX, Subtitles, AtSign } from 'lucide-react'
import {videoCapabilities as getVideoCapabilities,videoDurations,videoRatio,videoRatioLabel,videoResolutionLabel,videoOutputFormatLabel,videoOutputSummary,videoAdaptiveRatioGuardrail,videoTaskTypeChangePatch,videoParameterError,videoReferenceDurationError,normalizeVideoTaskType,VIDEO_RATIOS,VIDEO_AUTO_DURATION,isKlingModel,KLING_NOTE,fallbackVideoResolution,videoResolutionOptions,videoPromptError} from './lib/videoGenerationRules.js'
import { estimateBytePlusVideoCost, estimateImageParamsCost, formatUsdEstimate, IMAGE_PRICING, videoEstimateBasis, estimateSeedAudioCost, describeAudioEstimate } from './lib/byteplusPricing'
import { persistWorkspaceBlob, useWorkspaceObjectUrls, useWorkspaceState, workspaceImageFields } from './lib/useWorkspaceState'
import { initialTabMode, readTabMode, writeTabMode } from './lib/canvasLastLocation'
import { readCanvasUrlRoute } from './lib/canvasUrlRoute.js'
import {
  SEEDANCE_20, SEEDANCE_25, SEEDANCE_25_MODERATED, SEEDANCE_26, KLING_45, CUPSY_VIDEO_MODELS, videoModelOptions, videoModelLabel,
  SEED_AUDIO_10, SEED_AUDIO_15, CUPSY_AUDIO_MODEL, CUPSY_AUDIO_MODELS,
  AUDIO_OUTPUT_FORMATS, AUDIO_SAMPLE_RATES, AUDIO_SPEAKERS, AUDIO_SUBTITLE_FORMATS,
  VIDEO_MODEL_CAPABILITIES, audioModelLabel, effectiveAudioModel, audioCapabilities,
  audioFormatOptions, audioSampleRateOptions, canvasAudioIssue,
} from './lib/generationSettings.js'
import {
  currentPromptMentionItems, restoredTaskReferences, isImageFile, isVideoFile, isAudioFile,
  readFileDataUrl, videoDropZoneHandlers, isDirectImageReferenceUrl, isLibraryMediaUrl, libraryItemToImageReference,
  libraryItemToVideoImageReference, libraryItemToVideoReference, libraryItemToVideoAudioReference,
  libraryItemToAudioToolReference, buildVideoGenerateSubmission, buildAudioReferencePayload,
} from './lib/referenceMedia.js'
import { makeImgTab, makeVideoTab, DEFAULT_AUDIO_FORM, IMAGE_WORKSPACE_OPTIONS, VIDEO_WORKSPACE_OPTIONS } from './lib/workspaceTabs.js'
import { TASK_CENTER_EVENT, TASK_CENTER_MODES } from './lib/taskCenterLink.js'
import { describeTaskParamsPatch, sanitizeTaskParamsPatch } from './components/gallery/taskFailureRecovery.js'
import { getToolCapabilities } from './lib/canvasApi.js'
import { resolveToolProvider, optionById, selectionFromOption, isVideoFastAvailable, toolSubmitProfileFields } from './lib/toolProviderSelection.js'
import { CANVAS_LOCATE_NODE_EVENT, CANVAS_RAIL_STATE_EVENT, LAYER_OPEN_SOURCE_EVENT, buildLayerSourceRequest, queueCanvasPngInfo, requestCanvasPngInfo, requestCanvasTogglePrompts, requestLayerSource, takePendingLayerSource } from './lib/canvasBridge.js'

// Keep loading boundaries local so navigation and existing forms stay usable.
function lazyPanel(load) {
  const Component = React.lazy(load)
  return function LazyPanel(props) {
    return <React.Suspense fallback={<div role="status" aria-label="正在加载" className="h-full w-full flex-1" />}><Component {...props} /></React.Suspense>
  }
}

axios.defaults.withCredentials = true

const LayerStudio = React.lazy(() => import('./components/LayerStudio'))
const CanvasStudio = React.lazy(() => import('./components/canvas/CanvasStudio'))
const ProviderSettings = React.lazy(() => import('./components/providers/ProviderSettings'))

const IMAGE_TOOL_ADVANCED_KEY = 'ink-traces.tool.image-advanced.v1'
// Left to right as in the header, so a page enters from the side its tab is on.
const MODE_ORDER = ['canvas', 'image', 'layer', 'video', 'audio', 'tasks', 'library', 'me']
const VIDEO_TOOL_ADVANCED_KEY = 'ink-traces.tool.video-advanced.v1'
const AUDIO_TOOL_ADVANCED_KEY = 'ink-traces.tool.audio-advanced.v1'
function ImageToolAdvanced(props) {
  return <CollapsibleAdvanced storageKey={IMAGE_TOOL_ADVANCED_KEY} {...props} />
}

// UI-W1-STANDALONE-20261203 (I-20): 顶栏模式切换只占一个 Tab 位（roving tabindex）。
// 保留 role=group + aria-pressed 按钮语义与 SegmentedControl 同款类名；方向键/Home/End 只移动焦点，
// Enter/Space 才切换模式（切模式会触发画布离开守卫，不随方向键自动激活）。
function HeaderModeSwitch({ value, options, onChange, label, className = '' }) {
  const buttonRefs = useRef([])
  const slide = useSlidingIndicator()
  const activeIndex = Math.max(0, options.findIndex(option => option.value === value))
  const [focusIndex, setFocusIndex] = useState(activeIndex)
  useEffect(() => { setFocusIndex(activeIndex) }, [activeIndex])
  const handleKeyDown = event => {
    const last = options.length - 1
    const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (focusIndex >= last ? 0 : focusIndex + 1)
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (focusIndex <= 0 ? last : focusIndex - 1)
        : event.key === 'Home' ? 0
          : event.key === 'End' ? last
            : null
    if (next === null) return
    event.preventDefault()
    setFocusIndex(next)
    buttonRefs.current[next]?.focus()
  }
  return (
    <div
      ref={slide}
      className={`liquid-segmented inline-flex p-0.5 ${className}`.trim()}
      role="group"
      aria-label={label}
      data-testid="header-mode-switch"
      onKeyDown={handleKeyDown}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusIndex(activeIndex) }}
    >
      {options.map(({ value: optionValue, label: optionLabel, icon: Icon }, index) => {
        const active = value === optionValue
        return (
          <button
            key={optionValue}
            ref={node => { buttonRefs.current[index] = node }}
            type="button"
            aria-pressed={active}
            tabIndex={index === focusIndex ? 0 : -1}
            onFocus={() => setFocusIndex(index)}
            onClick={() => onChange(optionValue)}
            className={`segment-button inline-flex min-h-8 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors ${
              active ? 'segment-button-active text-fg-1' : 'text-fg-2 hover:text-fg-1'
            }`}
          >
            {Icon && <Icon size={13} />}
            {optionLabel}
          </button>
        )
      })}
    </div>
  )
}

// UI-W1-STANDALONE-20261203 (Q5/I-06)：独立页生成操作区。桌面吸底在右侧参数栏费用估算下方（docked）；
// 手机/平板走 MobileToolShell 卡内唯一「生成」。接口不可用时按钮旁给「前往接口管理」直达入口。
// docked: false = prompt pane bottom; true = desktop inspector footer
// (UI-W2-FOLLOWUPS: cost + generate together at the bottom of the params area, like desktop).
// 桌面右栏「接口」下方已写明接口不可用的原因，此处只留「前往接口管理」，不再重复同一句。
function StandaloneGenerateActions({ kind, label, alert, onGenerate, disabled, title, providerUnavailable, onOpenProviders, docked }) {
  return (
    <div
      data-testid={`${kind}-generate-actions`}
      className={docked
        ? 'pf-panel-footer inspector-generate-actions !border-t-0 !shadow-none px-4 pb-3 pt-1'
        : 'prompt-actions p-3 border-t border-line z-10'}
    >
      {!(docked && providerUnavailable) && alert}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onGenerate}
          disabled={disabled}
          title={title}
          className="btn btn-primary btn-lg btn-block min-w-0 flex-1"
        >
          <Play size={14} fill="currentColor" /> <span>{label}</span>
        </button>
        {providerUnavailable && (
          <button
            type="button"
            data-testid={`${kind}-open-provider-settings`}
            onClick={onOpenProviders}
            className="btn btn-secondary btn-lg shrink-0"
          >
            <Settings size={14} aria-hidden="true" /> <span>前往接口管理</span>
          </button>
        )}
      </div>
    </div>
  )
}

function cupsyVideoModel(current, preferred) {
  if (CUPSY_VIDEO_MODELS.includes(current)) return current
  return CUPSY_VIDEO_MODELS.includes(preferred) ? preferred : SEEDANCE_25
}

function App({ onLogout }) {
  const handleLogout = async () => {
    await axios.post('/api/logout').catch(() => {})
    onLogout()
  }

  const { isMobile, isTablet, isDesktop, width: viewportWidth } = useViewportMode()
  const [showParamsSheet, setShowParamsSheet] = useState(false)
  const [paramsFocusSection, setParamsFocusSection] = useState('')
  const [mobileToolTab, setMobileToolTab] = useState('create')
  const [showPromptCollection, setShowPromptCollection] = useState(false)
  const [, setCanvasRailPanel] = useState(null)
  const [showGlobalLibrary, setShowGlobalLibrary] = useState(false)
  const [showPngInfo, setShowPngInfo] = useState(false)
  const [referenceMedia, setReferenceMedia] = useState(null)
  const [showFullEditor, setShowFullEditor] = useState(false)
  const [showEditorVault, setShowEditorVault] = useState(false)
  const [showCupsyAssets, setShowCupsyAssets] = useState(false)
  const libraryOwner=useRef(null),libraryContext=useRef(null)
  const [showProviderSettings, setShowProviderSettings] = useState(false)
  const [providerRevision, setProviderRevision] = useState(0)
  const [notification, setNotification] = useState(null)
  const notificationTimer = useRef(null)
  // MOB-M1-SHELL-20261203: a fresh tab on a phone/tablet opens 「创作」 (image); the desktop keeps the canvas (11-14),
  // and a shared canvas link (?project=&canvas=) still opens the canvas.
  const [appMode, setTabAppMode] = useState(() => {
    if (!readTabMode() && (isMobile || isTablet) && !readCanvasUrlRoute()) { writeTabMode('image'); return 'image' }
    return initialTabMode()
  })
  const [globalTaskCenterType, setGlobalTaskCenterType] = useState('all')
  const appShellRef = useRef(null)
  // MOB-M1-SHELL-20261203 (scheme A): phone tab bar / tablet rail state. 「创作」 remembers the last creation
  // type of this tab; 「我的 › 回收站」 opens the task center on its trash view; the layer studio's back button
  // returns to the page it was opened from.
  const isShellLayout = isMobile || isTablet
  const [lastCreationMode, setLastCreationMode] = useState(() => (isCreationMode(appMode) ? appMode : 'image'))
  const [shellRailExpanded, setShellRailExpanded] = useState(false)
  const [taskCenterView, setTaskCenterView] = useState({ view: 'all', key: 0 })
  const [showCostLedger, setShowCostLedger] = useState(false)
  const layerReturnModeRef = useRef('me')
  const shellRailExpandable = isTablet && canExpandShellRail(viewportWidth)

  useEffect(() => {
    if (isDesktop) setShowParamsSheet(false)
  }, [isDesktop])

  useEffect(() => {
    setShowParamsSheet(false)
    setParamsFocusSection('')
  }, [appMode])

  const openMobileParams = useCallback((section = '') => {
    setParamsFocusSection(section || '')
    setShowParamsSheet(true)
  }, [])

  const closeMobileParams = useCallback(() => {
    setShowParamsSheet(false)
    setParamsFocusSection('')
  }, [])

  const notify = useCallback((message, tone = 'success') => {
    window.clearTimeout(notificationTimer.current)
    setNotification({ message, tone })
    notificationTimer.current = window.setTimeout(() => setNotification(null), 2800)
  }, [])

  useEffect(() => () => window.clearTimeout(notificationTimer.current), [])

  useEffect(() => {
    const shell = appShellRef.current
    if (!shell || appMode === 'canvas' || isMobile || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    let frameId = null

    const updateHighlight = (event) => {
      cancelAnimationFrame(frameId)
      frameId = requestAnimationFrame(() => {
        const rect = shell.getBoundingClientRect()
        shell.style.setProperty('--glass-light-x', `${((event.clientX - rect.left) / rect.width) * 100}%`)
        shell.style.setProperty('--glass-light-y', `${((event.clientY - rect.top) / rect.height) * 100}%`)
      })
    }

    shell.addEventListener('pointermove', updateHighlight, { passive: true })
    return () => {
      shell.removeEventListener('pointermove', updateHighlight)
      cancelAnimationFrame(frameId)
    }
  }, [appMode, isMobile])

  const [apiProvider, setApiProvider] = useState('ark')
  const [providerInfoReady, setProviderInfoReady] = useState(false)
  const [imageProviders, setImageProviders] = useState({})
  const [toolCapabilities, setToolCapabilities] = useState({ image: [], video: [], audio: [] })
  const [toolRawProviders, setToolRawProviders] = useState({ image: null, video: null, audio: null, saved: null })
  const [capabilitiesReady, setCapabilitiesReady] = useState(false)
  const capabilitiesFetchSeq = useRef(0)

  // 图片生成表单。沿用旧 workspace key，在加载后收敛为单一表单。
  const [imgTabs, setImgTabs, imgWorkspace] = useWorkspaceState('img_tabs', [makeImgTab(1)], IMAGE_WORKSPACE_OPTIONS)
  const [activeImgTabId, setActiveImgTabId] = useWorkspaceState('img_activeTab', 1)

  const activeImgTab = imgTabs.find(t => t.id === activeImgTabId) || imgTabs[0] || makeImgTab(1)
  const createReferencePreview = useWorkspaceObjectUrls([imgTabs, referenceMedia])

  const updateImgTab = useCallback((id, updates) => {
    setImgTabs(prev => prev.map(t => {
      if (t.id !== id) return t
      const resolvedUpdates = typeof updates === 'function' ? updates(t) : updates
      return { ...t, ...resolvedUpdates }
    }))
  }, [setImgTabs])

  // 顶部模式切换：image / video / audio
  // WINDOW-PROJECT-20261114: the server appMode is still written on every switch, but it no longer
  // decides where a fresh tab lands: a new tab always opens the canvas (user decision 11-14);
  // a reload keeps this tab's own tool.
  const [, setServerAppMode] = useWorkspaceState('appMode', 'canvas')
  const mainRef = useRef(null)
  usePageEnter(mainRef, appMode, MODE_ORDER, !isDesktop)
  const setAppMode = useCallback(mode => { setTabAppMode(mode); writeTabMode(mode); setServerAppMode(mode) }, [setServerAppMode])
  const canvasBeforeLeave = useRef(null), modeSwitchPending = useRef(false)
  async function changeAppMode(mode) {
    if (mode === appMode) return true
    if (modeSwitchPending.current) return false
    modeSwitchPending.current = true
    try {
      if (appMode === 'canvas' && canvasBeforeLeave.current && !await canvasBeforeLeave.current()) return false
      setAppMode(mode)
      return true
    } catch (error) { notify(error?.message || '暂时无法切换工具，请重试', 'error'); return false }
    finally { modeSwitchPending.current = false }
  }
  // NODE-ECHO-20261115: canvas task number → that tool's task center; TaskGallery opens the pending task.
  const changeAppModeRef = useRef(changeAppMode)
  changeAppModeRef.current = changeAppMode
  useEffect(() => {
    const open = event => {
      const type = event.detail?.type
      if (type === 'tasks' || type === 'all') {
        event.preventDefault()
        setGlobalTaskCenterType('all')
        changeAppModeRef.current('tasks')
        return
      }
      if (type === 'layer') {
        event.preventDefault()
        setGlobalTaskCenterType('layer')
        changeAppModeRef.current('tasks')
        return
      }
      if (!TASK_CENTER_MODES.includes(type)) return
      event.preventDefault()
      setMobileToolTab('results')
      changeAppModeRef.current(type)
    }
    const locateCanvas = event => { if (!event.detail?.target?.workflowId) return; event.preventDefault(); changeAppModeRef.current('canvas') }
    const onRailState = event => { setCanvasRailPanel(event.detail?.panel || null) }
    const onOpenLayer = event => {
      event.preventDefault()
      Promise.resolve(changeAppModeRef.current('layer')).then(switched => {
        if (!switched) takePendingLayerSource()
      })
    }
    window.addEventListener(TASK_CENTER_EVENT, open)
    window.addEventListener(CANVAS_LOCATE_NODE_EVENT, locateCanvas)
    window.addEventListener(CANVAS_RAIL_STATE_EVENT, onRailState)
    window.addEventListener(LAYER_OPEN_SOURCE_EVENT, onOpenLayer)
    return () => {
      window.removeEventListener(TASK_CENTER_EVENT, open)
      window.removeEventListener(CANVAS_LOCATE_NODE_EVENT, locateCanvas)
      window.removeEventListener(CANVAS_RAIL_STATE_EVENT, onRailState)
      window.removeEventListener(LAYER_OPEN_SOURCE_EVENT, onOpenLayer)
    }
  }, [])
  useEffect(() => {
    if (appMode === 'canvas') setShowPromptCollection(false)
  }, [appMode])
  // MOB-M1-SHELL-20261203: shell bookkeeping (last creation type, layer back target, desktop fallback).
  const previousModeRef = useRef(appMode)
  useEffect(() => {
    if (isCreationMode(appMode)) setLastCreationMode(appMode)
    if (appMode === 'layer' && previousModeRef.current !== 'layer') layerReturnModeRef.current = previousModeRef.current || 'me'
    previousModeRef.current = appMode
  }, [appMode])
  // 「素材」/「我的」 pages only exist in the phone/tablet shell; the desktop shell falls back to the canvas.
  useEffect(() => {
    if (isDesktop && isShellOnlyMode(appMode)) setAppMode('canvas')
  }, [isDesktop, appMode, setAppMode])
  useEffect(() => {
    if (!shellRailExpandable) setShellRailExpanded(false)
  }, [shellRailExpandable])
  async function selectShellTab(tab) {
    const mode = modeForShellTab(tab, lastCreationMode)
    if (mode !== appMode && isStandaloneToolMode(mode)) setMobileToolTab('create')
    await changeAppMode(mode)
  }
  async function changeCreationType(mode) {
    if (mode === appMode) return
    setMobileToolTab('create')
    await changeAppMode(mode)
  }


  const [videoFastAvailable, setVideoFastAvailable] = useState(false)
  const [videoProviders, setVideoProviders] = useState({ ark: { available: true }, cupsy: { available: false, source_ready: false } })

  // 视频生成表单。沿用旧 workspace key，在加载后收敛为单一表单。
  const [videoTabs, setVideoTabs, videoWorkspace] = useWorkspaceState('vid_tabs', [makeVideoTab(1)], VIDEO_WORKSPACE_OPTIONS)
  const [activeVideoTabId, setActiveVideoTabId] = useWorkspaceState('vid_activeTab', 1)

  const activeTab = videoTabs.find(t => t.id === activeVideoTabId) || videoTabs[0] || makeVideoTab(1)

  const updateTab = useCallback((id, updates) => {
    setVideoTabs(prev => prev.map(t => {
      if (t.id !== id) return t
      const resolvedUpdates = typeof updates === 'function' ? updates(t) : updates
      return { ...t, ...resolvedUpdates }
    }))
  }, [setVideoTabs])

  const [storedAudioForm, setStoredAudioForm] = useWorkspaceState('audio_form', DEFAULT_AUDIO_FORM)
  const audioForm = { ...DEFAULT_AUDIO_FORM, ...(storedAudioForm || {}) }
  const updateAudioForm = useCallback((updates) => {
    setStoredAudioForm(previous => {
      const current = { ...DEFAULT_AUDIO_FORM, ...(previous || {}) }
      const resolved = typeof updates === 'function' ? updates(current) : updates
      return { ...current, ...resolved }
    })
  }, [setStoredAudioForm])
  const [audioProvider, setAudioProvider] = useState({ available: false, sourceReady: false })
  const [audioUploading, setAudioUploading] = useState(false)

  const videoSelectionState = resolveToolProvider(toolCapabilities, 'video', {
    selection: activeTab.providerSelection,
    legacyProvider: activeTab.providerSelection ? null : activeTab.provider,
    ready: capabilitiesReady,
  })
  const activeVideoOption = videoSelectionState.option
  const activeVideoProvider = activeVideoOption?.provider || activeTab.providerSelection?.provider || (activeTab.provider === 'cupsy' ? 'cupsy' : 'ark')
  const activeVideoFastAvailable = activeVideoOption
    ? isVideoFastAvailable(activeVideoOption, toolRawProviders.video, toolRawProviders.saved?.profiles)
    : videoFastAvailable
  const audioSelectionState = resolveToolProvider(toolCapabilities, 'audio', {
    selection: audioForm.providerSelection,
    ready: capabilitiesReady,
  })
  const activeAudioOption = audioSelectionState.option
  const rawAudioModels = activeAudioOption?.models?.length
    ? activeAudioOption.models
    : CUPSY_AUDIO_MODELS.map(id => ({ id, name: audioModelLabel(id) }))
  const audioModelOptions = rawAudioModels.map(item => (
    typeof item === 'string'
      ? { id: item, name: audioModelLabel(item) }
      : { id: item.id, name: item.name || audioModelLabel(item.id) }
  ))
  const selectedAudioModel = effectiveAudioModel(audioForm.model, activeAudioOption)
  const audioCaps = audioCapabilities(selectedAudioModel)
  const isSeedAudio15 = selectedAudioModel === SEED_AUDIO_15
  const normalizedAudioRefMode = audioForm.referenceMode === 'video' ? 'audio' : audioForm.referenceMode
  const audioReferencesList = Array.isArray(audioForm.references) ? audioForm.references : []
  const audioImageRefs = audioReferencesList.filter(item => item.kind === 'image')
  const audioVideoRefs = audioReferencesList.filter(item => item.kind === 'video')
  const audioTrackRefs = audioReferencesList.filter(item => item.kind === 'audio')
  const audioVideoTimed = useReferenceVideoDurations(appMode === 'audio' ? audioVideoRefs.filter(item => item.url && !item.uploading) : [])
  const audioSpeakerBlocked = normalizedAudioRefMode === 'image'
  const audioValidationIssue = canvasAudioIssue(
    {
      model: selectedAudioModel,
      speaker: audioSpeakerBlocked ? '' : audioForm.speaker,
      output_format: audioForm.outputFormat,
      sample_rate: Number(audioForm.sampleRate),
      enable_subtitle: Boolean(audioForm.enableSubtitle),
      subtitle_format: audioForm.subtitleFormat || 'srt',
    },
    { image: audioImageRefs.length, video: audioVideoRefs.length, audio: audioTrackRefs.length },
    activeAudioOption,
  )
  const audioPromptTooLong = audioForm.prompt.length > audioCaps.maxPromptChars
  const audioParamError = audioValidationIssue || (audioPromptTooLong ? `音频提示词不能超过 ${audioCaps.maxPromptChars} 个字符` : '')
  const effectiveVideoModel = activeVideoProvider === 'cupsy'
    ? cupsyVideoModel(activeTab.model, activeVideoOption?.model)
    : activeVideoProvider === 'kling' ? KLING_45
    : activeTab.model === SEEDANCE_25 ? SEEDANCE_25 : SEEDANCE_20
  const isSeedance20 = effectiveVideoModel === SEEDANCE_20
  const isSeedance26 = effectiveVideoModel === SEEDANCE_26
  const isKling = isKlingModel(effectiveVideoModel)
  const videoCapabilities = getVideoCapabilities(effectiveVideoModel, activeVideoProvider)
  const videoAllowedFormats = videoCapabilities?.outputFormats || ['mp4']
  const videoResolutionChoices = videoResolutionOptions(videoCapabilities?.resolutions, isSeedance20 && activeTab.fast)
  const effectiveVideoResolution = videoResolutionChoices.includes(activeTab.resolution) ? activeTab.resolution : fallbackVideoResolution(effectiveVideoModel)
  const effectiveVideoOutputFormat = videoAllowedFormats.includes(activeTab.outputFormat) ? activeTab.outputFormat : 'mp4'
  const videoDurationOptions = videoDurations(effectiveVideoModel).filter(value=>value!==VIDEO_AUTO_DURATION)
  const hasReadyReferenceVideo = activeTab.refVideos.some(video => video.url && !video.uploading)
  const ratioState=videoRatio(effectiveVideoModel,activeTab.mode,Boolean(activeTab.firstFrame||activeTab.lastFrame),activeTab.ratio)
  const videoRatioLocked=ratioState.locked,effectiveVideoRatio=ratioState.value
  const effectiveVideoDuration = activeTab.duration
  const effectiveVideoTaskType = normalizeVideoTaskType(activeTab.omniReferenceTaskType)
  const videoGuardrail = videoAdaptiveRatioGuardrail({
    model: effectiveVideoModel,
    ratio: effectiveVideoRatio,
    duration: effectiveVideoDuration,
    videoMode: activeTab.mode,
    params: { omni_reference_task_type: activeVideoProvider === 'cupsy' ? effectiveVideoTaskType : 'auto' },
    referenceVideos: activeTab.refVideos.filter(video => video.url && !video.uploading),
    prompt: activeTab.prompt,
  })

  // Kling only takes a first and last frame; also covers a tab that lands on it as the default interface.
  useEffect(() => {
    if (isKling && activeTab.mode !== 'keyframe') updateTab(activeTab.id, { mode: 'keyframe' })
  }, [activeTab.id, activeTab.mode, isKling, updateTab])

  const handleVideoModelChange = useCallback((model) => {
    const nextModel = activeVideoProvider === 'kling' ? KLING_45 : activeVideoProvider === 'cupsy'
      ? (CUPSY_VIDEO_MODELS.includes(model) ? model : SEEDANCE_25)
      : model === SEEDANCE_25 ? SEEDANCE_25 : SEEDANCE_20
    updateTab(activeTab.id, tab => {
      const capabilities = getVideoCapabilities(nextModel, activeVideoProvider)
      const supportsAdaptiveFrames = CUPSY_VIDEO_MODELS.includes(nextModel)
      const duration = activeVideoProvider === 'cupsy'
        ? tab.duration === -1
          ? -1
          : Math.max(capabilities.minDuration, Math.min(capabilities.maxDuration, tab.duration))
        : supportsAdaptiveFrames ? -1
        : tab.duration !== -1 && tab.duration > capabilities.maxDuration
          ? capabilities.maxDuration
          : tab.duration
      const resolution = capabilities.resolutions.includes(tab.resolution) ? tab.resolution : '720p'
      const allowedFormats = capabilities.outputFormats || ['mp4']
      const ratio = supportsAdaptiveFrames
        && tab.mode === 'keyframe'
        && (tab.firstFrame || tab.lastFrame)
        ? 'adaptive'
        : tab.ratio
      return {
        model: nextModel,
        duration,
        resolution,
        ratio,
        fast: supportsAdaptiveFrames ? false : tab.fast,
        outputFormat: allowedFormats.includes(tab.outputFormat) ? tab.outputFormat : 'mp4',
      }
    })
  }, [activeTab.id, activeVideoProvider, updateTab])

  const handleVideoProviderChange = useCallback((optionId) => {
    const option = optionById(toolCapabilities, 'video', optionId)
    if (!option) return
    const provider = option.provider
    const selection = selectionFromOption(option)
    const nextFastAvailable = isVideoFastAvailable(option, toolRawProviders.video, toolRawProviders.saved?.profiles)
    updateTab(activeTab.id, tab => {
      const nextModel = provider === 'kling' ? KLING_45 : provider === 'cupsy'
        ? (option.model === SEEDANCE_26 ? SEEDANCE_26 : cupsyVideoModel(tab.model, option.model))
        : (tab.model === SEEDANCE_20 ? SEEDANCE_20 : SEEDANCE_25)
      const nextCaps = getVideoCapabilities(nextModel, provider)
      const nextResolution = nextCaps?.resolutions?.includes(tab.resolution) ? tab.resolution : fallbackVideoResolution(nextModel)
      const nextOutputFormat = (nextCaps?.outputFormats || ['mp4']).includes(tab.outputFormat) ? tab.outputFormat : 'mp4'
      const nextDuration = tab.duration === -1
        ? -1
        : nextCaps
          ? Math.max(nextCaps.minDuration, Math.min(nextCaps.maxDuration, tab.duration))
          : tab.duration
      if (provider === 'cupsy') {
        return {
          provider: 'cupsy',
          providerSelection: selection,
          model: nextModel,
          duration: nextDuration,
          resolution: nextResolution,
          fast: false,
          outputFormat: nextOutputFormat,
          returnLastFrame: false,
          omniReferenceTaskType: normalizeVideoTaskType(tab.omniReferenceTaskType),
        }
      }
      if (provider === 'kling') {
        return {
          provider,
          providerSelection: selection,
          model: nextModel,
          mode: 'keyframe',
          duration: nextDuration,
          resolution: nextResolution,
          outputFormat: nextOutputFormat,
          fast: false,
          returnLastFrame: false,
        }
      }
      return {
        provider: 'ark',
        providerSelection: selection,
        model: nextModel,
        duration: nextDuration,
        resolution: nextResolution,
        outputFormat: nextOutputFormat,
        ...(nextFastAvailable ? {} : { fast: false }),
      }
    })
  }, [activeTab.id, toolCapabilities, toolRawProviders.saved, toolRawProviders.video, updateTab])

  const handleAudioProviderChange = useCallback((optionId) => {
    const option = optionById(toolCapabilities, 'audio', optionId)
    if (!option) return
    updateAudioForm({ providerSelection: selectionFromOption(option) })
  }, [toolCapabilities, updateAudioForm])

  const handleAudioModelChange = useCallback((nextModel) => {
    const nextCaps = audioCapabilities(nextModel)
    const nextFormat = nextCaps.formats.includes(audioForm.outputFormat)
      ? audioForm.outputFormat
      : nextCaps.defaultFormat
    const switchedFormat = nextFormat !== audioForm.outputFormat
    const lockedSampleRate = Boolean(
      nextFormat === 'ogg_opus' && nextCaps.oggOpusSampleRate && Number(audioForm.sampleRate) !== nextCaps.oggOpusSampleRate,
    )
    const nextSampleRate = lockedSampleRate ? nextCaps.oggOpusSampleRate : Number(audioForm.sampleRate)
    const hasVideoConflict = audioVideoRefs.length > nextCaps.maxVideoReferences
    const hasAudioLimitConflict = audioTrackRefs.length + (audioSpeakerBlocked ? 0 : (audioForm.speaker ? 1 : 0)) > nextCaps.maxAudioReferences

    updateAudioForm({
      model: nextModel,
      outputFormat: nextFormat,
      sampleRate: nextSampleRate,
    })

    if (hasVideoConflict) {
      const prefix = switchedFormat ? `${nextCaps.label} 不支持 ${String(audioForm.outputFormat || '').toUpperCase()}，已自动切换为 ${nextFormat.toUpperCase()}；` : ''
      notify(`${prefix}${nextCaps.label} 不支持视频参考，请移除视频参考或切回 Seed Audio 1.5`, 'error')
    } else if (hasAudioLimitConflict) {
      const prefix = switchedFormat ? `${nextCaps.label} 不支持 ${String(audioForm.outputFormat || '').toUpperCase()}，已自动切换为 ${nextFormat.toUpperCase()}；` : ''
      notify(`${prefix}${nextCaps.label} 最多支持 ${nextCaps.maxAudioReferences} 个音频或声线参考，请先减少参考音频`, 'error')
    } else if (switchedFormat) {
      notify(`${nextCaps.label} 不支持 ${String(audioForm.outputFormat || '').toUpperCase()}，已自动切换为 ${nextFormat.toUpperCase()}`, 'info')
    } else if (lockedSampleRate) {
      notify('Seed Audio 1.5 的 OGG Opus 固定使用 48 kHz', 'info')
    }
  }, [audioForm.outputFormat, audioForm.sampleRate, audioForm.speaker, audioSpeakerBlocked, audioTrackRefs.length, audioVideoRefs.length, notify, updateAudioForm])

  const handleAudioOutputFormatChange = useCallback((nextFormat) => {
    const shouldLockRate = selectedAudioModel === SEED_AUDIO_15 && nextFormat === 'ogg_opus'
    updateAudioForm({
      outputFormat: nextFormat,
      ...(shouldLockRate ? { sampleRate: 48000 } : {}),
    })
    if (shouldLockRate) {
      notify('Seed Audio 1.5 的 OGG Opus 固定使用 48 kHz', 'info')
    }
  }, [notify, selectedAudioModel, updateAudioForm])

  const handleAudioSpeakerChange = useCallback((speaker) => {
    const maxAudioLimit = Math.max(0, audioCaps.maxAudioReferences - (speaker ? 1 : 0))
    updateAudioForm(form => {
      const currentRefs = Array.isArray(form.references) ? form.references : []
      let keptAudios = 0
      const nextRefs = currentRefs.filter(item => {
        if (item.kind !== 'audio') return true
        if (keptAudios < maxAudioLimit) {
          keptAudios += 1
          return true
        }
        return false
      })
      return {
        speaker,
        ...(speaker && form.referenceMode === 'none' ? { referenceMode: 'audio' } : {}),
        references: nextRefs,
      }
    })
  }, [audioCaps.maxAudioReferences, updateAudioForm])

  const moveVideoReference = useCallback((tabId, field, fromIndex, toIndex) => {
    setVideoTabs(prev => prev.map(tab => tab.id === tabId ? {
      ...tab,
      [field]: moveArrayItem(tab[field], fromIndex, toIndex),
    } : tab))
  }, [setVideoTabs])

  libraryContext.current={mode:appMode,imageId:activeImgTab.id,videoId:activeTab.id}
  function openToolLibrary(){libraryOwner.current={...libraryContext.current};setShowCupsyAssets(true)}
  function normalizeVideoRole(role){
    if(role==='first_frame'||role==='firstFrame')return 'first_frame'
    if(role==='last_frame'||role==='lastFrame')return 'last_frame'
    if(role==='reference'||role==='ref')return 'reference'
    return null
  }
  const videoModeForRole=role=>isKling||role==='first_frame'||role==='last_frame'?'keyframe':role==='reference'?'reference':activeTab.mode
  // targetMode lets the task/library/result pages check a result against another creation page's limits before switching to it.
  // videoRole ('first_frame' | 'firstFrame' | 'last_frame' | 'lastFrame' | 'reference' | 'ref') allows cross-type reference handoffs.
  function validateLibraryReferences(items,targetMode=appMode,rawVideoRole=null){
    const videoRole=normalizeVideoRole(rawVideoRole)
    const counts=Object.fromEntries(['image','video','audio'].map(kind=>[kind,items.filter(item=>item.asset.kind===kind).length]))
    if(targetMode==='image')return counts.video||counts.audio?'图片生成只支持图片参考':counts.image+(activeImgTab.uploadedImages?.length||0)>(isSeedream?10:14)?'参考图片数量超过当前模型上限':null
    if (targetMode === 'audio') {
      if (counts.video && !isSeedAudio15) return 'Seed Audio 1.0 不支持视频参考，请切换为 Seed Audio 1.5'
      if (counts.image && (counts.audio || counts.video)) return '图片参考不能与音频或视频参考混用'
      const currentMode = normalizedAudioRefMode
      if (counts.image) {
        if ((currentMode !== 'none' && currentMode !== 'image') || audioTrackRefs.length > 0 || audioVideoRefs.length > 0) {
          return '图片参考不能与音视频参考混用，请先清空已有参考'
        }
        return counts.image + audioImageRefs.length > audioCaps.maxImageReferences ? '图片参考最多 1 张' : null
      }
      if (currentMode === 'image' || audioImageRefs.length > 0) {
        return '请先清空图片参考后再添加音频或视频参考'
      }
      if (counts.video + audioVideoRefs.length > audioCaps.maxVideoReferences) {
        return '最多只能添加 1 条视频参考'
      }
      const maxAudios = Math.max(0, audioCaps.maxAudioReferences - (audioForm.speaker ? 1 : 0))
      if (counts.audio + audioTrackRefs.length > maxAudios) {
        return `参考音频数量超过当前模型上限（最多 ${audioCaps.maxAudioReferences} 个音频或声线）`
      }
      return null
    }
    const effectiveVideoMode = videoModeForRole(videoRole)
    if(effectiveVideoMode==='keyframe')return counts.video||counts.audio?'首尾帧仅支持图片':counts.image+Number(!!activeTab.firstFrame)+Number(!!activeTab.lastFrame)>2?'首尾帧最多两张图片，请先移除已有参考':null
    const caps=getVideoCapabilities(effectiveVideoModel,activeVideoProvider);if(!caps)return '当前模型能力未知，请先选择视频模型';return counts.image+activeTab.refImages.length>caps.maxRefImages||counts.video+activeTab.refVideos.length>caps.maxRefVideos||counts.audio+activeTab.refAudios.length>caps.maxRefAudios?'参考数量超过当前模型上限':null
  }
  function normalizeReferencePayload(ref){
    if(!ref)return null
    const asset=ref.asset||ref
    const url=ref.url||asset.url||''
    if(!url)return null
    const kind=ref.kind||asset.kind||''
    const mediaId=ref.mediaId||ref.media_id||asset.media_id||asset.id||undefined
    const name=ref.name||asset.name||''
    return {...ref,url,kind,mediaId,name}
  }
  function streamResultLibraryItem(ref,kind){
    return {media_id:ref.mediaId||undefined,asset:{id:ref.mediaId||undefined,kind,url:ref.url,name:ref.name||`task-${ref.taskId||''}-${(ref.outputIndex??0)+1}`,mime_type:`${kind}/*`}}
  }
  const pendingResultReferenceRef=useRef(null)
  function useStreamResultAsReference(rawRef){
    const ref=normalizeReferencePayload(rawRef)
    if(!ref?.url)return false
    const kind=ref.kind||(isCreationMode(appMode)?appMode:'image')
    const destMode=isCreationMode(ref.targetMode)?ref.targetMode:(isCreationMode(appMode)?appMode:(isCreationMode(kind)?kind:'image'))
    const videoRole=normalizeVideoRole(ref.videoRole)
    const item=streamResultLibraryItem(ref,kind)
    const issue=validateLibraryReferences([item],destMode,videoRole)
    if(issue){notify(issue,'error');return false}
    if(destMode!==appMode){
      pendingResultReferenceRef.current={...ref,kind,targetMode:destMode,videoRole}
      changeAppMode(destMode)
      return true
    }
    libraryOwner.current={...libraryContext.current}
    const resolvedSlot = (destMode === 'video' && videoRole === 'first_frame' && activeTab.firstFrame && !activeTab.lastFrame)
      ? 'last_frame'
      : videoRole
    const successText=resolvedSlot==='first_frame'?'已加入视频首帧':resolvedSlot==='last_frame'?'已加入视频尾帧':resolvedSlot==='reference'?'已加入视频参考':'已加入参考'
    useLocalLibraryItems([item],{videoRole}).then(()=>notify(successText,'success')).catch(error=>notify(error?.message||'加入参考失败','error'))
    return true
  }
  // MOB-M3-TABLET-20261203 + MOBILE-APP-V3: 「作为参考」 from task detail / library / cross-type result
  // switches to the target creation page (ref.targetMode || ref.kind) and appends to its reference strip.
  // Target page limits are checked first; an over-limit result only warns and stays put. Never triggers generation.
  function useTaskResultAsReference(rawRef){
    const ref=normalizeReferencePayload(rawRef)
    if(!ref?.url)return false
    const kind=ref.kind
    const destMode=isCreationMode(ref.targetMode)?ref.targetMode:kind
    if(!isCreationMode(destMode))return false
    const videoRole=normalizeVideoRole(ref.videoRole)
    const item=streamResultLibraryItem(ref,kind||destMode)
    const issue=validateLibraryReferences([item],destMode,videoRole)
    if(issue){notify(issue,'error');return false}
    const resolvedRef={...ref,kind:kind||destMode,targetMode:destMode,videoRole}
    pendingResultReferenceRef.current=resolvedRef
    if(appMode===destMode){pendingResultReferenceRef.current=null;return useStreamResultAsReference(resolvedRef)}
    changeAppMode(destMode)
    return true
  }
  useEffect(()=>{
    const ref=pendingResultReferenceRef.current
    const targetMode=ref?.targetMode||ref?.kind
    if(!ref||appMode!==targetMode)return
    pendingResultReferenceRef.current=null
    useStreamResultAsReference(ref)
  },[appMode])
  function decomposeTaskResult(ref){
    const payload=ref?.url?buildLayerSourceRequest({id:ref.mediaId||'',url:String(ref.url).split('?',1)[0],name:ref.name}):null
    if(!payload){notify('这张结果暂时无法载入图层工作台','error');return}
    requestLayerSource(payload)
  }
  async function useLocalLibraryItems(items,options=null){
    const videoRole=normalizeVideoRole(options?.videoRole)
    const owner=libraryOwner.current,issue=validateLibraryReferences(items,owner?.mode||appMode,videoRole);if(issue)throw new Error(issue)
    if(!owner||Object.keys(owner).some(key=>owner[key]!==libraryContext.current[key]))throw new Error('原工具或表单已切换，请重新选择素材')
    const fetchAsFile=async item=>{const response=await fetch(item.asset.url);if(!response.ok)throw new Error('素材读取失败，请重新选择');return new File([await response.blob()],item.asset.name,{type:item.asset.mime_type||`${item.asset.kind}/*`})}
    if(owner.mode==='image'){
      const direct=items.map(item=>libraryItemToImageReference(item))
      const additions=direct.every(Boolean)
        ? direct
        : await Promise.all(items.map(async(item,index)=>{
            if(direct[index])return direct[index]
            const file=await fetchAsFile(item)
            return {uid:`library-${Date.now()}-${Math.random()}`,file,preview:createReferencePreview(file),name:file.name,hasAlpha:null}
          }))
      if(Object.keys(owner).some(key=>owner[key]!==libraryContext.current[key]))throw new Error('原工具或表单已切换，请重新选择素材')
      updateImgTab(owner.imageId,tab=>({uploadedImages:[...(tab.uploadedImages||[]),...additions]}))
      setShowCupsyAssets(false)
      return
    }
    if (owner.mode === 'audio') {
      const direct = items.map(item => libraryItemToAudioToolReference(item))
      if (direct.length && direct.every(Boolean)) {
        const nextMode = direct.some(entry => entry.kind === 'image') ? 'image' : 'audio'
        updateAudioForm(form => ({
          referenceMode: nextMode,
          ...(nextMode === 'image' ? { speaker: '' } : {}),
          references: [...(form.references || []), ...direct],
        }))
        setShowCupsyAssets(false)
        return
      }
      const files = await Promise.all(items.map(fetchAsFile))
      if (Object.keys(owner).some(key => owner[key] !== libraryContext.current[key])) throw new Error('原工具或表单已切换，请重新选择素材')
      if (!await addAudioReferences(files)) throw new Error('参考素材上传失败，选择已保留，请重试')
      setShowCupsyAssets(false)
      return
    }
    const effectiveVideoMode=videoModeForRole(videoRole)
    if(effectiveVideoMode==='keyframe'){
      const direct=items.map(item=>libraryItemToVideoImageReference(item))
      if(direct.every(Boolean)){
        setVideoTabs(previous=>previous.map(tab=>{
          if(tab.id!==owner.videoId)return tab
          const available=[...direct]
          const firstFrame=videoRole==='last_frame'?(tab.firstFrame||null):(tab.firstFrame||available.shift()||null)
          const lastFrame=videoRole==='last_frame'?(tab.lastFrame||available.shift()||null):(tab.lastFrame||available.shift()||null)
          const resolvedFirst=firstFrame||available.shift()||null
          if(resolvedFirst===tab.firstFrame&&lastFrame===tab.lastFrame&&tab.mode==='keyframe')return tab
          return {...tab,mode:'keyframe',firstFrame:resolvedFirst,lastFrame,...(CUPSY_VIDEO_MODELS.includes(tab.model)?{ratio:'adaptive'}:{})}
        }))
        setShowCupsyAssets(false)
        return
      }
      const files=await Promise.all(items.map(fetchAsFile))
      if(Object.keys(owner).some(key=>owner[key]!==libraryContext.current[key]))throw new Error('原工具或表单已切换，请重新选择素材')
      if(activeTab.mode!=='keyframe')updateTab(owner.videoId,{mode:'keyframe'})
      addPastedKeyframes(owner.videoId,files)
      setShowCupsyAssets(false)
      return
    }
    const directMapped=items.map(item=>{
      if(item.asset?.kind==='image')return {kind:'image',ref:libraryItemToVideoImageReference(item)}
      if(item.asset?.kind==='video')return {kind:'video',ref:libraryItemToVideoReference(item)}
      if(item.asset?.kind==='audio')return {kind:'audio',ref:libraryItemToVideoAudioReference(item)}
      return {kind:item.asset?.kind,ref:null}
    })
    if(directMapped.every(entry=>entry.ref)){
      const directImages=directMapped.filter(e=>e.kind==='image').map(e=>e.ref)
      const directVideos=directMapped.filter(e=>e.kind==='video').map(e=>e.ref)
      const directAudios=directMapped.filter(e=>e.kind==='audio').map(e=>e.ref)
      setVideoTabs(previous=>previous.map(tab=>{
        if(tab.id!==owner.videoId)return tab
        const caps=getVideoCapabilities(tab.model)||VIDEO_MODEL_CAPABILITIES[SEEDANCE_20]
        const nextImages=directImages.length?[...tab.refImages,...directImages.slice(0,Math.max(0,caps.maxRefImages-tab.refImages.length))]:tab.refImages
        const nextVideos=directVideos.length?[...tab.refVideos,...directVideos.slice(0,Math.max(0,caps.maxRefVideos-tab.refVideos.length))]:tab.refVideos
        const nextAudios=directAudios.length?[...tab.refAudios,...directAudios.slice(0,Math.max(0,caps.maxRefAudios-tab.refAudios.length))]:tab.refAudios
        return {...tab,mode:'reference',refImages:nextImages,refVideos:nextVideos,refAudios:nextAudios}
      }))
      setShowCupsyAssets(false)
      return
    }
    const files=await Promise.all(items.map(fetchAsFile))
    if(Object.keys(owner).some(key=>owner[key]!==libraryContext.current[key]))throw new Error('原工具或表单已切换，请重新选择素材')
    if(activeTab.mode!=='reference')updateTab(owner.videoId,{mode:'reference'})
    const images=files.filter(isImageFile),videos=files.filter(isVideoFile),audios=files.filter(isAudioFile);if(images.length)addVideoReferenceImages(owner.videoId,images);if(videos.length)addVideoReferenceVideos(owner.videoId,videos);if(audios.length)addVideoReferenceAudios(owner.videoId,audios)
    setShowCupsyAssets(false)
  }

  const useCupsyAsset = useCallback((asset, role) => {
    if (appMode === 'audio') {
      const allowedKinds = isSeedAudio15 ? ['audio', 'video', 'image'] : ['audio', 'image']
      if (!allowedKinds.includes(asset.kind)) {
        notify(asset.kind === 'video'
          ? 'Seed Audio 1.0 不支持视频参考，请先切换为 Seed Audio 1.5'
          : '音频生成仅支持音频或图片参考', 'error')
        return
      }
      const nextMode = asset.kind === 'image' ? 'image' : 'audio'
      if (normalizedAudioRefMode !== 'none' && normalizedAudioRefMode !== nextMode) {
        notify('图片参考与音视频参考不能混用', 'error')
        return
      }
      if (audioReferencesList.some(item => item.cupsyAssetId === asset.id)) return
      if (asset.kind === 'image') {
        if (audioImageRefs.length >= audioCaps.maxImageReferences) {
          notify('图片参考只能添加 1 张', 'error')
          return
        }
      } else if (asset.kind === 'video') {
        if (audioVideoRefs.length >= audioCaps.maxVideoReferences) {
          notify('最多只能添加 1 条视频参考', 'error')
          return
        }
      } else {
        const limit = Math.max(0, audioCaps.maxAudioReferences - (audioForm.speaker ? 1 : 0))
        if (audioTrackRefs.length >= limit) {
          notify(`最多使用 ${audioCaps.maxAudioReferences} 个音频或声线参考`, 'error')
          return
        }
      }
      updateAudioForm(form => ({
        referenceMode: nextMode,
        ...(nextMode === 'image' ? { speaker: '' } : {}),
        references: [...(form.references || []), {
          cupsyAssetId: asset.id,
          kind: asset.kind,
          name: asset.name || `Asset ${asset.id}`,
          preview: asset.content_url,
          thumbnail: asset.thumbnail_url || null,
          status: asset.status,
        }],
      }))
      notify('素材已引用')
      return
    }
    const common = {
      cupsyAssetId: asset.id,
      name: asset.name || `Asset ${asset.id}`,
      preview: asset.content_url,
    }
    updateTab(activeTab.id, tab => {
      if (role === 'first_frame') return { firstFrame: { ...common, file: null } }
      if (role === 'last_frame') return { lastFrame: { ...common, file: null } }
      if (role === 'reference_image') {
        if (tab.refImages.some(item => item.cupsyAssetId === asset.id)) return {}
        return { refImages: [...tab.refImages, { ...common, file: null }] }
      }
      if (role === 'reference_video') {
        if (tab.refVideos.some(item => item.cupsyAssetId === asset.id)) return {}
        return { refVideos: [...tab.refVideos, { ...common, uid: `cupsy-${asset.id}`, url: asset.content_url, uploading: false }] }
      }
      if (role === 'reference_audio') {
        if (tab.refAudios.some(item => item.cupsyAssetId === asset.id)) return {}
        return { refAudios: [...tab.refAudios, { ...common, file: null }] }
      }
      return {}
    })
    notify('素材已引用')
  }, [activeTab.id, appMode, audioCaps.maxAudioReferences, audioCaps.maxImageReferences, audioCaps.maxVideoReferences, audioForm.speaker, audioImageRefs.length, audioReferencesList, audioTrackRefs.length, audioVideoRefs.length, isSeedAudio15, normalizedAudioRefMode, notify, updateAudioForm, updateTab])

  async function useRemoteLibraryItems(items){
    const owner=libraryOwner.current,issue=validateLibraryReferences(items)
    if(issue)throw new Error(issue)
    if(!owner||Object.keys(owner).some(key=>owner[key]!==libraryContext.current[key]))throw new Error('原工具或表单已切换，请重新选择素材')
    const roles=activeTab.firstFrame?['last_frame']:['first_frame','last_frame']
    for(const [index,item] of items.entries())useCupsyAsset(item.remote,appMode==='video'&&activeTab.mode==='keyframe'?roles[index]:`reference_${item.asset.kind}`)
    setShowCupsyAssets(false)
  }

  const setVideoKeyframeFile = useCallback((tabId, field, files) => {
    const file = Array.from(files || []).find(isImageFile)
    if (!file) {
      notify('关键帧仅支持图片文件', 'error')
      return
    }
    readFileDataUrl(file).then(preview => {
      setVideoTabs(previous => previous.map(tab => tab.id === tabId ? {
        ...tab,
        [field]: { file, preview, name: file.name },
        ...(CUPSY_VIDEO_MODELS.includes(tab.model) ? { ratio: 'adaptive' } : {}),
      } : tab))
    }).catch(() => notify('关键帧图片读取失败', 'error'))
  }, [notify, setVideoTabs])

  const addPastedKeyframes = useCallback((tabId, files) => {
    const accepted = Array.from(files || []).filter(isImageFile).slice(0, 2)
    if (!accepted.length) return
    Promise.all(accepted.map(async file => ({ file, name: file.name, preview: await readFileDataUrl(file) })))
      .then(items => {
        setVideoTabs(previous => previous.map(tab => {
          if (tab.id !== tabId) return tab
          const available = [...items]
          const firstFrame = tab.firstFrame || available.shift() || null
          const lastFrame = tab.lastFrame || available.shift() || null
          if (firstFrame === tab.firstFrame && lastFrame === tab.lastFrame) return tab
          return {
            ...tab,
            firstFrame,
            lastFrame,
            ...(CUPSY_VIDEO_MODELS.includes(tab.model) ? { ratio: 'adaptive' } : {}),
          }
        }))
      })
      .catch(() => notify('关键帧图片读取失败', 'error'))
  }, [notify, setVideoTabs])

  const addVideoReferenceImages = useCallback((tabId, files) => {
    const accepted = Array.from(files || []).filter(isImageFile)
    if (!accepted.length) {
      notify('此区域仅支持图片文件', 'error')
      return
    }
    Promise.all(accepted.map(async file => ({ file, name: file.name, preview: await readFileDataUrl(file) })))
      .then(items => {
        setVideoTabs(previous => previous.map(tab => {
          if (tab.id !== tabId) return tab
          const caps = getVideoCapabilities(tab.model) || VIDEO_MODEL_CAPABILITIES[SEEDANCE_20]
          const remaining = caps.maxRefImages - tab.refImages.length
          if (remaining <= 0) return tab
          return { ...tab, refImages: [...tab.refImages, ...items.slice(0, remaining)] }
        }))
      })
      .catch(() => notify('参考图片读取失败', 'error'))
  }, [notify, setVideoTabs])

  const updateReferenceVideo = useCallback((tabId, uid, updates) => {
    setVideoTabs(previous => previous.map(tab => tab.id === tabId ? {
      ...tab,
      refVideos: tab.refVideos.map(video => video.uid === uid ? { ...video, ...updates } : video),
    } : tab))
  }, [setVideoTabs])

  const uploadReferenceVideo = useCallback((tabId, uid, file) => {
    const video = document.createElement('video')
    const objectUrl = URL.createObjectURL(file)
    const releasePreview = () => URL.revokeObjectURL(objectUrl)
    video.preload = 'metadata'
    video.muted = true
    video.src = objectUrl
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? Math.round(video.duration * 100) / 100 : null
      updateReferenceVideo(tabId, uid, { duration })
      video.currentTime = Math.min(0.1, Math.max(0, (duration || 0) / 2))
    }
    video.onseeked = () => {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext('2d')?.drawImage(video, 0, 0)
      updateReferenceVideo(tabId, uid, { thumbnail: canvas.toDataURL('image/jpeg', 0.6) })
      releasePreview()
    }
    video.onerror = releasePreview

    const body = new FormData()
    body.append('file', file)
    axios.post('/api/upload_video', body, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: event => {
        const progress = event.total ? Math.round((event.loaded / event.total) * 100) : 0
        updateReferenceVideo(tabId, uid, { progress })
      },
    }).then(response => {
      if (!response.data.success) throw new Error(response.data.error || '上传失败')
      updateReferenceVideo(tabId, uid, {
        url: response.data.url,
        filepath: response.data.filepath,
        progress: 100,
        uploading: false,
      })
    }).catch(error => {
      setVideoTabs(previous => previous.map(tab => tab.id === tabId ? {
        ...tab,
        refVideos: tab.refVideos.filter(videoItem => videoItem.uid !== uid),
      } : tab))
      notify(error.response?.data?.error || error.message || '参考视频上传失败', 'error')
    })
  }, [notify, setVideoTabs, updateReferenceVideo])

  const addVideoReferenceVideos = useCallback((tabId, files) => {
    const accepted = Array.from(files || []).filter(isVideoFile)
    if (!accepted.length) {
      notify('此区域仅支持 MP4 或 MOV 视频', 'error')
      return
    }
    const tab = videoTabs.find(item => item.id === tabId)
    if (!tab) return
    const caps = getVideoCapabilities(tab.model) || VIDEO_MODEL_CAPABILITIES[SEEDANCE_20]
    const remaining = caps.maxRefVideos - tab.refVideos.length
    const selected = accepted.slice(0, Math.max(0, remaining))
    if (!selected.length) return
    const batchId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const items = selected.map((file, index) => ({
      uid: `${batchId}_${index}`,
      name: file.name,
      url: null,
      thumbnail: null,
      progress: 0,
      uploading: true,
    }))
    setVideoTabs(previous => previous.map(item => item.id === tabId ? {
      ...item,
      refVideos: [...item.refVideos, ...items],
    } : item))
    selected.forEach((file, index) => uploadReferenceVideo(tabId, items[index].uid, file))
  }, [notify, setVideoTabs, uploadReferenceVideo, videoTabs])

  const addVideoReferenceAudios = useCallback((tabId, files) => {
    const accepted = Array.from(files || []).filter(isAudioFile)
    if (!accepted.length) {
      notify('此区域仅支持 WAV 或 MP3 音频', 'error')
      return
    }
    setVideoTabs(previous => previous.map(tab => {
      if (tab.id !== tabId) return tab
      const caps = getVideoCapabilities(tab.model) || VIDEO_MODEL_CAPABILITIES[SEEDANCE_20]
      const remaining = caps.maxRefAudios - tab.refAudios.length
      if (remaining <= 0) return tab
      return {
        ...tab,
        refAudios: [
          ...tab.refAudios,
          ...accepted.slice(0, remaining).map(file => ({ file, name: file.name })),
        ],
      }
    }))
  }, [notify, setVideoTabs])

  const addAudioReferences = useCallback(async (files, preferredKind = null) => {
    const selected = Array.from(files || [])
    const imageFiles = preferredKind === 'video' ? [] : selected.filter(isImageFile)
    const videoFiles = preferredKind === 'image' ? [] : selected.filter(isVideoFile)
    const audioFiles = preferredKind === 'video' || preferredKind === 'image' ? [] : selected.filter(isAudioFile)
    if (preferredKind === 'video' && !videoFiles.length) {
      notify('视频对轨仅支持 MP4 或 MOV 格式', 'error')
      return false
    }
    if (!imageFiles.length && !audioFiles.length && !videoFiles.length) {
      notify(isSeedAudio15 ? '仅支持图片、WAV/MP3 音频或 MP4/MOV 视频参考素材' : '仅支持图片、WAV 或 MP3 参考素材', 'error')
      return false
    }
    if (videoFiles.length && !isSeedAudio15) {
      notify('Seed Audio 1.0 不支持视频参考，请先切换为 Seed Audio 1.5', 'error')
      return false
    }
    if (imageFiles.length && (audioFiles.length || videoFiles.length)) {
      notify('图片参考不能与音频或视频参考同时使用', 'error')
      return false
    }
    const targetMode = imageFiles.length ? 'image' : 'audio'
    if (normalizedAudioRefMode !== 'none' && normalizedAudioRefMode !== targetMode) {
      notify('请先清空另一种参考素材', 'error')
      return false
    }
    const uploadQueue = []
    if (targetMode === 'image') {
      const remainingImages = Math.max(0, audioCaps.maxImageReferences - audioImageRefs.length)
      if (remainingImages <= 0) {
        notify('图片参考只能添加 1 张', 'error')
        return false
      }
      imageFiles.slice(0, remainingImages).forEach(file => uploadQueue.push({ file, kind: 'image' }))
    } else {
      const maxAudios = Math.max(0, audioCaps.maxAudioReferences - (audioForm.speaker ? 1 : 0))
      const remainingAudios = Math.max(0, maxAudios - audioTrackRefs.length)
      const remainingVideos = Math.max(0, audioCaps.maxVideoReferences - audioVideoRefs.length)
      if (audioFiles.length && !videoFiles.length && remainingAudios <= 0) {
        notify(`最多使用 ${audioCaps.maxAudioReferences} 个音频或声线参考`, 'error')
        return false
      }
      if (videoFiles.length && !audioFiles.length && remainingVideos <= 0) {
        notify('最多只能添加 1 条视频参考', 'error')
        return false
      }
      audioFiles.slice(0, remainingAudios).forEach(file => uploadQueue.push({ file, kind: 'audio' }))
      videoFiles.slice(0, remainingVideos).forEach(file => uploadQueue.push({ file, kind: 'video' }))
      if (!uploadQueue.length) {
        notify('参考素材数量已达当前模型上限', 'error')
        return false
      }
    }
    setAudioUploading(true)
    try {
      const uploaded = []
      for (const { file, kind } of uploadQueue) {
        const body = new FormData()
        body.append('file', file)
        body.append('kind', kind)
        if (activeAudioOption?.profile_id) body.append('profile_id', activeAudioOption.profile_id)
        const response = await axios.post('/api/cupsy/assets', body, { timeout: 300000 })
        const asset = response.data.asset
        uploaded.push({
          cupsyAssetId: asset.id,
          kind,
          name: asset.name || file.name,
          preview: asset.content_url,
          thumbnail: asset.thumbnail_url || null,
          status: asset.status,
        })
      }
      updateAudioForm(form => ({
        referenceMode: targetMode,
        ...(targetMode === 'image' ? { speaker: '' } : {}),
        references: [...(form.references || []), ...uploaded],
      }))
      notify(`${uploaded.length} 个参考素材已加入 Cupsy Assets`)
      return true
    } catch (error) {
      notify(error.response?.data?.error || '参考素材上传失败', 'error')
      return false
    } finally {
      setAudioUploading(false)
    }
  }, [activeAudioOption?.profile_id, audioCaps.maxAudioReferences, audioCaps.maxImageReferences, audioCaps.maxVideoReferences, audioForm.speaker, audioImageRefs.length, audioTrackRefs.length, audioVideoRefs.length, isSeedAudio15, normalizedAudioRefMode, notify, updateAudioForm])
  const [taskGalleryRevision, setTaskGalleryRevision] = useState(0)
  const [mobileActiveTaskCount, setMobileActiveTaskCount] = useState(0)

  useEffect(() => {
    if (!isShellLayout) {
      setMobileActiveTaskCount(0)
      return undefined
    }
    let alive = true
    let timer = null
    const pollActiveCount = async () => {
      try {
        const response = await axios.get('/api/tasks', { params: { active: true, limit: 1, offset: 0 } })
        if (!alive) return
        // The server owns the active scope, including pending cancellations.
        const count = Number(response.data?.total) || 0
        setMobileActiveTaskCount(count)
        scheduleNext(count > 0 ? 6000 : 30000)
      } catch {
        if (alive) scheduleNext(30000)
      }
    }
    const scheduleNext = delay => {
      window.clearTimeout(timer)
      if (!alive || document.hidden) return
      timer = window.setTimeout(pollActiveCount, delay)
    }
    const onVisibility = () => {
      if (!document.hidden && alive) pollActiveCount()
      else window.clearTimeout(timer)
    }
    pollActiveCount()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      alive = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [isShellLayout, taskGalleryRevision, appMode])

  useEffect(() => {
    if (!imgWorkspace.ready || imgTabs.length <= 1) return
    const selected = imgTabs.find(tab => Number(tab.id) === Number(activeImgTabId)) || imgTabs[0]
    setImgTabs([selected])
    setActiveImgTabId(selected.id)
  }, [activeImgTabId, imgTabs, imgWorkspace.ready, setActiveImgTabId, setImgTabs])

  useEffect(() => {
    if (!videoWorkspace.ready || videoTabs.length <= 1) return
    const selected = videoTabs.find(tab => Number(tab.id) === Number(activeVideoTabId)) || videoTabs[0]
    setVideoTabs([selected])
    setActiveVideoTabId(selected.id)
  }, [activeVideoTabId, setActiveVideoTabId, setVideoTabs, videoTabs, videoWorkspace.ready])

  const imageSelectionState = resolveToolProvider(toolCapabilities, 'image', {
    selection: activeImgTab.providerSelection,
    sessionProvider: apiProvider,
    ready: capabilitiesReady,
  })
  const activeImageOption = imageSelectionState.option
  const effectiveImageProvider = activeImageOption?.provider || activeImgTab.providerSelection?.provider || apiProvider || 'ark'
  const isArk = effectiveImageProvider === 'ark'
  const isCupsyImage = effectiveImageProvider === 'cupsy'
  const isSeedream = isArk || isCupsyImage
  const imageCapabilityModel = activeImageOption
    ? (activeImageOption.capability_model || activeImageOption.model)
    : (imageProviders[effectiveImageProvider]?.capability_model || imageProviders[effectiveImageProvider]?.model || '')
  const imageSpec = imageCapabilities(effectiveImageProvider, imageCapabilityModel)
  const aspectRatios = imageSpec.ratios, resolutions = imageSpec.resolutions
  const imageParams = imageTabParams(effectiveImageProvider, activeImgTab)
  const resolutionChoices = imageResolutionOptions(imageSpec, imageParams.ratio)
  const imageReferences = (activeImgTab.uploadedImages || []).map((image, index) => ({
    id: String(index), name: image.name || image.file?.name || `参考素材 ${index + 1}`,
    width: image.width, height: image.height, has_alpha: image.hasAlpha,
    size_bytes: image.file?.size || image.size || 0,
  }))
  const [imageSubmitError, setImageSubmitError] = useState('')
  const [imageAdvOpenSignal, setImageAdvOpenSignal] = useState(0)
  const imageHasSingleAlpha = effectiveImageProvider === 'ark' && imageReferences.length === 1 && imageReferences[0].has_alpha === true
  const prevSingleAlphaRef = useRef(imageHasSingleAlpha)
  useEffect(() => {
    if (imageHasSingleAlpha && !prevSingleAlphaRef.current) setImageAdvOpenSignal(n => n + 1)
    prevSingleAlphaRef.current = imageHasSingleAlpha
  }, [imageHasSingleAlpha])
  const imageActionAlertRef = useRef(null)
  const imageOutputSectionRef = useRef(null)
  const changeImageParams = patch => { setImageSubmitError(''); updateImgTab(activeImgTab.id, imageTabPatch(patch)) }
  const imageDimensions = useImageDimensionDraft(imageParams, changeImageParams, activeImgTab.id)
  const imageIssues = imageParameterIssues(effectiveImageProvider, imageParams, imageReferences, imageCapabilityModel)
  const imageSizeSummary = getImageSizeSummary(effectiveImageProvider, imageParams)
  const imageCostEstimate = estimateImageParamsCost({
    provider: activeImageOption,
    params: imageParams,
    references: imageReferences,
    issue: isSeedream ? imageDimensions.error : '',
  })
  const liveImageIssue = imageIssues[0] || (isSeedream && imageDimensions.error) || ''
  const imageActionError = (capabilitiesReady && imageSelectionState.unavailableReason) || liveImageIssue || imageSubmitError
  const scrollImageErrorIntoView = useCallback((includeInspector = false) => {
    const prefersReduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const behavior = prefersReduced ? 'auto' : 'smooth'
    imageActionAlertRef.current?.scrollIntoView?.({ behavior, block: 'nearest' })
    if (includeInspector) {
      const target = imageOutputSectionRef.current?.querySelector('.ip-errors, [role="alert"]') || imageOutputSectionRef.current
      target?.scrollIntoView?.({ behavior, block: 'nearest' })
    }
  }, [])

  const handleApplyPngInfo = metadata => {
    const params = metadata?.params || {}
    const updates = {}
    const skipped = []

    if (typeof metadata?.prompt === 'string' && metadata.prompt.trim()) updates.prompt = metadata.prompt

    if (params.aspect_ratio !== undefined) {
      const ratio = String(params.aspect_ratio)
      if (aspectRatios.includes(ratio)) updates.aspectRatio = ratio
      else skipped.push('画幅')
    }
    if (params.resolution !== undefined) {
      const resolution = String(params.resolution).toUpperCase()
      if (resolutions.includes(resolution)) updates.resolution = resolution
      else skipped.push('分辨率')
    }
    const sizeMatch = String(params.size || '').match(/^(\d+)x(\d+)$/i)
    const customWidth = params.custom_width ?? sizeMatch?.[1]
    const customHeight = params.custom_height ?? sizeMatch?.[2]
    if (customWidth !== undefined && customHeight !== undefined) {
      const width = Number(customWidth)
      const height = Number(customHeight)
      if (Number.isInteger(width) && Number.isInteger(height)) {
        updates.customWidth = width
        updates.customHeight = height
        updates.customAspectRatio = width / height
      }
    }
    if (isSeedream) {
      if (params.output_format !== undefined) {
        const outputFormat = String(params.output_format).toLowerCase().replace('jpg', 'jpeg')
        if (['png', 'jpeg'].includes(outputFormat)) updates.outputFormat = outputFormat
      }
      if (typeof params.watermark === 'boolean') updates.watermark = params.watermark
    }

    updateImgTab(activeImgTab.id, updates)
    setAppMode('image')
    setMobileToolTab('create')
    notify(skipped.length ? `PNG Info 已载入，已忽略不兼容的${skipped.join('、')}` : 'PNG Info 已载入')
  }

  const handleApplyPngInfoToCanvas = async metadata => {
    if (appMode === 'canvas') {
      requestCanvasPngInfo(metadata)
      return
    }
    queueCanvasPngInfo(metadata)
    await changeAppMode('canvas')
  }

  const fetchAllProviderCapabilities = useCallback(async () => {
    const seq = ++capabilitiesFetchSeq.current
    try {
      const bundle = await getToolCapabilities()
      if (seq !== capabilitiesFetchSeq.current) return
      setToolCapabilities(bundle.capabilities)
      setToolRawProviders({ image: bundle.image, video: bundle.video, audio: bundle.audio, saved: bundle.saved })
      if (bundle.image?.success !== false) {
        setApiProvider(['ark', 'cupsy'].includes(bundle.image?.current_provider) ? bundle.image.current_provider : 'ark')
        setImageProviders(bundle.image?.providers || {})
      }
      if (bundle.video?.success !== false) {
        setVideoFastAvailable(bundle.video?.fast_available !== false)
        if (bundle.video?.providers) setVideoProviders(bundle.video.providers)
      }
      if (bundle.audio?.success !== false) {
        setAudioProvider({
          available: Boolean(bundle.audio?.providers?.cupsy?.available),
          sourceReady: bundle.audio?.providers?.cupsy?.source_ready !== false,
        })
      }
    } catch (error) {
      console.error('Failed to fetch provider capabilities:', error)
    } finally {
      if (seq === capabilitiesFetchSeq.current) {
        setProviderInfoReady(true)
        setCapabilitiesReady(true)
      }
    }
  }, [])

  useEffect(() => {
    fetchAllProviderCapabilities()
  }, [fetchAllProviderCapabilities])

  useEffect(() => {
    if (!capabilitiesReady || activeVideoFastAvailable || !activeTab.fast) return
    updateTab(activeTab.id, { fast: false })
  }, [activeTab.fast, activeTab.id, activeVideoFastAvailable, capabilitiesReady, updateTab])

  const fullEditorRef = useRef(null)
  useModalFocus(fullEditorRef, showFullEditor)

  useEffect(() => {
    const handleEsc = (e) => { if (e.key === 'Escape' && isTopModal(fullEditorRef)) { setShowFullEditor(false); setShowEditorVault(false) } }
    if (showFullEditor) window.addEventListener('keydown', handleEsc)
    return () => window.removeEventListener('keydown', handleEsc)
  }, [showFullEditor])

  const promptDrawerRef = useRef(null)
  const promptDrawerTriggerRef = useRef(null)
  const promptDrawerOpen = showPromptCollection && appMode !== 'canvas'

  const closePromptDrawer = useCallback((restoreFocus = true) => {
    setShowPromptCollection(false)
    if (!restoreFocus) return
    const trigger = (promptDrawerTriggerRef.current?.isConnected && promptDrawerTriggerRef.current)
      || appShellRef.current?.querySelector('[data-canvas-rail-toggle="prompts"]')
      || document.querySelector('[data-canvas-rail-toggle="prompts"]')
    promptDrawerTriggerRef.current = null
    if (trigger?.isConnected) trigger.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!promptDrawerOpen || isMobile) return undefined
    if (!promptDrawerTriggerRef.current?.isConnected) {
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
      promptDrawerTriggerRef.current = (active && active !== document.body && !promptDrawerRef.current?.contains(active))
        ? active
        : (appShellRef.current?.querySelector('[data-canvas-rail-toggle="prompts"]') || null)
    }
    const frame = requestAnimationFrame(() => {
      const drawer = promptDrawerRef.current
      if (!drawer || drawer.contains(document.activeElement)) return
      const initialTarget = drawer.querySelector('input[aria-label="搜索提示词"]') || drawer
      initialTarget.focus({ preventScroll: true })
    })
    const handleEsc = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('[aria-modal="true"]')) return
      const drawer = promptDrawerRef.current
      const cancelEditBtn = drawer?.querySelector('button[aria-label="取消编辑"]')
      if (cancelEditBtn) {
        event.preventDefault()
        event.stopPropagation()
        cancelEditBtn.click()
        requestAnimationFrame(() => {
          if (drawer?.isConnected && !drawer.contains(document.activeElement)) {
            const fallback = drawer.querySelector('input[aria-label="搜索提示词"]') || drawer
            fallback.focus({ preventScroll: true })
          }
        })
        return
      }
      event.preventDefault()
      event.stopPropagation()
      closePromptDrawer(true)
    }
    window.addEventListener('keydown', handleEsc)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', handleEsc)
    }
  }, [promptDrawerOpen, isMobile, closePromptDrawer])

  const handleImageProviderChange = async (optionId) => {
    const option = optionById(toolCapabilities, 'image', optionId)
    if (!option) return
    const selection = selectionFromOption(option)
    const nextCapabilityModel = option.capability_model || option.model || ''
    const sanitized = sanitizeImageTabForProvider(option.provider, activeImgTab, nextCapabilityModel, imageReferences)
    imageDimensions.sync(sanitized.params)
    setImageSubmitError('')
    updateImgTab(activeImgTab.id, { providerSelection: selection, ...sanitized.patch })
    if (option.provider === 'ark' && isSeedream55(nextCapabilityModel)) setImageAdvOpenSignal(n => n + 1)
    setApiProvider(option.provider)
    // Keep legacy session provider in sync on a best-effort basis without blocking custom profiles.
    if (!option.profile_id || option.source_key === `config:image:${option.provider}`) {
      axios.post('/api/provider', { provider: option.provider }).catch(() => {})
    }
  }

  useEffect(() => {
    if (!providerRevision || !capabilitiesReady || !activeImageOption) return
    const nextCapabilityModel = activeImageOption.capability_model || activeImageOption.model || ''
    const sanitized = sanitizeImageTabForProvider(activeImageOption.provider, activeImgTab, nextCapabilityModel, imageReferences)
    if (!sanitized.changed) return
    imageDimensions.sync(sanitized.params)
    setImageSubmitError('')
    updateImgTab(activeImgTab.id, sanitized.patch)
  }, [providerRevision, capabilitiesReady, activeImageOption?.id, activeImageOption?.capability_model])
  
  const handleSavePrompt = async () => {
    const p = appMode === 'video' ? activeTab.prompt : appMode === 'audio' ? audioForm.prompt : activeImgTab.prompt
    if (!p || !p.trim()) return notify('请先输入提示词', 'error')
    try {
      const response = await axios.post('/api/prompts', { text: p.trim() })
      if (response.data.success) notify('已保存到提示词库')
      else notify('保存失败', 'error')
    } catch (e) { notify('保存失败', 'error') }
  }

  const handleGenerate = async () => {
    const tab = activeImgTab
    if (!activeImageOption) {
      const reason = imageSelectionState.unavailableReason || '所选接口不可用，请重新选择'
      setImageSubmitError(reason)
      notify(reason, 'error')
      requestAnimationFrame(() => scrollImageErrorIntoView(false))
      return
    }
    if (!tab.prompt.trim()) {
      const reason = '请先填写图片描述'
      setImageSubmitError(reason)
      notify(reason, 'error')
      requestAnimationFrame(() => scrollImageErrorIntoView(false))
      return
    }
    const issues = imageParameterIssues(effectiveImageProvider, imageTabParams(effectiveImageProvider, tab), imageReferences, imageCapabilityModel)
    if (issues.length || (isSeedream && imageDimensions.error)) {
      const reason = issues[0] || imageDimensions.error
      setImageSubmitError(reason)
      notify(reason, 'error')
      requestAnimationFrame(() => scrollImageErrorIntoView(true))
      return
    }
    setImageSubmitError('')
    const imageOptions = imageRequestFields(effectiveImageProvider, imageTabParams(effectiveImageProvider, tab))
    const submitProfile = toolSubmitProfileFields(activeImageOption)
    const revealTimer = window.setTimeout(
      () => setTaskGalleryRevision(revision => revision + 1),
      500,
    )

    try {
      let response
      if (tab.uploadedImages.length === 0) {
        response = await axios.post('/api/generate', {
          prompt: tab.prompt, ...submitProfile, ...imageOptions,
        })
      } else {
        const imageUrls = await Promise.all(tab.uploadedImages.map(async image => {
          if (isDirectImageReferenceUrl(image.preview) && !image.file) {
            return image.preview
          }
          const blob = image.file || await ensureFetchOk(image.preview)
          const asset = await persistWorkspaceBlob('img_tabs', blob, image.name || 'image.png')
          updateImgTab(tab.id, current => ({
            uploadedImages: current.uploadedImages.map(item => (
              (image.file ? item.file === image.file : item === image)
                ? { ...item, ...workspaceImageFields(asset), file: null, uploadError: false }
                : item
            )),
          }))
          return asset.url
        }))
        response = await axios.post('/api/generate', {
          prompt: tab.prompt, ...submitProfile, ...imageOptions,
          image_urls: imageUrls,
        })
      }

      const taskId = response.data.task_id
      setImageSubmitError('')
      notify(taskId ? `图片任务 #${taskId} 已创建` : '图片任务已创建')
      const nextMobileTab = resolveMobileToolTabAfterSubmit(isMobile)
      if (nextMobileTab) setMobileToolTab(nextMobileTab)
    } catch (err) {
      const errorData = err.response?.data || {}
      const reason = errorData.error || err.message || '图片任务创建失败'
      setImageSubmitError(reason)
      notify(reason, 'error')
      requestAnimationFrame(() => scrollImageErrorIntoView(false))
    } finally {
      window.clearTimeout(revealTimer)
      setTaskGalleryRevision(revision => revision + 1)
    }
  }

  const ensureFetchOk = async (url) => {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Failed to fetch asset: ${response.status}`)
    return response.blob()
  }

  const videoTabHasInput = (tab) => {
    const uploadedVideos = tab.refVideos.some(v => v.url && !v.uploading)
    if (tab.mode === 'keyframe') {
      return Boolean(tab.prompt.trim() || tab.firstFrame || tab.lastFrame)
    }
    return Boolean(tab.prompt.trim() || tab.refImages.length > 0 || uploadedVideos || tab.refAudios.length > 0)
  }

  // 视频模式下，将剪贴板中的媒体发送到当前素材区域。
  useEffect(() => {
    if (appMode !== 'video') return undefined
    const handlePaste = event => {
      const files = Array.from(event.clipboardData?.items || [])
        .filter(item => item.kind === 'file')
        .map(item => item.getAsFile())
        .filter(Boolean)
      if (!files.length) return

      if (activeTab.mode === 'keyframe') {
        const images = files.filter(isImageFile)
        if (!images.length) return
        event.preventDefault()
        addPastedKeyframes(activeTab.id, images)
        return
      }

      const images = files.filter(isImageFile)
      const videos = files.filter(isVideoFile)
      const audios = files.filter(isAudioFile)
      if (!images.length && !videos.length && !audios.length) return
      event.preventDefault()
      if (images.length) addVideoReferenceImages(activeTab.id, images)
      if (videos.length) addVideoReferenceVideos(activeTab.id, videos)
      if (audios.length) addVideoReferenceAudios(activeTab.id, audios)
    }
    document.addEventListener('paste', handlePaste)
    return () => document.removeEventListener('paste', handlePaste)
  }, [
    activeTab.id,
    activeTab.mode,
    addPastedKeyframes,
    addVideoReferenceAudios,
    addVideoReferenceImages,
    addVideoReferenceVideos,
    appMode,
  ])

  useEffect(() => {
    if (appMode !== 'audio') return undefined
    const handlePaste = event => {
      const files = Array.from(event.clipboardData?.items || [])
        .filter(item => item.kind === 'file')
        .map(item => item.getAsFile())
        .filter(Boolean)
      if (!files.some(file => isImageFile(file) || isAudioFile(file) || (isSeedAudio15 && isVideoFile(file)))) return
      event.preventDefault()
      addAudioReferences(files)
    }
    document.addEventListener('paste', handlePaste)
    return () => document.removeEventListener('paste', handlePaste)
  }, [addAudioReferences, appMode, isSeedAudio15])

  const handleVideoGenerate = async () => {
    const tab = activeTab
    if (!activeVideoOption) {
      notify(videoSelectionState.unavailableReason || '所选接口不可用，请重新选择', 'error')
      return
    }
    if (tab.model === SEEDANCE_26 && activeVideoProvider !== 'cupsy') {
      notify('Seedance 2.6 仅支持 Cupsy，请重新选择视频接口或模型', 'error')
      return
    }
    if (!videoTabHasInput(tab)) {
      notify('请填写视频提示词或添加参考素材', 'error')
      return
    }
    const paramError = videoParameterError({
      model: effectiveVideoModel,
      provider: activeVideoProvider,
      duration: effectiveVideoDuration,
      resolution: effectiveVideoResolution,
      ratio: effectiveVideoRatio,
      outputFormat: effectiveVideoOutputFormat,
    })
    if (paramError) {
      notify(paramError, 'error')
      return
    }
    const klingError = isKling && (tab.prompt.trim() ? videoPromptError(effectiveVideoModel, tab.prompt) : 'Kling 4.5 需要填写提示词')
    if (klingError) {
      notify(klingError, 'error')
      return
    }
    const submitProfile = toolSubmitProfileFields(activeVideoOption)
    const readyRefVideos = tab.refVideos.filter(video => video.url && !video.uploading)
    if (tab.mode === 'keyframe' && tab.lastFrame && !tab.firstFrame) {
      notify('设置尾帧时必须同时提供首帧', 'error')
      return
    }
    if (tab.mode === 'reference') {
      if (tab.refImages.length > videoCapabilities.maxRefImages
        || readyRefVideos.length > videoCapabilities.maxRefVideos
        || tab.refAudios.length > videoCapabilities.maxRefAudios) {
        notify('参考素材数量超过当前模型上限', 'error')
        return
      }
      const durationError = videoReferenceDurationError(effectiveVideoModel, readyRefVideos, tab.refAudios)
      if (durationError) {
        notify(durationError, 'error')
        return
      }
      if (isSeedance20 && tab.refAudios.length > 0 && tab.refImages.length === 0 && readyRefVideos.length === 0) {
        notify('Seedance 2.0 使用音频时还需要参考图片或视频', 'error')
        return
      }
    }
    const revealTimer = window.setTimeout(
      () => setTaskGalleryRevision(revision => revision + 1),
      500,
    )

    try {
      let resp
      const submission = buildVideoGenerateSubmission(tab, {
        prompt: tab.prompt,
        ratio: effectiveVideoRatio,
        duration: effectiveVideoDuration,
        resolution: effectiveVideoResolution,
        model: effectiveVideoModel,
        output_format: effectiveVideoOutputFormat,
        fast: isSeedance20 && tab.fast,
        ...(isKling ? {} : { generate_audio: tab.audio ?? !isSeedance26 }),
        ...(isSeedance26 ? { watermark: Boolean(tab.watermark) } : {}),
        return_last_frame: activeVideoProvider === 'ark' && tab.returnLastFrame,
        video_mode: tab.mode,
        ...(activeVideoProvider === 'cupsy' && tab.mode === 'reference'
          ? { omni_reference_task_type: effectiveVideoTaskType }
          : {}),
        ...submitProfile,
      })

      if (submission.mode === 'json') {
        resp = await axios.post('/api/video/generate', submission.body, { timeout: 300000 })
      } else {
        const formData = new FormData()
        Object.entries(submission.fields).forEach(([key, value]) => {
          if (value === undefined || value === null) return
          formData.append(key, Array.isArray(value) || typeof value === 'object' ? JSON.stringify(value) : value)
        })
        const resolvedUploads = await Promise.all(
          submission.uploadsToAppend.map(async item => ({
            field: item.field,
            name: item.name,
            blob: item.file || await ensureFetchOk(item.url),
          })),
        )
        resolvedUploads.forEach(({ field, blob, name }) => {
          formData.append(field, blob, name)
        })
        resp = await axios.post('/api/video/generate', formData, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000 })
      }

      if (resp.data.success && (resp.data.db_task_id || resp.data.task_id)) {
        const localTaskId = resp.data.db_task_id || resp.data.task_id
        notify(`视频任务 #${localTaskId} 已创建`)
        const nextMobileTab = resolveMobileToolTabAfterSubmit(isMobile)
        if (nextMobileTab) setMobileToolTab(nextMobileTab)
      } else {
        notify(resp.data.error || '视频任务创建失败', 'error')
      }
    } catch (e) {
      notify(e.response?.data?.error || e.message || '视频任务创建失败', 'error')
    } finally {
      window.clearTimeout(revealTimer)
      setTaskGalleryRevision(revision => revision + 1)
    }
  }

  const handleAudioGenerate = async () => {
    if (!activeAudioOption) {
      notify(audioSelectionState.unavailableReason || '所选接口不可用，请重新选择', 'error')
      return
    }
    if (!audioForm.prompt.trim()) {
      notify('请填写音频提示词', 'error')
      return
    }
    if (audioParamError) {
      notify(audioParamError, 'error')
      return
    }
    if (normalizedAudioRefMode === 'image' && audioImageRefs.length !== 1) {
      notify('图片参考模式需要 1 张参考图片', 'error')
      return
    }
    let submitReferenceMode = 'none'
    let submitReferences = []
    let submitSpeaker = ''
    if (normalizedAudioRefMode === 'image') {
      submitReferenceMode = 'image'
      submitReferences = audioImageRefs
    } else if (normalizedAudioRefMode === 'audio') {
      const hasAudioOrSpeaker = audioTrackRefs.length > 0 || Boolean(audioForm.speaker)
      const hasVideo = audioVideoRefs.length > 0
      if (hasAudioOrSpeaker) {
        submitReferenceMode = 'audio'
        submitSpeaker = audioForm.speaker
        submitReferences = audioReferencesList.filter(item => item.kind === 'audio' || item.kind === 'video')
      } else if (hasVideo) {
        submitReferenceMode = 'video'
        submitReferences = audioVideoRefs
      }
    }
    const submitProfile = toolSubmitProfileFields(activeAudioOption)
    const revealTimer = window.setTimeout(() => setTaskGalleryRevision(revision => revision + 1), 500)
    try {
      const response = await axios.post('/api/audio/generate', {
        prompt: audioForm.prompt,
        ...submitProfile,
        model: selectedAudioModel,
        output_format: audioForm.outputFormat,
        sample_rate: Number(audioForm.sampleRate),
        enable_subtitle: Boolean(audioForm.enableSubtitle),
        ...(isSeedAudio15 && audioForm.enableSubtitle
          ? { subtitle_format: audioForm.subtitleFormat || 'srt' }
          : {}),
        watermark: Boolean(audioForm.watermark),
        reference_mode: submitReferenceMode,
        speaker: submitSpeaker,
        ...buildAudioReferencePayload(submitReferences),
      })
      notify(`音频任务 #${response.data.task_id} 已创建`)
      const nextMobileTab = resolveMobileToolTabAfterSubmit(isMobile)
      if (nextMobileTab) setMobileToolTab(nextMobileTab)
    } catch (error) {
      notify(error.response?.data?.error || error.message || '音频任务创建失败', 'error')
    } finally {
      window.clearTimeout(revealTimer)
      setTaskGalleryRevision(revision => revision + 1)
    }
  }

  // 左侧面板拖拽调整宽度
  const [panelWidth, setPanelWidth] = useState(400)
  const isDragging = useRef(false)

  // 将历史任务参数覆盖到固定生成表单。
  // UI-W2-FOLLOWUPS: `paramsPatch`（如 { duration: -1 } / { ratio: 'adaptive' }）只覆盖载入表单的参数，
  // 用于任务中心「快速修正」；只预填，绝不自动提交或重试。
  const handleLoadTask = useCallback(async (taskSummary, options = {}) => {
    let task = taskSummary
    try {
      const resp = await axios.get(`/api/tasks/${taskSummary.id}`)
      if (resp.data.success) task = resp.data.task
    } catch (e) { /* use summary as fallback */ }
    const paramsPatch = sanitizeTaskParamsPatch(options?.paramsPatch, task.type)
    const patched = Object.keys(paramsPatch).length > 0
    const params = { ...(task.params || {}), ...paramsPatch }
    const restoredReferences = restoredTaskReferences(task)

    if (task.type === 'image') {
      const id = activeImgTab.id || 1
      const restoredRefs = restoredReferences
        .filter(reference => reference.type === 'image')
        .map(reference => ({ preview: reference.url, name: reference.name }))
      const tab = {
        ...makeImgTab(id),
        ...(task.provider ? { providerSelection: { provider: task.provider, profile_id: params.profile_id || null } } : {}),
        prompt: task.prompt || '',
        aspectRatio: params.aspect_ratio || '1:1',
        resolution: params.resolution || '1K',
        customWidth: Number(params.custom_width) || 1024,
        customHeight: Number(params.custom_height) || 1024,
        customAspectRatio: (Number(params.custom_width) || 1024) / (Number(params.custom_height) || 1024),
        outputFormat: params.output_format || 'png',
        background: params.background || 'default',
        watermark: Boolean(params.watermark),
        uploadedImages: restoredRefs,
      }
      setImgTabs([tab])
      setActiveImgTabId(id)
      setAppMode('image')
      const nextMobileTab = resolveMobileToolTabAfterReuse(isMobile)
      if (nextMobileTab) setMobileToolTab(nextMobileTab)
      if (patched) notify(`已复用图片任务 #${task.id} 参数并按提示修正（${describeTaskParamsPatch(paramsPatch)}），确认后再点「生成图片」`)
      else if (appMode === 'tasks') notify(`已复用图片任务 #${task.id} 参数并切换到图片工具`)
    } else if (task.type === 'video') {
      const id = activeTab.id || 1
      const knownVideoUrls = new Set(restoredReferences.filter(reference => reference.type === 'video').map(reference => reference.url))
      const knownVideoNames = new Set(restoredReferences.filter(reference => reference.type === 'video').map(reference => reference.name))
      const paramsVideos = (params.ref_video_urls || []).map((url, index) => ({
        url,
        type: 'video',
        role: 'reference_video',
        name: `ref_video_${index + 1}.mp4`,
        filepath: (params.ref_video_paths || [])[index] || null,
        cupsyAssetId: null,
      })).filter(reference => {
        const filename = decodeURIComponent(String(reference.url).split('/').pop() || '')
        return !knownVideoUrls.has(reference.url) && !knownVideoNames.has(filename)
      })
      const videoReferences = [...restoredReferences, ...paramsVideos]
      const restoredImages = videoReferences
        .filter(reference => reference.role === 'reference_image')
        .map(reference => ({
          file: null, preview: reference.url, name: reference.name,
          cupsyAssetId: reference.cupsyAssetId,
        }))
      const restoredVideos = videoReferences
        .filter(reference => reference.role === 'reference_video')
        .map((reference, index) => ({
          uid: `restored_${task.id}_${index}`,
          name: reference.name, url: reference.url, filepath: reference.filepath || null,
          cupsyAssetId: reference.cupsyAssetId,
          thumbnail: null, progress: 100, uploading: false,
        }))
      const restoredAudios = videoReferences
        .filter(reference => reference.role === 'reference_audio')
        .map(reference => ({
          file: null, preview: reference.url, name: reference.name,
          cupsyAssetId: reference.cupsyAssetId,
        }))
      const firstFrameReference = videoReferences.find(reference => reference.role === 'first_frame')
      const lastFrameReference = videoReferences.find(reference => reference.role === 'last_frame')
      const reusedProvider = ['cupsy', 'kling'].includes(task.provider) ? task.provider : 'ark'
      const tab = {
        ...makeVideoTab(id),
        prompt: task.prompt || '',
        provider: reusedProvider,
        ...(task.provider ? { providerSelection: { provider: reusedProvider, profile_id: params.profile_id || null } } : {}),
        model: params.model || (reusedProvider === 'kling' ? KLING_45 : reusedProvider === 'cupsy' ? SEEDANCE_25 : SEEDANCE_20),
        ratio: params.ratio || 'adaptive',
        duration: params.duration ?? (params.model === SEEDANCE_26 ? -1 : 5),
        resolution: params.resolution ? (String(params.resolution).toLowerCase() === '4k' ? '4k' : String(params.resolution)) : '720p',
        outputFormat: params.output_format ? String(params.output_format).toLowerCase() : 'mp4',
        fast: params.fast || false,
        audio: params.generate_audio ?? (params.model !== SEEDANCE_26),
        ...(params.model === SEEDANCE_26 ? { watermark: Boolean(params.watermark) } : {}),
        returnLastFrame: params.return_last_frame || false,
        mode: params.video_mode || 'keyframe',
        omniReferenceTaskType: normalizeVideoTaskType(params.omni_reference_task_type),
        firstFrame: firstFrameReference ? {
          file: null, preview: firstFrameReference.url, name: firstFrameReference.name,
          cupsyAssetId: firstFrameReference.cupsyAssetId,
        } : null,
        lastFrame: lastFrameReference ? {
          file: null, preview: lastFrameReference.url, name: lastFrameReference.name,
          cupsyAssetId: lastFrameReference.cupsyAssetId,
        } : null,
        refImages: restoredImages,
        refVideos: restoredVideos,
        refAudios: restoredAudios,
      }
      setVideoTabs([tab])
      setActiveVideoTabId(id)
      setAppMode('video')
      const nextMobileTab = resolveMobileToolTabAfterReuse(isMobile)
      if (nextMobileTab) setMobileToolTab(nextMobileTab)
      if (patched) notify(`已复用视频任务 #${task.id} 参数并按提示修正（${describeTaskParamsPatch(paramsPatch)}），确认后再点「生成视频」`)
      else if (appMode === 'tasks') notify(`已复用视频任务 #${task.id} 参数并切换到视频工具`)
    } else if (task.type === 'audio') {
      const refs = restoredReferences
        .filter(reference => ['reference_audio', 'reference_video', 'reference_image'].includes(reference.role))
        .map((reference, index) => {
          const isLib = !reference.cupsyAssetId && isLibraryMediaUrl(reference.url)
          return {
            uid: `restored-audio-${task.id}-${index}`,
            cupsyAssetId: reference.cupsyAssetId,
            kind: reference.type,
            name: reference.name,
            preview: reference.url,
            thumbnail: reference.type === 'image'
              ? (isLib ? `${reference.url}/thumbnail` : reference.url)
              : reference.type === 'video' && isLib
                ? `${reference.url}/thumbnail`
                : null,
            status: isLib ? 'local' : 'active',
          }
        })
        .filter(reference => reference.cupsyAssetId || isLibraryMediaUrl(reference.preview))
      const restoredModel = CUPSY_AUDIO_MODELS.includes(params.model) ? params.model : CUPSY_AUDIO_MODEL
      const restoredRawMode = params.reference_mode
        || (refs.some(ref => ref.kind === 'image') ? 'image' : refs.length ? 'audio' : 'none')
      const restoredUiMode = restoredRawMode === 'video' ? 'audio' : restoredRawMode
      updateAudioForm({
        ...DEFAULT_AUDIO_FORM,
        ...(task.provider ? { providerSelection: { provider: task.provider, profile_id: params.profile_id || null } } : {}),
        model: restoredModel,
        prompt: task.prompt || '',
        outputFormat: params.output_format || 'mp3',
        sampleRate: Number(params.sample_rate) || 44100,
        enableSubtitle: params.enable_subtitle !== false,
        subtitleFormat: params.subtitle_format || 'srt',
        watermark: Boolean(params.watermark),
        referenceMode: restoredUiMode,
        speaker: restoredUiMode === 'image' ? '' : (params.speaker || ''),
        references: refs,
      })
      setAppMode('audio')
      const nextMobileTab = resolveMobileToolTabAfterReuse(isMobile)
      if (nextMobileTab) setMobileToolTab(nextMobileTab)
      if (patched) notify(`已复用音频任务 #${task.id} 参数并按提示修正（${describeTaskParamsPatch(paramsPatch)}），确认后再点「生成音频」`)
      else if (appMode === 'tasks') notify(`已复用音频任务 #${task.id} 参数并切换到音频工具`)
    } else if (task.type === 'layer') {
      notify('图层分解任务不支持回填独立生成表单，请前往「图层」工作室查看或重新分解', 'info')
    }
  }, [activeImgTab.id, activeTab.id, appMode, isMobile, notify, setImgTabs, setActiveImgTabId, setVideoTabs, setActiveVideoTabId, setAppMode, updateAudioForm])

  const handleDragStart = (e) => {
    e.preventDefault()
    isDragging.current = true
    const startX = e.clientX
    const promptPane = e.currentTarget?.previousElementSibling
    const renderedWidth = promptPane?.classList?.contains('prompt-pane')
      ? promptPane.getBoundingClientRect().width
      : NaN
    const startWidth = Number.isFinite(renderedWidth) && renderedWidth > 0 ? renderedWidth : panelWidth
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (ev) => {
      if (!isDragging.current) return
      setPanelWidth(Math.round(Math.min(560, Math.max(300, startWidth + (ev.clientX - startX)))))
    }
    const onUp = () => {
      isDragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const handleResizeKeyDown = (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const delta = event.key === 'ArrowLeft' ? -20 : 20
    setPanelWidth(width => Math.min(560, Math.max(300, width + delta)))
  }

  const handleSelectSavedPrompt = (prompt) => {
    if (appMode === 'canvas') {
      setShowPromptCollection(false)
      return
    }
    if (appMode === 'layer' || appMode === 'tasks' || isShellOnlyMode(appMode)) {
      navigator.clipboard?.writeText(prompt).catch(() => {})
      notify(appMode === 'tasks' ? '任务中心无对应表单，已复制提示词到剪贴板' : appMode === 'layer' ? '图层页无对应表单，已复制提示词到剪贴板' : '已复制提示词到剪贴板，可在「创作」中粘贴')
      setShowPromptCollection(false)
      return
    }
    if (appMode === 'video') updateTab(activeTab.id, { prompt })
    else if (appMode === 'audio') updateAudioForm({ prompt })
    else updateImgTab(activeImgTab.id, { prompt })
    if (isMobile) setMobileToolTab('create')
    setShowPromptCollection(false)
  }
  const handleTogglePromptLibrary = () => {
    if (appMode === 'canvas') {
      setShowPromptCollection(false)
      requestCanvasTogglePrompts()
      return
    }
    if (showPromptCollection) {
      closePromptDrawer(true)
      return
    }
    promptDrawerTriggerRef.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : (appShellRef.current?.querySelector('[data-canvas-rail-toggle="prompts"]') || null)
    setShowPromptCollection(true)
  }
  const imageModelValue = isSeedream
    ? (isCupsyImage
      ? 'seedream-5.0-pro'
      : isSeedream55(imageCapabilityModel)
        ? 'dola-seedream-5-5-261028'
        : 'seedream-5-0-pro')
    : ''
  const currentEditorPrompt = appMode === 'video'
    ? activeTab.prompt
    : appMode === 'audio' ? audioForm.prompt : activeImgTab.prompt
  const setCurrentEditorPrompt = prompt => {
    if (appMode === 'video') updateTab(activeTab.id, { prompt })
    else if (appMode === 'audio') updateAudioForm({ prompt })
    else updateImgTab(activeImgTab.id, { prompt })
  }
  const standaloneCharacterAtRef = useRef(null)
  const standaloneCharacters = useCharacterLibrary(isStandaloneToolMode(appMode))
  const promptMentionItems = [
    ...currentPromptMentionItems(appMode, activeImgTab, activeTab, audioForm),
    ...(isStandaloneToolMode(appMode) ? characterMentionItems(standaloneCharacters.characters || []) : []),
  ]
  const isStandaloneCharactersOnly = mention => (
    standaloneCharacterAtRef.current != null && mention.start === standaloneCharacterAtRef.current
  )
  const standaloneMentionFilter = (items, mention) => (
    isStandaloneCharactersOnly(mention) ? items.filter(item => item.type === 'character') : items
  )
  const handleStandaloneMentionBlur = () => { standaloneCharacterAtRef.current = null }
  const handleStandaloneMentionKeyDown = event => {
    if (event.key === '@') standaloneCharacterAtRef.current = null
  }
  const triggerStandaloneCharacterMention = (textareaSelector, currentText, setText) => {
    const field = document.querySelector(textareaSelector)
    if (!field) return
    const safeText = String(currentText || '')
    const from = field.selectionStart ?? safeText.length
    const to = field.selectionEnd ?? from
    standaloneCharacterAtRef.current = from
    if (!insertTextNatively(field, '@', from, to)) {
      const next = `${safeText.slice(0, from)}@${safeText.slice(to)}`
      setText(next)
      requestAnimationFrame(() => {
        field.focus()
        field.setSelectionRange(from + 1, from + 1)
      })
    }
  }
  const handleStandaloneMentionSelect = (item, mention) => {
    if (item?.type !== 'character') return undefined
    const character = (standaloneCharacters.characters || []).find(entry => entry.id === item.characterId)
    if (!character) {
      notify('角色卡已不在角色卡库中，请重新选择', 'error')
      return false
    }
    const result = applyStandaloneCharacterInsert({
      appMode,
      character,
      caret: mention,
      imageTab: activeImgTab,
      videoTab: activeTab,
      audioForm,
      imageProvider: effectiveImageProvider,
      imageModel: imageCapabilityModel,
      videoProvider: activeVideoProvider,
      videoModel: effectiveVideoModel,
      audioModel: selectedAudioModel,
    })
    if (!result.ok) {
      notify(result.error || '无法插入角色卡', 'error')
      return false
    }
    if (appMode === 'image') {
      setImageSubmitError('')
      updateImgTab(activeImgTab.id, result.tabPatch)
    } else if (appMode === 'video') {
      updateTab(activeTab.id, result.tabPatch)
    } else if (appMode === 'audio') {
      updateAudioForm(result.formPatch)
    }
    standaloneCharacterAtRef.current = null
    return { handled: true, cursor: result.cursor }
  }

  // MOB-M1-SHELL-20261203: rows of the 「我的」 page open the existing features.
  const handleMeAction = id => {
    if (id === 'providers') setShowProviderSettings(true)
    else if (id === 'prompts') handleTogglePromptLibrary()
    else if (id === 'pngInfo') setShowPngInfo(true)
    else if (id === 'ledger') setShowCostLedger(true)
    else if (id === 'layer') changeAppMode('layer')
    else if (id === 'trash') {
      setGlobalTaskCenterType('all')
      setTaskCenterView(current => ({ view: 'trash', key: current.key + 1 }))
      changeAppMode('tasks')
    } else if (id === 'logout') handleLogout()
  }
  const showShellTabBar = isMobile && !hidesShellTabBar(appMode)
  const showShellRail = isTablet

  return (
    <div ref={appShellRef} className={`app-shell ${appMode === 'canvas' ? 'is-canvas' : ''} ${isMobile ? 'is-mobile' : isTablet ? 'is-tablet' : ''} ${showShellRail ? `has-shell-rail${shellRailExpanded ? ' is-rail-expanded' : ''}` : ''} bg-surface-0 text-fg-1 font-sans flex flex-col overflow-hidden relative`}>
      
      {/* 极简顶栏 */}
      <header className="app-header liquid-glass flex items-center justify-between px-3 z-50 shrink-0">
        {isMobile ? (
          <MobileHeaderMenu
            appMode={appMode}
            onChangeCreationType={changeCreationType}
            onOpenPromptLibrary={handleTogglePromptLibrary}
            onBack={() => changeAppMode(layerReturnModeRef.current || 'me')}
          />
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex shrink-0 items-center gap-2">
                <div className="brand-mark flex size-8 items-center justify-center">
                  <BrandMark size={20} variant="default" />
                </div>
                <div className="leading-tight">
                  <div className="tablet-brand-text text-sm font-semibold tracking-[-0.01em] text-fg-1">Ink Traces</div>
                  <div className="brand-version text-[11px] text-fg-3">视觉创作台</div>
                </div>
              </div>
              {/* MOB-M1-SHELL-20261203: on tablets the left rail replaces the mode switch; the header carries
                  the 创作 type segment or the page title. */}
              {isTablet ? (
                isCreationMode(appMode)
                  ? <CreateTypeSwitch className="is-tablet" value={appMode} onChange={changeCreationType} />
                  : <h1 className="shell-header-title is-tablet" data-testid="shell-header-title">{shellPageTitle(appMode)}</h1>
              ) : (
              <HeaderModeSwitch
                label="生成模式"
                value={appMode}
                onChange={changeAppMode}
                options={[
                  { value: 'canvas', label: '画布', icon: Grid3X3 },
                  { value: 'image', label: '图片', icon: ImageIcon },
                  { value: 'layer', label: '图层', icon: Layers3 },
                  { value: 'video', label: '视频', icon: Film },
                  { value: 'audio', label: '音频', icon: AudioLines },
                  { value: 'tasks', label: '任务中心', icon: ListTodo },
                ]}
              />
              )}
            </div>
            <div className="header-actions flex min-w-0 items-center gap-1.5">
              {/* MOB-M3-TABLET-20261203: tablet tool pages edit parameters from the chips of the input card; no header drawer trigger. */}
              {!isTablet && <div className="glass-control-group flex items-center gap-0.5">
                {/* UI-W1-STANDALONE-20261203 (Q3)：画布内素材库/提示词库由画布左栏承担，顶栏只在画布外提供 */}
                {appMode !== 'canvas' && <IconButton label="全局素材库" data-testid="header-library-button" onClick={() => setShowGlobalLibrary(true)} className={showGlobalLibrary ? 'is-active' : ''}><Images size={16} /></IconButton>}
                <IconButton label="接口管理" onClick={() => setShowProviderSettings(true)}><Settings size={16} /></IconButton>
                <IconButton label="PNG Info" onClick={() => setShowPngInfo(true)}><FileSearch size={16} /></IconButton>
                {appMode !== 'canvas' && <IconButton label="提示词库" data-canvas-rail-toggle="prompts" onClick={handleTogglePromptLibrary} className={showPromptCollection ? 'is-active' : ''}><Library size={16} /></IconButton>}
                <IconButton label="退出登录" onClick={handleLogout}><LogOut size={16} /></IconButton>
              </div>}
            </div>
          </>
        )}
      </header>

      {/* 主工作区 */}
      <main ref={mainRef} className="workspace-main flex-grow relative" style={(appMode === 'canvas' || appMode === 'tasks' || isMobile || (isTablet && isCreationMode(appMode)) || isShellOnlyMode(appMode)) ? { display: 'flex', backgroundImage: 'none' } : { '--prompt-user-width': `${panelWidth}px` }}>

      {appMode === 'canvas' ? (
        <React.Suspense fallback={<div className="flex-1" role="status" aria-label="正在载入创作画布" />}>
          <CanvasStudio beforeLeaveRef={canvasBeforeLeave} notify={notify} providerRevision={providerRevision} />
        </React.Suspense>
      ) : appMode === 'tasks' ? (
        <GlobalTaskCenter
          key={taskCenterView.key}
          activeType={globalTaskCenterType}
          activeCount={mobileActiveTaskCount}
          onTypeChange={setGlobalTaskCenterType}
          refreshToken={taskGalleryRevision}
          onReuseTask={handleLoadTask}
          initialView={taskCenterView.view}
          page={isShellLayout}
          onUseAsReference={isShellLayout ? useTaskResultAsReference : undefined}
          onDecompose={isTablet ? decomposeTaskResult : undefined}
        />
      ) : isShellOnlyMode(appMode) ? (
        isDesktop ? null : appMode === 'library' ? (
          <div className="shell-library-page" data-testid="shell-library-page">
            <ToolAssetLibrary
              embedded
              browseOnly
              remote
              onClose={() => standaloneCharacters.reload()}
              onPreview={setReferenceMedia}
              onUseAsReference={useTaskResultAsReference}
              onCreateWithMedia={useTaskResultAsReference}
              notify={notify}
            />
          </div>
        ) : (
          <MobileMePage onAction={handleMeAction} phone={isMobile} notify={notify} />
        )
      ) : appMode === 'image' ? (() => {
        const imageModelLabel = isSeedream
          ? (isSeedream55(imageCapabilityModel) ? 'Seedream 5.5' : 'Seedream 5.0 Pro')
          : ''
        const imageCostAmount = imageCostEstimate.known
          ? formatUsdEstimate(imageCostEstimate.estimate)
          : '费用待估'
        const imageCostTone = imageCostEstimate.known ? 'default' : 'warn'
        const imageMobileSummary = buildImageMobileSummary({
          providerName: activeImageOption?.name || '',
          modelLabel: imageModelLabel,
          sizeSummary: imageSizeSummary,
          refCount: activeImgTab.uploadedImages?.length || 0,
        })
        const imageActionAlertNode = imageActionError ? (
          <div
            ref={imageActionAlertRef}
            role="alert"
            data-testid={capabilitiesReady && imageSelectionState.unavailableReason ? 'image-provider-action-alert' : 'image-generate-error'}
            className="mb-2 flex items-start gap-2 rounded-md border border-danger/40 bg-[#241316] px-2.5 py-2 text-xs text-danger leading-5"
          >
            <CircleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{imageActionError}</span>
          </div>
        ) : null
        const imageParamsSections = (
          <>
            <PanelSection id="tool-image-provider" title="生成设置">
              <div className="pf-fields">
                <PanelField label="接口" prefix={<Plug size={14} />}>
                  <select
                    aria-label="图片端点"
                    value={imageSelectionState.selectValue}
                    disabled={!capabilitiesReady || (!imageSelectionState.options.length && !imageSelectionState.staleOptionLabel)}
                    onChange={event => handleImageProviderChange(event.target.value)}
                  >
                    {!capabilitiesReady && <option value="">读取中…</option>}
                    {capabilitiesReady && imageSelectionState.staleOptionLabel && (
                      <option value={imageSelectionState.selectValue} disabled>
                        {imageSelectionState.staleOptionLabel}
                      </option>
                    )}
                    {capabilitiesReady && !imageSelectionState.options.length && !imageSelectionState.staleOptionLabel && (
                      <option value="">暂无可用接口</option>
                    )}
                    {imageSelectionState.options.map(option => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </PanelField>
                {capabilitiesReady && imageSelectionState.unavailableReason && (
                  <div role="alert" data-testid="image-provider-alert" className="pf-alert">
                    {imageSelectionState.unavailableReason}
                  </div>
                )}
                <PanelField label="模型" hint="由当前接口配置决定" prefix={<Cpu size={14} />}>
                  <select
                    aria-label="图片模型"
                    value={imageModelValue}
                    disabled
                    onChange={() => {}}
                    className="pf-readonly-select"
                  >
                    {isSeedream ? (
                      <option value={imageModelValue}>{imageModelLabel}</option>
                    ) : (
                      <option value="">—</option>
                    )}
                  </select>
                </PanelField>
              </div>
            </PanelSection>

            <PanelSection
              id="tool-image-output"
              title="输出参数"
              summary={imageSizeSummary}
              sectionRef={imageOutputSectionRef}
            >
              <ImageOutputControls
                variant="panel"
                hideModel
                fieldPrefix={imageRatioPrefix}
                Advanced={ImageToolAdvanced}
                advancedAutoOpenSignal={imageAdvOpenSignal}
                model={imageCapabilityModel}
                provider={effectiveImageProvider}
                params={imageParams}
                onChange={changeImageParams}
                references={imageReferences}
                dimensions={imageDimensions}
                issues={imageIssues}
              />
            </PanelSection>
          </>
        )
        const imageRefsSection = (
          <PanelSection
            id="tool-image-refs"
            title="参考素材"
            actions={<button type="button" className="btn btn-secondary btn-sm" onClick={openToolLibrary}><Library size={13} /> 素材库</button>}
          >
            <div className="flex-grow min-h-0">
              <ImageToImage
                uploadedImages={activeImgTab.uploadedImages}
                createPreviewUrl={createReferencePreview}
                onPreview={setReferenceMedia}
                setUploadedImages={value => {
                  setImageSubmitError('')
                  updateImgTab(activeImgTab.id, tab => ({
                    uploadedImages: typeof value === 'function'
                      ? value(Array.isArray(tab.uploadedImages) ? tab.uploadedImages : [])
                      : value,
                  }))
                }}
                maxImages={isSeedream ? 10 : 14}
              />
            </div>
          </PanelSection>
        )
        const imageCostFooter = (() => {
          if (imageCostEstimate.known) {
            const est = imageCostEstimate.estimate
            const pricing = IMAGE_PRICING[est.model]
            const billedRefs = Math.max(0, est.referenceCount - pricing.freeInputImages)
            const refLine = est.referenceCount
              ? `参考图 ${est.referenceCount} 张${pricing.freeInputImages ? `（首张免费，计 ${billedRefs} 张）` : ''}`
              : '无参考图'
            const providerLine = `${pricing.label} · ${isCupsyImage ? 'Cupsy 费率' : 'BytePlus Ark'}`
            const pixelLine = `${est.width}×${est.height} · ${(est.pixels / 1_000_000).toFixed(2)}M 像素`
            const noteLine = `${est.sizeAssumed ? 'Auto 按同分辨率 1:1 估算 · ' : ''}估算，非实际扣费`
            return (
              <CostEstimateFooter
                testId="image-cost-estimate"
                amount={formatUsdEstimate(est)}
                summaryTitle={[providerLine, pixelLine, refLine, noteLine].join('；')}
                details={
                  <div className="pf-cost-detail-list">
                    <div>{providerLine}</div>
                    <div>{pixelLine}</div>
                    <div>{refLine}</div>
                    <div className="pf-cost-detail-muted">{noteLine}</div>
                  </div>
                }
              />
            )
          }
          const reason = imageCostEstimate.reason || '当前参数暂无法估算'
          return (
            <CostEstimateFooter
              testId="image-cost-estimate"
              amount="费用待估"
              tone="warn"
              summaryTitle={`${reason}；未知费用不计作 $0`}
              details={
                <div className="pf-cost-detail-list">
                  <div>{reason}</div>
                  <div className="pf-cost-detail-muted">未知费用不计作 $0</div>
                </div>
              }
            />
          )
        })()

        const imageGenerateActions = docked => (
          <StandaloneGenerateActions
            kind="image"
            label="生成图片"
            docked={docked}
            alert={imageActionAlertNode}
            onGenerate={handleGenerate}
            disabled={!capabilitiesReady || !activeImageOption}
            title={imageActionError || ''}
            providerUnavailable={Boolean(capabilitiesReady && imageSelectionState.unavailableReason)}
            onOpenProviders={() => setShowProviderSettings(true)}
          />
        )

        if (isMobile || isTablet) {
          const imageCostMeta = (() => {
            if (imageCostEstimate.known) {
              const est = imageCostEstimate.estimate
              const pricing = IMAGE_PRICING[est.model]
              const billedRefs = Math.max(0, est.referenceCount - pricing.freeInputImages)
              const refLine = est.referenceCount
                ? `参考图 ${est.referenceCount} 张${pricing.freeInputImages ? `（首张免费，计 ${billedRefs} 张）` : ''}`
                : '无参考图'
              const providerLine = `${pricing.label} · ${isCupsyImage ? 'Cupsy 费率' : 'BytePlus Ark'}`
              const pixelLine = `${est.width}×${est.height} · ${(est.pixels / 1_000_000).toFixed(2)}M 像素`
              const noteLine = `${est.sizeAssumed ? 'Auto 按同分辨率 1:1 估算 · ' : ''}估算，非实际扣费`
              return {
                summaryTitle: [providerLine, pixelLine, refLine, noteLine].join('；'),
                details: (
                  <div className="pf-cost-detail-list">
                    <div>{providerLine}</div>
                    <div>{pixelLine}</div>
                    <div>{refLine}</div>
                    <div className="pf-cost-detail-muted">{noteLine}</div>
                  </div>
                ),
              }
            }
            const reason = imageCostEstimate.reason || '当前参数暂无法估算'
            return {
              summaryTitle: `${reason}；未知费用不计作 $0`,
              details: (
                <div className="pf-cost-detail-list">
                  <div>{reason}</div>
                  <div className="pf-cost-detail-muted">未知费用不计作 $0</div>
                </div>
              ),
            }
          })()
          const imageQuickParams = [
            {
              id: 'provider',
              label: imageModelLabel || activeImageOption?.name || '选择接口',
              primary: true,
              ariaLabel: '切换图片接口与模型',
              onClick: () => openMobileParams('provider'),
            },
            {
              id: 'ratio',
              prefix: '画幅',
              label: imageParams.ratio === 'custom'
                ? `${imageParams.custom_width}×${imageParams.custom_height}`
                : formatRatioShortLabel(imageParams.ratio),
              ariaLabel: '调整图片画幅比例',
              onClick: () => openMobileParams('ratio'),
            },
            ...(imageParams.ratio !== 'custom' && resolutionChoices.length > 0 ? [{
              id: 'resolution',
              label: imageParams.resolution,
              active: true,
              isToggle: resolutionChoices.length > 1,
              ariaLabel: resolutionChoices.length > 1 ? `切换分辨率（当前 ${imageParams.resolution}）` : `分辨率 ${imageParams.resolution}`,
              onClick: () => {
                if (resolutionChoices.length > 1) {
                  const nextRes = nextImageResolution(imageParams.resolution, resolutionChoices)
                  const next = imageSizePatch(effectiveImageProvider, imageParams, { resolution: nextRes }, imageCapabilityModel)
                  imageDimensions.sync(next)
                  changeImageParams(next)
                } else {
                  openMobileParams('resolution')
                }
              },
            }] : []),
          ]
          return (
            <>
              <MobileToolShell
                layout={isTablet ? 'tablet' : 'phone'}
                streamMode="image"
                onReuseTask={handleLoadTask}
                streamRefreshToken={taskGalleryRevision}
                onUseAsReference={useStreamResultAsReference}
                notify={notify}
                activeTab={mobileToolTab}
                onTabChange={setMobileToolTab}
                summary={imageMobileSummary}
                quickParams={imageQuickParams}
                hasParamWarning={Boolean(imageActionError)}
                onOpenParams={openMobileParams}
                refsSection={
                  <MobileImageRefsStrip
                    phone={isMobile}
                    uploadedImages={activeImgTab.uploadedImages}
                    createPreviewUrl={createReferencePreview}
                    onPreview={setReferenceMedia}
                    onOpenLibrary={openToolLibrary}
                    setUploadedImages={value => {
                      setImageSubmitError('')
                      updateImgTab(activeImgTab.id, tab => ({
                        uploadedImages: typeof value === 'function'
                          ? value(Array.isArray(tab.uploadedImages) ? tab.uploadedImages : [])
                          : value,
                      }))
                    }}
                    maxImages={isSeedream ? 10 : 14}
                  />
                }
                promptSection={
                  <TextToImage
                    mobile
                    prompt={activeImgTab.prompt}
                    setPrompt={v => { setImageSubmitError(''); updateImgTab(activeImgTab.id, { prompt: v }) }}
                    mentionItems={promptMentionItems}
                    onMentionSelect={handleStandaloneMentionSelect}
                    filterMentionItems={standaloneMentionFilter}
                    isCharactersOnlyMention={isStandaloneCharactersOnly}
                    onMentionBlur={handleStandaloneMentionBlur}
                    onMentionKeyDown={handleStandaloneMentionKeyDown}
                    onTriggerCharacterMention={() => triggerStandaloneCharacterMention('textarea[aria-label="图片提示词"]', activeImgTab.prompt, v => { setImageSubmitError(''); updateImgTab(activeImgTab.id, { prompt: v }) })}
                    isGenerating={false}
                    onSavePrompt={handleSavePrompt}
                    onOpenPromptLibrary={handleTogglePromptLibrary}
                  />
                }
                promptCountText={`${activeImgTab.prompt.length}`}
                onTriggerCharacterMention={() => triggerStandaloneCharacterMention('textarea[aria-label="图片提示词"]', activeImgTab.prompt, v => { setImageSubmitError(''); updateImgTab(activeImgTab.id, { prompt: v }) })}
                onOpenPromptLibrary={handleTogglePromptLibrary}
                onSavePrompt={handleSavePrompt}
                savePromptDisabled={!activeImgTab.prompt.trim()}
                actionError={imageActionAlertNode}
                providerUnavailable={Boolean(capabilitiesReady && imageSelectionState.unavailableReason)}
                onOpenProviders={() => setShowProviderSettings(true)}
                costAmount={imageCostAmount}
                costTone={imageCostTone}
                generateDisabled={!capabilitiesReady || !activeImageOption}
                generateTitle={imageActionError || ''}
                onGenerate={handleGenerate}
                resultsView={
                  <section className="canvas-pane mobile-results-pane">
                    <div className="canvas-grid" />
                    <TaskGallery
                      key="image"
                      mode="image"
                      compactMobile
                      refreshToken={taskGalleryRevision}
                      onReuseTask={handleLoadTask}
                    />
                  </section>
                }
              />
              <BottomSheet
                open={showParamsSheet}
                onClose={closeMobileParams}
                title="图片参数"
                subtitle={isTablet ? imageSizeSummary : ''}
                height="auto"
                testId="mobile-params-sheet"
                className="mobile-params-sheet pf-panel"
                footer={
                  <MobileParamsSheetFooter
                    testId="image-cost-estimate"
                    amount={imageCostAmount}
                    tone={imageCostTone}
                    summaryTitle={imageCostMeta.summaryTitle}
                    details={imageCostMeta.details}
                    onDone={closeMobileParams}
                  />
                }
              >
                <MobileImageParams
                  compact={isMobile}
                  providerSelectionState={imageSelectionState}
                  capabilitiesReady={capabilitiesReady}
                  onProviderChange={handleImageProviderChange}
                  provider={effectiveImageProvider}
                  model={imageCapabilityModel}
                  params={imageParams}
                  onChange={changeImageParams}
                  references={imageReferences}
                  dimensions={imageDimensions}
                  issues={imageIssues}
                  highlightSection={paramsFocusSection}
                />
              </BottomSheet>
            </>
          )
        }

        return (<>
          {/* 左侧：提示词输入 */}
          <section className="prompt-pane relative z-20">
            {/* 编辑器主体 */}
            <div className="flex-grow flex flex-col min-h-0 relative z-10">
              <TextToImage
                prompt={activeImgTab.prompt} setPrompt={v => { setImageSubmitError(''); updateImgTab(activeImgTab.id, { prompt: v }) }}
                mentionItems={promptMentionItems}
                onMentionSelect={handleStandaloneMentionSelect}
                filterMentionItems={standaloneMentionFilter}
                isCharactersOnlyMention={isStandaloneCharactersOnly}
                onMentionBlur={handleStandaloneMentionBlur}
                onMentionKeyDown={handleStandaloneMentionKeyDown}
                onTriggerCharacterMention={() => triggerStandaloneCharacterMention('textarea[aria-label="图片提示词"]', activeImgTab.prompt, v => { setImageSubmitError(''); updateImgTab(activeImgTab.id, { prompt: v }) })}
                isGenerating={false}
                onSavePrompt={handleSavePrompt}
              />
            </div>

            {/* 执行按钮区：桌面移至右侧参数栏底部 */}
          </section>

          {/* 拖拽手柄 */}
          <div
            onMouseDown={handleDragStart}
            className="workspace-resizer z-20"
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-valuemin={300}
            aria-valuemax={560}
            aria-valuenow={panelWidth}
            aria-label="调整提示词面板宽度"
            onKeyDown={handleResizeKeyDown}
          />

          {/* 中间：生成画布 */}
          <section className="canvas-pane">
            <div className="canvas-grid" />
            <TaskGallery
              key="image"
              mode="image"
              refreshToken={taskGalleryRevision}
              onReuseTask={handleLoadTask}
            />
          </section>

          {/* 右侧：图片参数（桌面固定栏） */}
          <aside key="inspector-image" className="inspector-pane pf-panel">
            <PanelHeader
              className="inspector-header"
              icon={ImageIcon}
              title="图片参数"
              summary={imageSizeSummary}
            />
            <div className="pf-panel-body custom-scrollbar">
              {imageParamsSections}
              {imageRefsSection}
            </div>
            {imageCostFooter}
            {imageGenerateActions(true)}
          </aside>
        </>)
      })() : appMode === 'layer' ? (
        <React.Suspense fallback={<div className="absolute inset-0" role="status" aria-label="正在加载 Layer Studio" />}>
          <LayerStudio notify={notify} />
        </React.Suspense>
      ) : appMode === 'video' ? (() => {
        /* ============ VIDEO MODE ============ */
        const videoSummary = videoOutputSummary({
          ratio: effectiveVideoRatio,
          resolution: effectiveVideoResolution,
          duration: effectiveVideoDuration,
          outputFormat: effectiveVideoOutputFormat,
        })
        const hasVideoFormatSelect = videoAllowedFormats.length > 1
        const hasVideoAdvanced = isSeedance20 || activeVideoProvider === 'ark'
        const videoAdvancedParts = [
          isSeedance20 && activeTab.fast ? '快速' : '',
          activeVideoProvider === 'ark' && activeTab.returnLastFrame ? '返回尾帧' : '',
        ].filter(Boolean)
        const videoAdvancedSummary = videoAdvancedParts.length ? videoAdvancedParts.join(' · ') : '默认'
        const videoAdvancedAutoOpen = Boolean(
          (isSeedance20 && activeTab.fast)
          || (activeVideoProvider === 'ark' && activeTab.returnLastFrame),
        )
        const videoParamError = videoParameterError({
          model: effectiveVideoModel,
          provider: activeVideoProvider,
          resolution: effectiveVideoResolution,
          ratio: effectiveVideoRatio,
          duration: effectiveVideoDuration,
          outputFormat: effectiveVideoOutputFormat,
        })
        const videoEstimate = videoParamError
          ? { known: false, reason: videoParamError }
          : estimateBytePlusVideoCost({
            model: effectiveVideoModel,
            provider: activeVideoProvider,
            resolution: effectiveVideoResolution,
            ratio: effectiveVideoRatio,
            duration: effectiveVideoDuration,
            fast: isSeedance20 && activeTab.fast,
            referenceVideos: activeTab.mode === 'reference' ? activeTab.refVideos : [],
          })
        const videoEstimateKnown = videoEstimate.known !== false
        const videoCostAmount = videoEstimateKnown ? formatUsdEstimate(videoEstimate) : '费用未知'
        const outputDuration = videoEstimateKnown
          ? (videoEstimate.minimumOutputSeconds === videoEstimate.maximumOutputSeconds
            ? `${videoEstimate.minimumOutputSeconds}s`
            : `${videoEstimate.minimumOutputSeconds}~${videoEstimate.maximumOutputSeconds}s`)
          : ''
        const inputVideo = videoEstimateKnown && !isKling
          ? (videoEstimate.hasVideo
            ? `参考视频 ${videoEstimate.inputVideoSeconds.toFixed(1).replace(/\.0$/, '')}s${videoEstimate.inputDurationAssumed ? '（含 5s 默认值）' : ''}`
            : '无参考视频')
          : ''
        const videoModelRateLine = isKling ? 'Kling 4.5 Preview · Kling 官方价目' : activeVideoProvider === 'cupsy'
          ? effectiveVideoModel === SEEDANCE_25_MODERATED ? 'Seedance 2.5 · Cupsy 加强审核' : `${videoModelLabel(effectiveVideoModel)} · Cupsy 费率`
          : !isSeedance20 ? `Seedance 2.5 · BytePlus${videoEstimateKnown && videoEstimate.promotionActive ? ' 限时按 72% 计费' : ''}`
            : activeTab.fast ? 'Seedance 2.0 Fast' : 'Seedance 2.0'
        const videoSizeLine = videoEstimateKnown
          ? isKling ? `${effectiveVideoResolution} · ${outputDuration} · 声音随视频生成` : `${videoEstimate.width}×${videoEstimate.height} · ${outputDuration} · ${videoEstimate.fps}fps`
          : (videoParamError || '当前分辨率暂无价格资料，暂不估价；不代表免费')
        const videoTokenLine = videoEstimateKnown
          ? `${isKling ? '' : '≈'}${videoEstimateBasis(videoEstimate)}${videoEstimate.ratioAssumed ? ' · Adaptive 按 16:9' : ''} · 估算，非实际扣费`
          : '估算不可用，不代表免费'
        const videoRefCount = activeTab.mode === 'keyframe'
          ? Number(Boolean(activeTab.firstFrame)) + Number(Boolean(activeTab.lastFrame))
          : activeTab.refImages.length + activeTab.refVideos.length + activeTab.refAudios.length
        const videoMobileSummary = buildVideoMobileSummary({
          providerName: activeVideoOption?.name || '',
          model: effectiveVideoModel,
          mode: activeTab.mode,
          ratio: effectiveVideoRatio,
          resolution: effectiveVideoResolution,
          duration: effectiveVideoDuration,
          taskType: effectiveVideoTaskType,
          isCupsy: activeVideoProvider === 'cupsy',
          refCount: videoRefCount,
        })
        const videoGuardrailNode = videoGuardrail ? (
          <div
            className={`pf-video-guardrail ${videoGuardrail.required ? 'is-required' : ''}`}
            role="status"
            data-testid="video-adaptive-guardrail"
            data-severity={videoGuardrail.required ? 'required' : 'advisory'}
            data-reason={videoGuardrail.reason}
          >
            <div className="pf-video-guardrail-head">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>{videoGuardrail.message}</span>
            </div>
            <div className="pf-video-guardrail-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                data-testid="video-switch-adaptive"
                onClick={() => updateTab(activeTab.id, videoGuardrail?.patch || { ratio: 'adaptive' })}
              >
                {videoGuardrail.actionLabel}
              </button>
            </div>
          </div>
        ) : null
        const videoActionAlertNode = capabilitiesReady && videoSelectionState.unavailableReason ? (
          <div role="alert" data-testid="video-provider-action-alert" className="mb-2 text-xs text-danger leading-5">
            {videoSelectionState.unavailableReason}
          </div>
        ) : null
        const videoParamsSections = (
          <>
            <PanelSection id="tool-video-provider" title="生成设置">
              <div className="pf-fields">
                <PanelField label="接口" prefix={<Plug size={14} />}>
                  <select
                    aria-label="视频端点"
                    value={videoSelectionState.selectValue}
                    disabled={!capabilitiesReady || (!videoSelectionState.options.length && !videoSelectionState.staleOptionLabel)}
                    onChange={event => handleVideoProviderChange(event.target.value)}
                  >
                    {!capabilitiesReady && <option value="">读取中…</option>}
                    {capabilitiesReady && videoSelectionState.staleOptionLabel && (
                      <option value={videoSelectionState.selectValue} disabled>
                        {videoSelectionState.staleOptionLabel}
                      </option>
                    )}
                    {capabilitiesReady && !videoSelectionState.options.length && !videoSelectionState.staleOptionLabel && (
                      <option value="">暂无可用接口</option>
                    )}
                    {videoSelectionState.options.map(option => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </PanelField>
                {capabilitiesReady && videoSelectionState.unavailableReason && (
                  <div role="alert" data-testid="video-provider-alert" className="pf-alert">
                    {videoSelectionState.unavailableReason}
                  </div>
                )}
                <PanelField label="模型" prefix={<Cpu size={14} />}>
                  <select
                    aria-label="视频模型"
                    value={effectiveVideoModel}
                    title={videoModelLabel(effectiveVideoModel)}
                    onChange={e => handleVideoModelChange(e.target.value)}
                  >
                    {videoModelOptions(activeVideoProvider).map(({ value, label }) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </PanelField>
                <PanelField label="模式" note={isKling ? KLING_NOTE : null}>
                  <select
                    aria-label="视频生成模式"
                    value={activeTab.mode}
                    onChange={e => {
                      const mode = e.target.value
                      updateTab(activeTab.id, tab => ({
                        mode,
                        ...(!isSeedance20 && mode === 'keyframe' && (tab.firstFrame || tab.lastFrame)
                          ? { ratio: 'adaptive' }
                          : {}),
                      }))
                    }}
                  >
                    {!isKling && <option value="reference">全能参考</option>}
                    <option value="keyframe">首尾帧</option>
                  </select>
                </PanelField>
              </div>
            </PanelSection>

            <PanelSection id="tool-video-output" title="输出参数" summary={videoSummary}>
              <div className="pf-fields">
                <PanelField label="画幅" prefix={<RatioGlyph value={effectiveVideoRatio} />}>
                  <select
                    aria-label="视频画幅"
                    value={effectiveVideoRatio}
                    disabled={videoRatioLocked}
                    title={videoRatioLocked ? `${videoModelLabel(effectiveVideoModel)} 首尾帧模式自动保持首帧比例` : '视频画幅'}
                    onChange={e => updateTab(activeTab.id, { ratio: e.target.value })}
                  >
                    {VIDEO_RATIOS.map(r => (
                      <option key={r} value={r}>{videoRatioLabel(r)}</option>
                    ))}
                  </select>
                </PanelField>
                {videoGuardrailNode}
                <PanelField label="分辨率">
                  <select
                    aria-label="视频分辨率"
                    value={effectiveVideoResolution}
                    onChange={e => updateTab(activeTab.id, { resolution: e.target.value })}
                  >
                    {videoResolutionChoices.map(resolution => (
                      <option key={resolution} value={resolution}>{videoResolutionLabel(resolution)}</option>
                    ))}
                  </select>
                </PanelField>
                <PanelField label="时长" prefix={<Clock3 size={14} />}>
                  <select
                    aria-label="视频时长"
                    value={effectiveVideoDuration}
                    title={!isSeedance20 && activeTab.mode === 'reference' && hasReadyReferenceVideo
                      ? '参考生视频可指定 4–30 秒；视频编辑必须选择 Auto'
                      : '视频时长'}
                    onChange={e => updateTab(activeTab.id, { duration: Number(e.target.value) })}
                  >
                    {videoDurationOptions.map(d => (
                      <option key={d} value={d}>{d}s</option>
                    ))}
                    <option value={VIDEO_AUTO_DURATION}>
                      {activeVideoProvider === 'cupsy'
                        ? 'Auto'
                        : !isSeedance20 && activeTab.mode === 'reference' && hasReadyReferenceVideo
                          ? 'Auto · 编辑跟随输入'
                          : 'Auto'}
                    </option>
                  </select>
                </PanelField>
                {hasVideoFormatSelect && (
                  <PanelField label="格式">
                    <select
                      aria-label="视频输出格式"
                      value={effectiveVideoOutputFormat}
                      onChange={e => updateTab(activeTab.id, { outputFormat: e.target.value })}
                    >
                      {videoAllowedFormats.map(fmt => (
                        <option key={fmt} value={fmt}>{videoOutputFormatLabel(fmt)}</option>
                      ))}
                    </select>
                  </PanelField>
                )}
                {activeVideoProvider === 'cupsy' && (
                  <PanelField label="任务类型">
                    <select
                      aria-label="任务类型"
                      disabled={activeTab.mode === 'keyframe'}
                      title={activeTab.mode === 'keyframe' ? '仅全能参考模式使用任务类型' : '选择生成任务类型'}
                      value={effectiveVideoTaskType}
                      onChange={e => {
                        const nextType = normalizeVideoTaskType(e.target.value)
                        updateTab(activeTab.id, {
                          omniReferenceTaskType: nextType,
                          ...videoTaskTypeChangePatch(effectiveVideoModel, nextType),
                        })
                      }}
                    >
                      <option value="auto">自动</option>
                      <option value="reference">参考生成</option>
                      <option value="edit">视频编辑</option>
                      <option value="extend">视频延长</option>
                    </select>
                  </PanelField>
                )}
                {!isKling && <PanelToggle
                  label="输出音频"
                  checked={activeTab.audio}
                  onChange={audio => updateTab(activeTab.id, { audio })}
                />}
                {isSeedance26 && (
                  <PanelToggle label="视频水印" checked={Boolean(activeTab.watermark)}
                    onChange={watermark => updateTab(activeTab.id, { watermark })} />
                )}
                {hasVideoAdvanced && (
                  <CollapsibleAdvanced
                    storageKey={VIDEO_TOOL_ADVANCED_KEY}
                    summary={videoAdvancedSummary}
                    autoOpen={videoAdvancedAutoOpen}
                  >
                    {isSeedance20 && (
                      <PanelToggle
                        label="快速模式"
                        hint={!activeVideoFastAvailable ? '未配置' : null}
                        title={activeVideoFastAvailable ? '快速模式仅支持 480p、720p' : '需要配置 Ark Fast endpoint ID'}
                        checked={activeTab.fast}
                        disabled={!activeVideoFastAvailable}
                        onChange={fast => updateTab(activeTab.id, { fast })}
                      />
                    )}
                    {activeVideoProvider === 'ark' && (
                      <PanelToggle
                        label="返回尾帧"
                        checked={activeTab.returnLastFrame}
                        onChange={returnLastFrame => updateTab(activeTab.id, { returnLastFrame })}
                      />
                    )}
                  </CollapsibleAdvanced>
                )}
              </div>
            </PanelSection>
          </>
        )
        const videoRefsSection = (
          <PanelSection
            id="tool-video-refs"
            title={activeTab.mode === 'keyframe' ? '关键帧' : '参考素材'}
            actions={
              <button type="button" className="btn btn-secondary btn-sm" onClick={openToolLibrary}>
                <Library size={13} /> 素材库
              </button>
            }
          >
            {activeTab.mode === 'keyframe' ? (
              <div className="flex-grow flex gap-3">
                <div
                  className="video-material-drop-zone flex w-[120px] flex-col"
                  data-testid="video-first-frame-drop-zone"
                  data-dragging="false"
                  {...videoDropZoneHandlers(files => setVideoKeyframeFile(activeTab.id, 'firstFrame', files))}
                >
                  <span className="mb-1.5 text-xs text-fg-2">首帧</span>
                  {activeTab.firstFrame ? (
                    <div className="w-[120px] h-[120px] relative group rounded overflow-hidden border border-line">
                      <button
                        type="button"
                        aria-label="打开首帧全图"
                        title="查看全图"
                        onClick={() => setReferenceMedia({ type: 'image', src: activeTab.firstFrame.preview, name: activeTab.firstFrame.file?.name || '首帧' })}
                        className="absolute inset-0 cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                      >
                        <img src={activeTab.firstFrame.thumbnail || activeTab.firstFrame.preview} className="w-full h-full object-cover" alt="首帧" />
                        <Maximize2 size={13} className="absolute bottom-1 left-1 text-fg-1 opacity-0 drop-shadow transition-opacity group-hover:opacity-100" />
                      </button>
                      <button type="button" aria-label="删除首帧" title="删除首帧" onClick={() => updateTab(activeTab.id, { firstFrame: null })}
                        className="ref-delete-btn absolute right-1 top-1 z-10 rounded bg-black/75 p-1 text-fg-1 transition-colors hover:bg-danger">
                        <X size={10} />
                      </button>
                    </div>
                  ) : (
                    <label className="flex h-[120px] w-[120px] cursor-pointer flex-col items-center justify-center gap-2 rounded border border-dashed border-line text-xs text-fg-2 transition-colors hover:border-accent hover:bg-accent/5 hover:text-accent">
                      <Plus size={16} /> 添加
                      <input aria-label="上传首帧" type="file" accept="image/*" className="hidden" onChange={event => {
                        setVideoKeyframeFile(activeTab.id, 'firstFrame', event.target.files)
                        event.target.value = ''
                      }} />
                    </label>
                  )}
                </div>
                <div
                  className="video-material-drop-zone flex w-[120px] flex-col"
                  data-testid="video-last-frame-drop-zone"
                  data-dragging="false"
                  {...videoDropZoneHandlers(files => setVideoKeyframeFile(activeTab.id, 'lastFrame', files))}
                >
                  <span className="mb-1.5 text-xs text-fg-2">尾帧</span>
                  {activeTab.lastFrame ? (
                    <div className="w-[120px] h-[120px] relative group rounded overflow-hidden border border-line">
                      <button
                        type="button"
                        aria-label="打开尾帧全图"
                        title="查看全图"
                        onClick={() => setReferenceMedia({ type: 'image', src: activeTab.lastFrame.preview, name: activeTab.lastFrame.file?.name || '尾帧' })}
                        className="absolute inset-0 cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                      >
                        <img src={activeTab.lastFrame.thumbnail || activeTab.lastFrame.preview} className="w-full h-full object-cover" alt="尾帧" />
                        <Maximize2 size={13} className="absolute bottom-1 left-1 text-fg-1 opacity-0 drop-shadow transition-opacity group-hover:opacity-100" />
                      </button>
                      <button type="button" aria-label="删除尾帧" title="删除尾帧" onClick={() => updateTab(activeTab.id, { lastFrame: null })}
                        className="ref-delete-btn absolute right-1 top-1 z-10 rounded bg-black/75 p-1 text-fg-1 transition-colors hover:bg-danger">
                        <X size={10} />
                      </button>
                    </div>
                  ) : (
                    <label className="flex h-[120px] w-[120px] cursor-pointer flex-col items-center justify-center gap-2 rounded border border-dashed border-line text-xs text-fg-2 transition-colors hover:border-accent hover:bg-accent/5 hover:text-accent">
                      <Plus size={16} /> 添加
                      <input aria-label="上传尾帧" type="file" accept="image/*" className="hidden" onChange={event => {
                        setVideoKeyframeFile(activeTab.id, 'lastFrame', event.target.files)
                        event.target.value = ''
                      }} />
                    </label>
                  )}
                </div>
              </div>
            ) : (
              <div className="video-omni-refs-grid grid flex-grow grid-cols-3 gap-2">
                {/* Reference images */}
                <div
                  className="video-material-drop-zone flex min-w-0 flex-col"
                  data-testid="video-reference-images-drop-zone"
                  data-dragging="false"
                  {...videoDropZoneHandlers(files => addVideoReferenceImages(activeTab.id, files))}
                >
                  <span className="mb-1.5 truncate text-xs text-fg-2" title={`图片（最多 ${videoCapabilities.maxRefImages} 个）`}>图片 · {videoCapabilities.maxRefImages}</span>
                  <div className="flex-grow flex gap-1.5 flex-wrap items-start">
                    {activeTab.refImages.map((img, i) => (
                      <SortableReferenceItem
                        key={i}
                        listId="video-reference-images"
                        index={i}
                        itemCount={activeTab.refImages.length}
                        label="视频参考图片"
                        onMove={(fromIndex, toIndex) => moveVideoReference(activeTab.id, 'refImages', fromIndex, toIndex)}
                        testId={`video-reference-image-item-${i}`}
                        className="group h-14 w-14 shrink-0 overflow-hidden rounded border border-line"
                      >
                        <button
                          type="button"
                          aria-label={`打开视频参考图片 ${i + 1}`}
                          title="查看全图"
                          onClick={() => setReferenceMedia({ type: 'image', src: img.preview, name: img.name || `参考图片 ${i + 1}` })}
                          className="absolute inset-0 cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                        >
                          <img src={img.thumbnail || img.preview} className="w-full h-full object-cover" alt={`视频参考图片 ${i + 1}`} />
                          <Maximize2 size={10} className="absolute bottom-1 left-1 text-fg-1 opacity-0 drop-shadow transition-opacity group-hover:opacity-100" />
                        </button>
                        <button type="button" aria-label={`删除参考图片 ${i + 1}`} title="删除" onClick={() => updateTab(activeTab.id, { refImages: activeTab.refImages.filter((_, j) => j !== i) })}
                          className="ref-delete-btn absolute right-0.5 top-0.5 z-10 rounded bg-black/75 p-0.5 text-fg-1 transition-colors hover:bg-danger">
                          <X size={8} />
                        </button>
                      </SortableReferenceItem>
                    ))}
                    {activeTab.refImages.length < videoCapabilities.maxRefImages && (
                      <label className="w-14 h-14 shrink-0 border border-dashed border-line rounded flex items-center justify-center text-fg-2 hover:text-accent hover:border-accent transition-colors cursor-pointer text-xs font-mono">
                        <Plus size={14} />
                        <input aria-label="上传参考图片" type="file" accept="image/*" multiple className="hidden" onChange={event => {
                          addVideoReferenceImages(activeTab.id, event.target.files)
                          event.target.value = ''
                        }} />
                      </label>
                    )}
                  </div>
                </div>
                {/* Reference videos */}
                <div
                  className="video-material-drop-zone flex min-w-0 flex-col"
                  data-testid="video-reference-videos-drop-zone"
                  data-dragging="false"
                  {...videoDropZoneHandlers(files => addVideoReferenceVideos(activeTab.id, files))}
                >
                  <span className="mb-1.5 truncate text-xs text-fg-2" title={`视频（最多 ${videoCapabilities.maxRefVideos} 个）`}>视频 · {videoCapabilities.maxRefVideos}</span>
                  <div className="flex-grow flex gap-1.5 flex-wrap items-start">
                    {activeTab.refVideos.map((vid, i) => (
                      <SortableReferenceItem
                        key={vid.uid || i}
                        listId="video-reference-videos"
                        index={i}
                        itemCount={activeTab.refVideos.length}
                        label="参考视频"
                        onMove={(fromIndex, toIndex) => moveVideoReference(activeTab.id, 'refVideos', fromIndex, toIndex)}
                        testId={`video-reference-video-item-${i}`}
                        className="group flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded border border-line bg-surface-1"
                      >
                        <button
                          type="button"
                          disabled={vid.uploading || !vid.url}
                          aria-label={`播放参考视频 ${i + 1}`}
                          title={vid.uploading ? '视频上传中' : '播放视频'}
                          onClick={() => setReferenceMedia({ type: 'video', src: vid.url, name: vid.name || `参考视频 ${i + 1}` })}
                          className="absolute inset-0 flex items-center justify-center outline-none enabled:cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-default"
                        >
                          {vid.uploading ? (
                            <div className="absolute inset-0 flex items-center justify-center">
                              <div className="w-10 h-1 bg-surface-4 rounded overflow-hidden">
                                <div className="h-full bg-accent transition-all" style={{ width: `${vid.progress || 0}%` }}></div>
                              </div>
                            </div>
                          ) : vid.thumbnail ? (
                            <img src={vid.thumbnail} className="w-full h-full object-cover" alt={`参考视频 ${i + 1}`} />
                          ) : (
                            <Film size={14} className="text-accent" />
                          )}
                          <span className="absolute bottom-0.5 w-full truncate text-center font-mono text-[11px] text-fg-2">{vid.name?.slice(0, 6)}</span>
                        </button>
                        <button type="button" aria-label={`删除参考视频 ${i + 1}`} title="删除" onClick={() => {
                          if (vid.url && !vid.cupsyAssetId && vid.url.includes('/api/upload_video/')) {
                            axios.delete('/api/upload_video', { data: { url: vid.url } }).catch(() => {})
                          }
                          updateTab(activeTab.id, { refVideos: activeTab.refVideos.filter((_, j) => j !== i) })
                        }}
                          className="ref-delete-btn absolute right-0.5 top-0.5 z-10 rounded bg-black/75 p-0.5 text-fg-1 transition-colors hover:bg-danger">
                          <X size={8} />
                        </button>
                      </SortableReferenceItem>
                    ))}
                    {activeTab.refVideos.length < videoCapabilities.maxRefVideos && (
                      <label className="w-14 h-14 shrink-0 border border-dashed border-line rounded flex items-center justify-center text-fg-2 hover:text-accent hover:border-accent transition-colors cursor-pointer text-xs font-mono">
                        <Plus size={14} />
                        <input aria-label="上传参考视频" type="file" accept="video/mp4,video/quicktime" multiple className="hidden" onChange={event => {
                          addVideoReferenceVideos(activeTab.id, event.target.files)
                          event.target.value = ''
                        }} />
                      </label>
                    )}
                  </div>
                </div>
                {/* Reference audio */}
                <div
                  className="video-material-drop-zone flex min-w-0 flex-col"
                  data-testid="video-reference-audios-drop-zone"
                  data-dragging="false"
                  {...videoDropZoneHandlers(files => addVideoReferenceAudios(activeTab.id, files))}
                >
                  <span className="mb-1.5 truncate text-xs text-fg-2" title={`音频（最多 ${videoCapabilities.maxRefAudios} 个）`}>音频 · {videoCapabilities.maxRefAudios}</span>
                  <div className="flex-grow flex gap-1.5 flex-wrap items-start">
                    {activeTab.refAudios.map((aud, i) => (
                      <SortableReferenceItem
                        key={i}
                        listId="video-reference-audios"
                        index={i}
                        itemCount={activeTab.refAudios.length}
                        label="参考音频"
                        onMove={(fromIndex, toIndex) => moveVideoReference(activeTab.id, 'refAudios', fromIndex, toIndex)}
                        testId={`video-reference-audio-item-${i}`}
                        className="group flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded border border-line bg-surface-1"
                      >
                        <button
                          type="button"
                          aria-label={`播放参考音频 ${i + 1}`}
                          title="播放音频"
                          onClick={() => setReferenceMedia({
                            type: 'audio',
                            src: aud.preview || aud.url,
                            file: aud.file,
                            name: aud.file?.name || aud.name || `参考音频 ${i + 1}`,
                          })}
                          className="absolute inset-0 flex cursor-pointer items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-fg-2"
                        >
                          <AudioLines size={15} className="text-fg-2" />
                          <span className="absolute bottom-0.5 w-full truncate text-center font-mono text-[11px] text-fg-2">{(aud.file?.name || aud.name || 'audio').slice(0, 6)}</span>
                        </button>
                        <button type="button" aria-label={`删除参考音频 ${i + 1}`} title="删除" onClick={() => updateTab(activeTab.id, { refAudios: activeTab.refAudios.filter((_, j) => j !== i) })}
                          className="ref-delete-btn absolute right-0.5 top-0.5 z-10 rounded bg-black/75 p-0.5 text-fg-1 transition-colors hover:bg-danger">
                          <X size={8} />
                        </button>
                      </SortableReferenceItem>
                    ))}
                    {activeTab.refAudios.length < videoCapabilities.maxRefAudios && (
                      <label className="w-14 h-14 shrink-0 border border-dashed border-line rounded flex items-center justify-center text-fg-2 hover:text-accent hover:border-accent transition-colors cursor-pointer text-xs font-mono">
                        <Plus size={14} />
                        <input aria-label="上传参考音频" type="file" accept="audio/wav,audio/mp3,audio/mpeg" multiple className="hidden" onChange={event => {
                          addVideoReferenceAudios(activeTab.id, event.target.files)
                          event.target.value = ''
                        }} />
                      </label>
                    )}
                  </div>
                </div>
              </div>
            )}
          </PanelSection>
        )
        const videoGenerateActions = docked => (
          <StandaloneGenerateActions
            kind="video"
            label="生成视频"
            docked={docked}
            alert={videoActionAlertNode}
            onGenerate={handleVideoGenerate}
            disabled={!capabilitiesReady || !activeVideoOption}
            title={videoSelectionState.unavailableReason || ''}
            providerUnavailable={Boolean(capabilitiesReady && videoSelectionState.unavailableReason)}
            onOpenProviders={() => setShowProviderSettings(true)}
          />
        )
        const videoCostFooter = (
          <CostEstimateFooter
            testId="video-cost-estimate"
            amount={videoCostAmount}
            tone={videoEstimateKnown ? 'default' : 'muted'}
            summaryTitle={[videoModelRateLine, videoSizeLine, inputVideo, videoTokenLine].filter(Boolean).join('；')}
            details={
              <div className="pf-cost-detail-list">
                <div>{videoModelRateLine}</div>
                <div>{videoSizeLine}</div>
                {inputVideo && <div>{inputVideo}</div>}
                <div className="pf-cost-detail-muted">{videoTokenLine}</div>
              </div>
            }
          />
        )

        if (isMobile || isTablet) {
          const handleMobileVideoModeChange = mode => {
            updateTab(activeTab.id, tab => ({
              mode,
              ...(!isSeedance20 && mode === 'keyframe' && (tab.firstFrame || tab.lastFrame)
                ? { ratio: 'adaptive' }
                : {}),
            }))
          }
          const handleMobileVideoTaskTypeChange = type => {
            const nextType = normalizeVideoTaskType(type)
            updateTab(activeTab.id, {
              omniReferenceTaskType: nextType,
              ...videoTaskTypeChangePatch(effectiveVideoModel, nextType),
            })
          }
          const videoQuickParams = [
            {
              id: 'model',
              label: formatVideoModelShortName(effectiveVideoModel),
              primary: true,
              ariaLabel: '切换视频接口与模型',
              onClick: () => openMobileParams('model'),
            },
            {
              id: 'ratio',
              label: formatRatioShortLabel(effectiveVideoRatio),
              ariaLabel: '调整视频画幅',
              onClick: () => openMobileParams('ratio'),
            },
            {
              id: 'duration',
              label: effectiveVideoDuration === VIDEO_AUTO_DURATION ? '自动时长' : `${effectiveVideoDuration}s`,
              ariaLabel: '调整视频时长',
              onClick: () => openMobileParams('duration'),
            },
            {
              id: 'resolution',
              label: videoResolutionLabel(effectiveVideoResolution),
              ariaLabel: '调整视频分辨率',
              onClick: () => openMobileParams('resolution'),
            },
            ...(hasVideoFormatSelect ? [{
              id: 'format',
              label: videoOutputFormatLabel(effectiveVideoOutputFormat),
              ariaLabel: '调整视频输出格式',
              onClick: () => openMobileParams('format'),
            }] : []),
            {
              id: 'audio',
              label: activeTab.audio ? '音频开' : '静音',
              icon: activeTab.audio ? <Volume2 size={13} /> : <VolumeX size={13} />,
              active: Boolean(activeTab.audio),
              isToggle: true,
              ariaLabel: activeTab.audio ? '关闭视频输出音频' : '开启视频输出音频',
              onClick: () => updateTab(activeTab.id, { audio: !activeTab.audio }),
            },
          ]
          return (
            <>
              <MobileToolShell
                layout={isTablet ? 'tablet' : 'phone'}
                streamMode="video"
                onReuseTask={handleLoadTask}
                streamRefreshToken={taskGalleryRevision}
                onUseAsReference={useStreamResultAsReference}
                notify={notify}
                activeTab={mobileToolTab}
                onTabChange={setMobileToolTab}
                summary={videoMobileSummary}
                quickParams={videoQuickParams}
                hasParamWarning={Boolean((capabilitiesReady && videoSelectionState.unavailableReason) || videoGuardrail)}
                onOpenParams={openMobileParams}
                inlineBanner={!showParamsSheet ? videoGuardrailNode : null}
                refsSection={
                  <MobileVideoRefsStrip
                    phone={isMobile}
                    mode={activeTab.mode}
                    onModeChange={handleMobileVideoModeChange}
                    isCupsy={activeVideoProvider === 'cupsy'}
                    keyframeOnly={isKling}
                    taskType={effectiveVideoTaskType}
                    onTaskTypeChange={handleMobileVideoTaskTypeChange}
                    firstFrame={activeTab.firstFrame}
                    lastFrame={activeTab.lastFrame}
                    onSetKeyframe={(field, files) => setVideoKeyframeFile(activeTab.id, field, files)}
                    onClearKeyframe={field => updateTab(activeTab.id, { [field]: null })}
                    onSwapKeyframes={() => updateTab(activeTab.id, tab => ({
                      firstFrame: tab.lastFrame || null,
                      lastFrame: tab.firstFrame || null,
                    }))}
                    refImages={activeTab.refImages}
                    refVideos={activeTab.refVideos}
                    refAudios={activeTab.refAudios}
                    maxRefImages={videoCapabilities.maxRefImages}
                    maxRefVideos={videoCapabilities.maxRefVideos}
                    maxRefAudios={videoCapabilities.maxRefAudios}
                    onAddRefImages={files => addVideoReferenceImages(activeTab.id, files)}
                    onRemoveRefImage={index => updateTab(activeTab.id, { refImages: activeTab.refImages.filter((_, j) => j !== index) })}
                    onMoveRefImage={(fromIndex, toIndex) => moveVideoReference(activeTab.id, 'refImages', fromIndex, toIndex)}
                    onAddRefVideos={files => addVideoReferenceVideos(activeTab.id, files)}
                    onRemoveRefVideo={(index, vid) => {
                      if (vid?.url && !vid.cupsyAssetId && vid.url.includes('/api/upload_video/')) {
                        axios.delete('/api/upload_video', { data: { url: vid.url } }).catch(() => {})
                      }
                      updateTab(activeTab.id, { refVideos: activeTab.refVideos.filter((_, j) => j !== index) })
                    }}
                    onMoveRefVideo={(fromIndex, toIndex) => moveVideoReference(activeTab.id, 'refVideos', fromIndex, toIndex)}
                    onAddRefAudios={files => addVideoReferenceAudios(activeTab.id, files)}
                    onRemoveRefAudio={index => updateTab(activeTab.id, { refAudios: activeTab.refAudios.filter((_, j) => j !== index) })}
                    onMoveRefAudio={(fromIndex, toIndex) => moveVideoReference(activeTab.id, 'refAudios', fromIndex, toIndex)}
                    onPreview={setReferenceMedia}
                    onOpenLibrary={openToolLibrary}
                  />
                }
                promptSection={
                  <div className="mobile-tool-card mobile-tool-prompt-card" data-testid="mobile-prompt-card">
                    <div className="mobile-prompt-head">
                      <div className="mobile-prompt-head-left">
                        <span className="mobile-prompt-title">视频提示词</span>
                        <span className="mobile-prompt-count">{activeTab.prompt.length}</span>
                      </div>
                      <div className="mobile-prompt-head-actions">
                        <button
                          type="button"
                          data-testid="tool-mention-character"
                          aria-label="@角色卡"
                          title="插入角色卡"
                          onMouseDown={event => event.preventDefault()}
                          onClick={() => triggerStandaloneCharacterMention('textarea[aria-label="视频提示词"]', activeTab.prompt, prompt => updateTab(activeTab.id, { prompt }))}
                          className="mobile-prompt-quick-btn"
                        >
                          <AtSign size={13} aria-hidden="true" />
                          <span>角色卡</span>
                        </button>
                        <button
                          type="button"
                          aria-label="打开提示词库"
                          onClick={handleTogglePromptLibrary}
                          className="mobile-prompt-quick-btn"
                        >
                          <Library size={13} aria-hidden="true" />
                          <span>词库</span>
                        </button>
                        <button
                          type="button"
                          aria-label="保存到提示词库"
                          title="保存到提示词库"
                          onClick={handleSavePrompt}
                          disabled={!activeTab.prompt.trim()}
                          className="mobile-prompt-quick-btn"
                        >
                          <Save size={13} aria-hidden="true" />
                          <span>保存</span>
                        </button>
                      </div>
                    </div>
                    <PromptMentionTextarea
                      aria-label="视频提示词"
                      value={activeTab.prompt}
                      onValueChange={prompt => updateTab(activeTab.id, { prompt })}
                      mentionItems={promptMentionItems}
                      onMentionSelect={handleStandaloneMentionSelect}
                      filterMentionItems={standaloneMentionFilter}
                      isCharactersOnlyMention={isStandaloneCharactersOnly}
                      onBlur={handleStandaloneMentionBlur}
                      onKeyDown={handleStandaloneMentionKeyDown}
                      wrapperClassName="mobile-prompt-editor-wrap"
                      className="mobile-prompt-textarea"
                      spellCheck="true"
                      placeholder="描述画面、动作和镜头变化…"
                    />
                  </div>
                }
                promptCountText={`${activeTab.prompt.length}`}
                onTriggerCharacterMention={() => triggerStandaloneCharacterMention('textarea[aria-label="视频提示词"]', activeTab.prompt, prompt => updateTab(activeTab.id, { prompt }))}
                onOpenPromptLibrary={handleTogglePromptLibrary}
                onSavePrompt={handleSavePrompt}
                savePromptDisabled={!activeTab.prompt.trim()}
                actionError={videoActionAlertNode}
                providerUnavailable={Boolean(capabilitiesReady && videoSelectionState.unavailableReason)}
                onOpenProviders={() => setShowProviderSettings(true)}
                costAmount={videoCostAmount}
                costTone={videoEstimateKnown ? 'default' : 'muted'}
                generateDisabled={!capabilitiesReady || !activeVideoOption}
                generateTitle={videoSelectionState.unavailableReason || ''}
                onGenerate={handleVideoGenerate}
                resultsView={
                  <section className="canvas-pane mobile-results-pane">
                    <div className="canvas-grid" />
                    <TaskGallery
                      key="video"
                      mode="video"
                      compactMobile
                      refreshToken={taskGalleryRevision}
                      onReuseTask={handleLoadTask}
                    />
                  </section>
                }
              />
              <BottomSheet
                open={showParamsSheet}
                onClose={closeMobileParams}
                title="视频参数"
                subtitle={isTablet ? videoSummary : ''}
                height="auto"
                testId="mobile-params-sheet"
                className="mobile-params-sheet pf-panel"
                footer={
                  <MobileParamsSheetFooter
                    testId="video-cost-estimate"
                    amount={videoCostAmount}
                    tone={videoEstimateKnown ? 'default' : 'muted'}
                    summaryTitle={[videoModelRateLine, videoSizeLine, inputVideo, videoTokenLine].filter(Boolean).join('；')}
                    details={
                      <div className="pf-cost-detail-list">
                        <div>{videoModelRateLine}</div>
                        <div>{videoSizeLine}</div>
                        {inputVideo && <div>{inputVideo}</div>}
                        <div className="pf-cost-detail-muted">{videoTokenLine}</div>
                      </div>
                    }
                    onDone={closeMobileParams}
                  />
                }
              >
                <MobileVideoParams
                  compact={isMobile}
                  providerSelectionState={videoSelectionState}
                  capabilitiesReady={capabilitiesReady}
                  onProviderChange={handleVideoProviderChange}
                  provider={activeVideoProvider}
                  model={effectiveVideoModel}
                  onModelChange={handleVideoModelChange}
                  mode={activeTab.mode}
                  onModeChange={handleMobileVideoModeChange}
                  ratio={effectiveVideoRatio}
                  ratioLocked={videoRatioLocked}
                  onRatioChange={ratio => updateTab(activeTab.id, { ratio })}
                  resolution={effectiveVideoResolution}
                  onResolutionChange={resolution => updateTab(activeTab.id, { resolution })}
                  duration={effectiveVideoDuration}
                  onDurationChange={duration => updateTab(activeTab.id, { duration: Number(duration) })}
                  taskType={effectiveVideoTaskType}
                  onTaskTypeChange={handleMobileVideoTaskTypeChange}
                  audio={activeTab.audio}
                  onAudioChange={audio => updateTab(activeTab.id, { audio })}
                  fast={activeTab.fast}
                  fastAvailable={activeVideoFastAvailable}
                  onFastChange={fast => updateTab(activeTab.id, { fast })}
                  outputFormat={effectiveVideoOutputFormat}
                  onOutputFormatChange={outputFormat => updateTab(activeTab.id, { outputFormat })}
                  watermark={Boolean(activeTab.watermark)}
                  onWatermarkChange={watermark => updateTab(activeTab.id, { watermark })}
                  returnLastFrame={activeTab.returnLastFrame}
                  onReturnLastFrameChange={returnLastFrame => updateTab(activeTab.id, { returnLastFrame })}
                  hasReadyReferenceVideo={hasReadyReferenceVideo}
                  guardrail={videoGuardrail}
                  onSwitchAdaptive={() => updateTab(activeTab.id, videoGuardrail?.patch || { ratio: 'adaptive' })}
                  highlightSection={paramsFocusSection}
                />
              </BottomSheet>
            </>
          )
        }

        return (
          <>
            {/* 左侧：视频提示词 */}
            <section className="prompt-pane relative z-20">
              <div className="flex-grow flex flex-col min-h-0 relative z-10">
                <div className="flex-grow flex flex-col min-h-0 relative bg-transparent">
                  <div className="prompt-pane-header flex h-11 shrink-0 items-center justify-between px-4">
                    <span className="text-xs font-medium text-fg-1">视频提示词</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="tool-mention-character"
                        aria-label="@角色卡"
                        title="输入 @ 选择参考素材或角色卡"
                        onMouseDown={event => event.preventDefault()}
                        onClick={() => triggerStandaloneCharacterMention('textarea[aria-label="视频提示词"]', activeTab.prompt, prompt => updateTab(activeTab.id, { prompt }))}
                        className="tool-mention-char-btn"
                      >
                        <AtSign size={12} aria-hidden="true" />
                        <span>角色卡</span>
                      </button>
                      <span className="tabular-nums text-xs text-fg-3">{activeTab.prompt.length}</span>
                    </div>
                  </div>
                  <div className="flex-grow min-h-0 relative overflow-hidden">
                    <PromptMentionTextarea
                      aria-label="视频提示词"
                      value={activeTab.prompt}
                      onValueChange={prompt => updateTab(activeTab.id, { prompt })}
                      mentionItems={promptMentionItems}
                      onMentionSelect={handleStandaloneMentionSelect}
                      filterMentionItems={standaloneMentionFilter}
                      isCharactersOnlyMention={isStandaloneCharactersOnly}
                      onBlur={handleStandaloneMentionBlur}
                      onKeyDown={handleStandaloneMentionKeyDown}
                      wrapperClassName="absolute inset-0"
                      className="absolute inset-0 resize-none overflow-y-auto whitespace-pre-wrap break-words bg-transparent px-4 py-4 text-sm leading-6 text-fg-1 outline-none custom-scrollbar placeholder:text-fg-3"
                      spellCheck="true"
                      placeholder="描述镜头、主体、动作、光线与节奏...（输入 @ 可引用参考素材与角色卡）"
                    />
                  </div>
                  <div className="absolute bottom-4 right-4 z-10">
                    <button
                      type="button"
                      aria-label="保存到提示词库"
                      title="保存到提示词库"
                      onClick={handleSavePrompt}
                      disabled={!activeTab.prompt.trim()}
                      className="btn btn-icon btn-outlined"
                    >
                      <Save size={16} />
                    </button>
                  </div>
                </div>
              </div>
              {/* 12-03 制作人：平板只保留参数抽屉底部的生成按钮 */}
            </section>

            {/* 拖拽手柄 */}
            <div
              onMouseDown={handleDragStart}
              onKeyDown={handleResizeKeyDown}
              className="workspace-resizer z-20"
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-valuemin={300}
              aria-valuemax={560}
              aria-valuenow={panelWidth}
              aria-label="调整提示词面板宽度"
            />

            {/* 中间：视频画布 */}
            <section className="canvas-pane">
              <div className="canvas-grid" />
              <TaskGallery
                key="video"
                mode="video"
                refreshToken={taskGalleryRevision}
                onReuseTask={handleLoadTask}
              />
            </section>

            {/* 右侧：视频参数（桌面固定栏） */}
            <aside key="inspector-video" className="inspector-pane pf-panel">
              <PanelHeader
                className="inspector-header"
                icon={Film}
                title="视频参数"
                summary={videoSummary}
              />
              <div className="pf-panel-body custom-scrollbar">
                {videoParamsSections}
                {videoRefsSection}
              </div>
              {videoCostFooter}
              {videoGenerateActions(true)}
            </aside>
          </>
        )
      })() : (() => {
        /* ============ AUDIO MODE ============ */
        const audioFormats = audioFormatOptions(selectedAudioModel)
        const audioSampleRates = audioSampleRateOptions(selectedAudioModel, audioForm.outputFormat)
        const audioOggOpusLocked = Boolean(audioForm.outputFormat === 'ogg_opus' && audioCaps.oggOpusSampleRate)
        const audioFormatLabel = AUDIO_OUTPUT_FORMATS.find(item => item.value === audioForm.outputFormat)?.label || audioForm.outputFormat.toUpperCase()
        const audioRateLabel = `${(audioForm.sampleRate / 1000).toFixed(audioForm.sampleRate % 1000 ? 1 : 0)} kHz`
        const audioSummary = `${audioCaps.label} · ${audioFormatLabel} · ${audioRateLabel}`
        const speakerBlocked = audioSpeakerBlocked
        const indexedAudioRefs = audioReferencesList.map((reference, index) => ({ reference, index }))
        const indexedAudioImageRefs = indexedAudioRefs.filter(entry => entry.reference.kind === 'image')
        const indexedAudioTrackRefs = indexedAudioRefs.filter(entry => entry.reference.kind === 'audio')
        const indexedAudioVideoRefs = indexedAudioRefs.filter(entry => entry.reference.kind === 'video')
        const maxAudioTrackRefs = Math.max(0, audioCaps.maxAudioReferences - (audioForm.speaker ? 1 : 0))
        const removeAudioRefAt = index => updateAudioForm(form => ({
          references: (form.references || []).filter((_, itemIndex) => itemIndex !== index),
        }))
        const audioMobileSummary = buildAudioMobileSummary({
          providerName: activeAudioOption?.name || '',
          model: selectedAudioModel,
          modelLabel: audioCaps.label,
          outputFormat: audioForm.outputFormat,
          sampleRate: audioForm.sampleRate,
          speaker: speakerBlocked ? '' : audioForm.speaker,
          referenceMode: normalizedAudioRefMode,
          refCount: audioReferencesList.length,
          videoRefCount: audioVideoRefs.length,
          enableSubtitle: Boolean(audioForm.enableSubtitle),
          subtitleFormat: audioForm.subtitleFormat || 'srt',
        })
        const audioActionAlertNode = (capabilitiesReady && audioSelectionState.unavailableReason) || audioParamError ? (
          <div className="mb-2 space-y-1.5">
            {capabilitiesReady && audioSelectionState.unavailableReason && (
              <div
                role="alert"
                data-testid="audio-provider-action-alert"
                className="flex items-start gap-2 rounded-md border border-danger/40 bg-[#241316] px-2.5 py-2 text-xs text-danger leading-5"
              >
                <CircleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{audioSelectionState.unavailableReason}</span>
              </div>
            )}
            {audioParamError && (
              <div
                role="alert"
                data-testid="audio-param-action-alert"
                className="flex items-start gap-2 rounded-md border border-danger/40 bg-[#241316] px-2.5 py-2 text-xs text-danger leading-5"
              >
                <CircleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{audioParamError}</span>
              </div>
            )}
          </div>
        ) : null
        const audioGenerateDisabled = !capabilitiesReady || !activeAudioOption || Boolean(audioParamError)
        const audioGenerateTitle = audioSelectionState.unavailableReason || audioParamError || ''
        const audioParamsSections = (
          <>
            <PanelSection id="tool-audio-provider" title="生成设置">
              <div className="pf-fields">
                <PanelField label="接口" prefix={<Plug size={14} />}>
                  <select
                    aria-label="音频端点"
                    value={audioSelectionState.selectValue}
                    disabled={!capabilitiesReady || (!audioSelectionState.options.length && !audioSelectionState.staleOptionLabel)}
                    onChange={event => handleAudioProviderChange(event.target.value)}
                  >
                    {!capabilitiesReady && <option value="">读取中…</option>}
                    {capabilitiesReady && audioSelectionState.staleOptionLabel && (
                      <option value={audioSelectionState.selectValue} disabled>
                        {audioSelectionState.staleOptionLabel}
                      </option>
                    )}
                    {capabilitiesReady && !audioSelectionState.options.length && !audioSelectionState.staleOptionLabel && (
                      <option value="">暂无可用接口</option>
                    )}
                    {audioSelectionState.options.map(option => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </PanelField>
                {capabilitiesReady && audioSelectionState.unavailableReason && (
                  <div role="alert" data-testid="audio-provider-alert" className="pf-alert">
                    {audioSelectionState.unavailableReason}
                  </div>
                )}
                <PanelField label="模型" prefix={<Cpu size={14} />}>
                  <select
                    aria-label="音频模型"
                    value={selectedAudioModel}
                    onChange={event => handleAudioModelChange(event.target.value)}
                  >
                    {audioModelOptions.map(option => (
                      <option key={option.id} value={option.id}>{option.name}</option>
                    ))}
                  </select>
                </PanelField>
              </div>
            </PanelSection>

            <PanelSection id="tool-audio-output" title="输出参数" summary={`${audioFormatLabel} · ${audioRateLabel}`}>
              <div className="pf-fields">
                <PanelField
                  label="声线"
                  prefix={<Mic size={14} />}
                  note={speakerBlocked ? '预设声线不能与图片参考同时使用' : null}
                >
                  <select
                    aria-label="音频预设声线"
                    value={speakerBlocked ? '' : audioForm.speaker}
                    disabled={speakerBlocked}
                    title={speakerBlocked ? '预设声线不能与图片参考同时使用' : '音频预设声线'}
                    onChange={event => handleAudioSpeakerChange(event.target.value)}
                  >
                    {AUDIO_SPEAKERS.map(item => (
                      <option key={item.value || 'auto'} value={item.value}>{item.label}</option>
                    ))}
                  </select>
                </PanelField>
                <PanelField
                  label="格式"
                  note={audioForm.outputFormat === 'pcm' ? 'PCM 原始音频不支持浏览器直接播放，生成后请下载到本地使用' : null}
                >
                  <select
                    aria-label="音频输出格式"
                    value={audioForm.outputFormat}
                    onChange={event => handleAudioOutputFormatChange(event.target.value)}
                  >
                    {audioFormats.map(item => (
                      <option key={item.value} value={item.value}>{item.label}</option>
                    ))}
                  </select>
                </PanelField>
                <PanelField
                  label="采样率"
                  note={audioOggOpusLocked ? 'Seed Audio 1.5 的 OGG Opus 固定使用 48 kHz' : null}
                >
                  <select
                    aria-label="音频采样率"
                    value={audioForm.sampleRate}
                    disabled={audioOggOpusLocked}
                    onChange={event => updateAudioForm({ sampleRate: Number(event.target.value) })}
                  >
                    {audioSampleRates.map(rate => (
                      <option key={rate} value={rate}>{rate === 44100 ? '44.1' : rate / 1000} kHz</option>
                    ))}
                  </select>
                </PanelField>
                <PanelToggle
                  label="生成字幕"
                  checked={audioForm.enableSubtitle}
                  onChange={enableSubtitle => updateAudioForm({ enableSubtitle })}
                />
                {isSeedAudio15 && audioForm.enableSubtitle && (
                  <PanelField label="字幕格式">
                    <select
                      aria-label="字幕格式"
                      value={audioForm.subtitleFormat || 'srt'}
                      onChange={event => updateAudioForm({ subtitleFormat: event.target.value })}
                    >
                      {AUDIO_SUBTITLE_FORMATS.map(item => (
                        <option key={item.value} value={item.value}>{item.label}</option>
                      ))}
                    </select>
                  </PanelField>
                )}
                <CollapsibleAdvanced
                  storageKey={AUDIO_TOOL_ADVANCED_KEY}
                  summary={audioForm.watermark ? '可听水印' : '无水印'}
                  autoOpen={Boolean(audioForm.watermark)}
                >
                  <PanelToggle
                    label="可听水印"
                    checked={audioForm.watermark}
                    onChange={watermark => updateAudioForm({ watermark })}
                  />
                </CollapsibleAdvanced>
                {audioParamError && (
                  <div role="alert" data-testid="audio-param-alert" className="pf-alert">
                    {audioParamError}
                  </div>
                )}
                <p className="pf-note">
                  时长由内容决定，最长 {audioCaps.maxDurationSeconds} 秒，提示词上限 {audioCaps.maxPromptChars.toLocaleString('en-US')} 字。预设声线不能与图片参考同时使用。
                </p>
              </div>
            </PanelSection>
          </>
        )
        const audioRefsSection = (
          <PanelSection
            id="tool-audio-refs"
            title="参考素材"
            actions={<button type="button" className="btn btn-secondary btn-sm" onClick={openToolLibrary}><Library size={13} /> 素材库</button>}
          >
            <SegmentedControl
              label="音频参考模式"
              value={normalizedAudioRefMode}
              onChange={referenceMode => updateAudioForm({ referenceMode, references: [], ...(referenceMode !== 'audio' ? { speaker: '' } : {}) })}
              options={[
                { value: 'none', label: '纯文本' },
                { value: 'audio', label: isSeedAudio15 ? '音视频' : '音频' },
                { value: 'image', label: '图片' },
              ]}
            />
            {normalizedAudioRefMode === 'image' && (
              <div
                className="audio-reference-drop-zone"
                data-dragging="false"
                {...videoDropZoneHandlers(files => addAudioReferences(files, 'image'))}
              >
                <div className="grid grid-cols-3 gap-2">
                  {indexedAudioImageRefs.map(({ reference, index }, imageIdx) => (
                    <div key={reference.uid || `${reference.cupsyAssetId || reference.mediaId || 'img'}-${index}`} className="audio-reference-card group relative">
                      <button type="button" className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-2" onClick={() => setReferenceMedia({ type: 'image', src: reference.preview, name: reference.name })}>
                        <img src={reference.thumbnail || reference.preview} alt={reference.name} className="size-full object-cover" />
                      </button>
                      <button type="button" aria-label={`删除参考图片 ${imageIdx + 1}`} onClick={() => removeAudioRefAt(index)} className="touch-reveal-action ref-delete-btn absolute right-1 top-1 z-10 rounded bg-black/75 p-1 text-fg-1 opacity-0 group-hover:opacity-100 hover:bg-danger"><X size={10} /></button>
                    </div>
                  ))}
                  {indexedAudioImageRefs.length < audioCaps.maxImageReferences && (
                    <label className="audio-reference-add">
                      <Plus size={15} />
                      <span>{audioUploading ? '上传中' : '添加'}</span>
                      <input type="file" className="hidden" disabled={audioUploading} accept="image/*" onChange={event => { addAudioReferences(event.target.files, 'image'); event.target.value = '' }} />
                    </label>
                  )}
                </div>
                <div className="mt-2 tabular-nums text-xs text-fg-3">
                  图片用于引导完整音频场景（与预设声线、视频对轨互斥）
                </div>
              </div>
            )}
            {normalizedAudioRefMode === 'audio' && (
              <div className="space-y-3">
                <div
                  className="audio-reference-drop-zone"
                  data-dragging="false"
                  {...videoDropZoneHandlers(addAudioReferences)}
                >
                  <div className="mb-2 flex items-center justify-between text-xs text-fg-3">
                    <span>参考音频（最多 {maxAudioTrackRefs} 段）</span>
                    <span className="tabular-nums">{indexedAudioTrackRefs.length}/{maxAudioTrackRefs}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {indexedAudioTrackRefs.map(({ reference, index }, audioIdx) => (
                      <div key={reference.uid || `${reference.cupsyAssetId || reference.mediaId || 'aud'}-${index}`} className="audio-reference-card group relative">
                        <button type="button" className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-2" onClick={() => setReferenceMedia({ type: 'audio', src: reference.preview, name: reference.name })}>
                          <AudioLines size={22} className="text-fg-2" />
                          <span className="w-full truncate text-center text-xs text-fg-3">[Audio{audioIdx + (audioForm.speaker ? 2 : 1)}]</span>
                        </button>
                        <button type="button" aria-label={`删除参考音频 ${audioIdx + 1}`} onClick={() => removeAudioRefAt(index)} className="touch-reveal-action ref-delete-btn absolute right-1 top-1 z-10 rounded bg-black/75 p-1 text-fg-1 opacity-0 group-hover:opacity-100 hover:bg-danger"><X size={10} /></button>
                      </div>
                    ))}
                    {indexedAudioTrackRefs.length < maxAudioTrackRefs && (
                      <label className="audio-reference-add">
                        <Plus size={15} />
                        <span>{audioUploading ? '上传中' : '添加'}</span>
                        <input type="file" className="hidden" disabled={audioUploading} multiple accept="audio/wav,audio/mp3,audio/mpeg" onChange={event => { addAudioReferences(event.target.files); event.target.value = '' }} />
                      </label>
                    )}
                  </div>
                  <div className="mt-2 tabular-nums text-xs text-fg-3">
                    按顺序对应 [Audio1]–[Audio{audioCaps.maxAudioReferences}]
                  </div>
                </div>

                {(isSeedAudio15 || indexedAudioVideoRefs.length > 0) && (
                  <div
                    className="audio-reference-drop-zone"
                    data-dragging="false"
                    data-testid="audio-video-ref-drop-zone"
                    {...videoDropZoneHandlers(files => addAudioReferences(files, 'video'))}
                  >
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-medium text-fg-1">视频对轨（可选，最多 1 条）</span>
                      <span className="tabular-nums text-fg-3">{indexedAudioVideoRefs.length}/1</span>
                    </div>
                    {indexedAudioVideoRefs.length > 0 ? (
                      <div className="space-y-2">
                        {indexedAudioVideoRefs.map(({ reference, index }) => (
                          <div
                            key={reference.uid || `${reference.cupsyAssetId || reference.mediaId || 'vid'}-${index}`}
                            data-testid="audio-video-ref-item"
                            className="group relative flex items-center gap-2.5 overflow-hidden rounded-[var(--r-md)] border border-[rgba(125,211,245,0.34)] bg-black/50 p-1.5"
                          >
                            <button
                              type="button"
                              aria-label={`预览视频对轨 ${reference.name || ''}`.trim()}
                              onClick={() => setReferenceMedia({ type: 'video', src: reference.preview, name: reference.name })}
                              className="relative h-14 w-20 shrink-0 overflow-hidden rounded-[var(--r-sm)] border border-line bg-[var(--stage)]"
                            >
                              {reference.thumbnail ? (
                                <img src={reference.thumbnail} alt={reference.name || '视频对轨'} className="size-full object-cover" />
                              ) : reference.preview ? (
                                <video src={reference.preview} muted preload="metadata" className="size-full object-cover" />
                              ) : (
                                <span className="flex size-full items-center justify-center"><Film size={18} className="text-[#7DD3F5]" /></span>
                              )}
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex items-center rounded-full border border-[rgba(125,211,245,0.35)] bg-[rgba(125,211,245,0.12)] px-1.5 py-px font-mono text-[11px] font-medium text-[#7DD3F5]">
                                  视频对轨
                                </span>
                                {Number.isFinite(Number(reference.duration)) && Number(reference.duration) > 0 && (
                                  <span className="font-mono text-[11px] text-fg-3">{Number(reference.duration).toFixed(1)}s</span>
                                )}
                              </div>
                              <p className="mt-1 truncate text-xs text-fg-1" title={reference.name}>{reference.name || 'video.mp4'}</p>
                            </div>
                            <button
                              type="button"
                              data-testid="audio-video-ref-remove"
                              aria-label="删除视频对轨参考"
                              title="删除视频对轨参考"
                              onClick={() => removeAudioRefAt(index)}
                              className="btn btn-icon btn-sm shrink-0 hover:text-danger"
                            >
                              <X size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : isSeedAudio15 ? (
                      <label
                        data-testid="audio-video-ref-add"
                        className="flex min-h-[64px] cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--r-md)] border border-dashed border-line-strong bg-white/[0.02] px-3 py-2.5 text-xs text-fg-3 transition-colors hover:border-white/40 hover:text-fg-1"
                      >
                        <Film size={16} className="text-[#7DD3F5]" aria-hidden="true" />
                        <span>{audioUploading ? '上传中…' : '上传 MP4 / MOV 或拖放至此'}</span>
                        <input
                          aria-label="上传视频对轨参考"
                          type="file"
                          className="hidden"
                          disabled={audioUploading}
                          accept="video/mp4,video/quicktime,.mp4,.mov"
                          onChange={event => { addAudioReferences(event.target.files, 'video'); event.target.value = '' }}
                        />
                      </label>
                    ) : null}
                    <div className="mt-2 text-[11px] leading-4 text-fg-3">
                      可选 1 段 MP4/MOV 用于画面时间轴对轨（按含视频输入计费，不可与图片混用）
                    </div>
                    {!isSeedAudio15 && indexedAudioVideoRefs.length > 0 && (
                      <div role="alert" className="pf-alert mt-2">
                        Seed Audio 1.0 不支持视频对轨，请移除视频参考或切回 Seed Audio 1.5
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </PanelSection>
        )
        const audioGenerateActions = docked => (
          <StandaloneGenerateActions
            kind="audio"
            label="生成音频"
            docked={docked}
            alert={audioActionAlertNode}
            onGenerate={handleAudioGenerate}
            disabled={audioGenerateDisabled}
            title={audioGenerateTitle}
            providerUnavailable={Boolean(capabilitiesReady && audioSelectionState.unavailableReason)}
            onOpenProviders={() => setShowProviderSettings(true)}
          />
        )
        const audioEstimate = estimateSeedAudioCost({ model: selectedAudioModel, referenceVideos: audioVideoTimed.length ? audioVideoTimed : audioVideoRefs })
        const audioCost = describeAudioEstimate(audioEstimate)
        const audioCostFooter = (
          <CostEstimateFooter
            testId="audio-cost-estimate"
            amount={audioCost.amount}
            tone={audioEstimate.known ? 'default' : 'muted'}
            summaryTitle={audioCost.detail}
            details={
              <div className="pf-cost-detail-list">
                <div>{audioCaps.label} · Cupsy</div>
                <div className="pf-cost-detail-muted">{audioCost.detail}</div>
              </div>
            }
          />
        )

        if (isMobile || isTablet) {
          const audioQuickParams = [
            {
              id: 'model',
              label: audioCaps.label,
              primary: true,
              ariaLabel: '切换音频模型',
              onClick: () => openMobileParams('model'),
            },
            {
              id: 'speaker',
              label: speakerBlocked ? '声线互斥' : formatAudioSpeakerLabel(audioForm.speaker),
              ariaLabel: '调整音频预设声线',
              onClick: () => openMobileParams('speaker'),
            },
            {
              id: 'format',
              label: audioFormatLabel,
              ariaLabel: '调整音频输出格式',
              onClick: () => openMobileParams('format'),
            },
            {
              id: 'sampleRate',
              label: formatAudioSampleRateShort(audioForm.sampleRate),
              ariaLabel: '调整音频采样率',
              onClick: () => openMobileParams('sampleRate'),
            },
            {
              id: 'subtitle',
              label: audioForm.enableSubtitle
                ? (isSeedAudio15 ? `字幕 · ${(audioForm.subtitleFormat || 'srt').toUpperCase()}` : '字幕开')
                : '无字幕',
              icon: <Subtitles size={13} />,
              active: Boolean(audioForm.enableSubtitle),
              isToggle: true,
              ariaLabel: audioForm.enableSubtitle ? '关闭生成字幕' : '开启生成字幕',
              onClick: () => updateAudioForm({ enableSubtitle: !audioForm.enableSubtitle }),
            },
          ]
          return (
            <>
              <MobileToolShell
                layout={isTablet ? 'tablet' : 'phone'}
                streamMode="audio"
                onReuseTask={handleLoadTask}
                streamRefreshToken={taskGalleryRevision}
                onUseAsReference={useStreamResultAsReference}
                notify={notify}
                activeTab={mobileToolTab}
                onTabChange={setMobileToolTab}
                summary={audioMobileSummary}
                quickParams={audioQuickParams}
                hasParamWarning={Boolean((capabilitiesReady && audioSelectionState.unavailableReason) || audioParamError)}
                onOpenParams={openMobileParams}
                refsSection={
                  <MobileAudioRefsStrip
                    phone={isMobile}
                    model={selectedAudioModel}
                    referenceMode={normalizedAudioRefMode}
                    onReferenceModeChange={async referenceMode => {
                      const currentUiMode = normalizedAudioRefMode === 'video' ? 'audio' : normalizedAudioRefMode
                      if (referenceMode === currentUiMode) return
                      if (audioReferencesList.length > 0) {
                        const confirmed = await askConfirm({
                          title: '切换音频参考模式',
                          message: `当前已添加 ${audioReferencesList.length} 个参考素材，切换参考模式会清空现有参考，确定继续？`,
                          confirmLabel: '清空并切换',
                          cancelLabel: '取消',
                        })
                        if (!confirmed) return
                      }
                      updateAudioForm({
                        referenceMode,
                        references: [],
                        ...(referenceMode !== 'audio' ? { speaker: '' } : {}),
                      })
                    }}
                    references={audioReferencesList}
                    speaker={audioForm.speaker}
                    uploading={audioUploading}
                    onAddReferences={addAudioReferences}
                    onAddVideoReferences={files => addAudioReferences(files, 'video')}
                    onRemoveReference={removeAudioRefAt}
                    onPreview={setReferenceMedia}
                    onOpenLibrary={openToolLibrary}
                  />
                }
                promptSection={
                  <div className="mobile-tool-card mobile-tool-prompt-card" data-testid="mobile-prompt-card">
                    <div className="mobile-prompt-head">
                      <div className="mobile-prompt-head-left">
                        <span className="mobile-prompt-title">音频场景提示词</span>
                        <span className={`mobile-prompt-count ${audioPromptTooLong ? 'text-danger' : ''}`}>{audioForm.prompt.length} / {audioCaps.maxPromptChars}</span>
                      </div>
                      <div className="mobile-prompt-head-actions">
                        <button
                          type="button"
                          data-testid="tool-mention-character"
                          aria-label="@角色卡"
                          title="插入角色卡声音"
                          onMouseDown={event => event.preventDefault()}
                          onClick={() => triggerStandaloneCharacterMention('textarea[aria-label="音频提示词"]', audioForm.prompt, prompt => updateAudioForm({ prompt }))}
                          className="mobile-prompt-quick-btn"
                        >
                          <AtSign size={13} aria-hidden="true" />
                          <span>角色卡</span>
                        </button>
                        <button
                          type="button"
                          aria-label="打开提示词库"
                          onClick={handleTogglePromptLibrary}
                          className="mobile-prompt-quick-btn"
                        >
                          <Library size={13} aria-hidden="true" />
                          <span>词库</span>
                        </button>
                        <button
                          type="button"
                          aria-label="保存到提示词库"
                          title="保存到提示词库"
                          onClick={handleSavePrompt}
                          disabled={!audioForm.prompt.trim()}
                          className="mobile-prompt-quick-btn"
                        >
                          <Save size={13} aria-hidden="true" />
                          <span>保存</span>
                        </button>
                      </div>
                    </div>
                    <PromptMentionTextarea
                      aria-label="音频提示词"
                      value={audioForm.prompt}
                      maxLength={audioCaps.maxPromptChars}
                      onValueChange={prompt => updateAudioForm({ prompt })}
                      mentionItems={promptMentionItems}
                      onMentionSelect={handleStandaloneMentionSelect}
                      filterMentionItems={standaloneMentionFilter}
                      isCharactersOnlyMention={isStandaloneCharactersOnly}
                      onBlur={handleStandaloneMentionBlur}
                      onKeyDown={handleStandaloneMentionKeyDown}
                      wrapperClassName="mobile-prompt-editor-wrap"
                      className="mobile-prompt-textarea"
                      placeholder="输入对白，或描述音乐和音效…"
                    />
                  </div>
                }
                promptCountText={`${audioForm.prompt.length} / ${audioCaps.maxPromptChars}`}
                onTriggerCharacterMention={() => triggerStandaloneCharacterMention('textarea[aria-label="音频提示词"]', audioForm.prompt, prompt => updateAudioForm({ prompt }))}
                onOpenPromptLibrary={handleTogglePromptLibrary}
                onSavePrompt={handleSavePrompt}
                savePromptDisabled={!audioForm.prompt.trim()}
                actionError={audioActionAlertNode}
                providerUnavailable={Boolean(capabilitiesReady && audioSelectionState.unavailableReason)}
                onOpenProviders={() => setShowProviderSettings(true)}
                costAmount="未知"
                costTone="muted"
                generateDisabled={audioGenerateDisabled}
                generateTitle={audioGenerateTitle}
                onGenerate={handleAudioGenerate}
                resultsView={
                  <section className="canvas-pane mobile-results-pane">
                    <div className="canvas-grid" />
                    <TaskGallery key="audio" mode="audio" compactMobile refreshToken={taskGalleryRevision} onReuseTask={handleLoadTask} />
                  </section>
                }
              />
              <BottomSheet
                open={showParamsSheet}
                onClose={closeMobileParams}
                title="音频参数"
                subtitle={isTablet ? audioSummary : ''}
                height="auto"
                testId="mobile-params-sheet"
                className="mobile-params-sheet pf-panel"
                footer={
                  <MobileParamsSheetFooter
                    testId="audio-cost-estimate"
                    amount={audioCost.amount}
                    tone={audioEstimate.known ? 'default' : 'muted'}
                    summaryTitle={audioCost.detail}
                    details={
                      <div className="pf-cost-detail-list">
                        <div>{audioCaps.label} · Cupsy</div>
                        <div className="pf-cost-detail-muted">{audioCost.detail}</div>
                      </div>
                    }
                    onDone={closeMobileParams}
                  />
                }
              >
                <MobileAudioParams
                  compact={isMobile}
                  providerSelectionState={audioSelectionState}
                  capabilitiesReady={capabilitiesReady}
                  onProviderChange={handleAudioProviderChange}
                  model={selectedAudioModel}
                  modelOptions={audioModelOptions}
                  onModelChange={handleAudioModelChange}
                  speaker={audioForm.speaker}
                  speakerBlocked={speakerBlocked}
                  onSpeakerChange={handleAudioSpeakerChange}
                  outputFormat={audioForm.outputFormat}
                  onOutputFormatChange={handleAudioOutputFormatChange}
                  sampleRate={audioForm.sampleRate}
                  onSampleRateChange={sampleRate => updateAudioForm({ sampleRate })}
                  enableSubtitle={audioForm.enableSubtitle}
                  onEnableSubtitleChange={enableSubtitle => updateAudioForm({ enableSubtitle })}
                  subtitleFormat={audioForm.subtitleFormat || 'srt'}
                  onSubtitleFormatChange={subtitleFormat => updateAudioForm({ subtitleFormat })}
                  watermark={audioForm.watermark}
                  onWatermarkChange={watermark => updateAudioForm({ watermark })}
                  issue={audioParamError}
                  highlightSection={paramsFocusSection}
                />
              </BottomSheet>
            </>
          )
        }

        return (
          <>
            <section className="prompt-pane relative z-20">
              <div className="relative flex min-h-0 flex-grow flex-col">
                <div className="prompt-pane-header flex h-11 shrink-0 items-center justify-between px-4">
                  <span className="text-xs font-medium text-fg-1">音频场景提示词</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="tool-mention-character"
                      aria-label="@角色卡"
                      title="输入 @ 选择参考或角色卡声音"
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => triggerStandaloneCharacterMention('textarea[aria-label="音频提示词"]', audioForm.prompt, prompt => updateAudioForm({ prompt }))}
                      className="tool-mention-char-btn"
                    >
                      <AtSign size={12} aria-hidden="true" />
                      <span>角色卡</span>
                    </button>
                    <span className={`font-mono text-xs ${audioPromptTooLong ? 'text-danger' : 'text-fg-3'}`}>{audioForm.prompt.length} / {audioCaps.maxPromptChars}</span>
                  </div>
                </div>
                <PromptMentionTextarea
                  aria-label="音频提示词"
                  value={audioForm.prompt}
                  maxLength={audioCaps.maxPromptChars}
                  onValueChange={prompt => updateAudioForm({ prompt })}
                  mentionItems={promptMentionItems}
                  onMentionSelect={handleStandaloneMentionSelect}
                  filterMentionItems={standaloneMentionFilter}
                  isCharactersOnlyMention={isStandaloneCharactersOnly}
                  onBlur={handleStandaloneMentionBlur}
                  onKeyDown={handleStandaloneMentionKeyDown}
                  wrapperClassName="relative min-h-0 flex-grow"
                  className="absolute inset-0 resize-none bg-transparent px-4 py-4 text-sm leading-6 text-fg-1 outline-none custom-scrollbar placeholder:text-fg-3"
                  placeholder="描述对白、音乐、环境声、音效及时间关系...（输入 @ 可引用参考与角色卡）"
                />
                <div className="absolute bottom-4 right-4 z-10">
                  <button
                    type="button"
                    aria-label="保存到提示词库"
                    title="保存到提示词库"
                    onClick={handleSavePrompt}
                    disabled={!audioForm.prompt.trim()}
                    className="btn btn-icon btn-outlined"
                  >
                    <Save size={16} />
                  </button>
                </div>
              </div>
              {/* 12-03 制作人：平板只保留参数抽屉底部的生成按钮 */}
            </section>

            <div
              onMouseDown={handleDragStart}
              onKeyDown={handleResizeKeyDown}
              className="workspace-resizer z-20"
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-valuemin={300}
              aria-valuemax={560}
              aria-valuenow={panelWidth}
              aria-label="调整提示词面板宽度"
            />

            <section className="canvas-pane">
              <div className="canvas-grid" />
              <TaskGallery key="audio" mode="audio" refreshToken={taskGalleryRevision} onReuseTask={handleLoadTask} />
            </section>

            <aside key="inspector-audio" className="inspector-pane pf-panel">
              <PanelHeader
                className="inspector-header"
                icon={Music}
                title="音频参数"
                summary={audioSummary}
              />
              <div className="pf-panel-body custom-scrollbar">
                {audioParamsSections}
                {audioRefsSection}
              </div>
              {audioCostFooter}
              {audioGenerateActions(true)}
            </aside>
          </>
        )
      })()}

      {/* 右侧抽屉：提示词库（独立工具页桌面/平板右侧滑出，手机端 BottomSheet；画布模式联动左侧提示词面板） */}
      {isMobile ? (
        <BottomSheet
          open={showPromptCollection && appMode !== 'canvas'}
          onClose={() => closePromptDrawer(true)}
          title="提示词库"
          height="tall"
          testId="mobile-prompt-collection-sheet"
          bodyClassName="mobile-prompt-collection-body"
        >
          <PromptCollection onSelectPrompt={handleSelectSavedPrompt} />
        </BottomSheet>
      ) : (
        <AnimatePresence>
          {showPromptCollection && appMode !== 'canvas' && (
            <motion.aside
              ref={promptDrawerRef}
              tabIndex={-1}
              role="dialog"
              aria-label="提示词库"
              initial={{ x: '100%', opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: '100%', opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="drawer-panel liquid-glass-strong absolute bottom-0 right-0 top-0 z-40 flex flex-col outline-none"
            >
              <div className="glass-drawer-header flex h-11 shrink-0 items-center justify-between px-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-fg-1">
                  <Library size={15} className="text-fg-2" /> 提示词库
                </div>
                <IconButton label="关闭提示词库" onClick={() => closePromptDrawer(true)}><X size={16} /></IconButton>
              </div>
              <div className="relative flex-grow overflow-hidden">
                <PromptCollection onSelectPrompt={handleSelectSavedPrompt} />
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      )}

      </main>

      {showShellTabBar && (
        <MobileBottomNav appMode={appMode} onSelect={selectShellTab} activeTaskCount={mobileActiveTaskCount} />
      )}
      {showShellRail && (
        <MobileBottomNav
          variant="rail"
          appMode={appMode}
          onSelect={selectShellTab}
          expanded={shellRailExpanded}
          canExpand={shellRailExpandable}
          onToggleExpanded={setShellRailExpanded}
          activeTaskCount={mobileActiveTaskCount}
        />
      )}
      {showCostLedger && <CostLedgerPanel onClose={() => setShowCostLedger(false)} />}

      {showPngInfo && <PngInfoModal
        open={showPngInfo}
        onClose={() => setShowPngInfo(false)}
        onApply={handleApplyPngInfo}
        onApplyCanvas={handleApplyPngInfoToCanvas}
        preferCanvas={appMode === 'canvas'}
      />}
      {referenceMedia && <ReferenceMediaModal media={referenceMedia} onClose={() => setReferenceMedia(null)} />}
      {showGlobalLibrary && <ToolAssetLibrary
        browseOnly
        remote
        onClose={() => { setShowGlobalLibrary(false); standaloneCharacters.reload() }}
        onPreview={setReferenceMedia}
        notify={notify}
      />}
      {showCupsyAssets && <ToolAssetLibrary
        onApply={useLocalLibraryItems}
        onRemoteApply={useRemoteLibraryItems}
        validateSelection={validateLibraryReferences}
        remote={appMode==='audio'||appMode==='video'&&activeVideoProvider==='cupsy'}
        mode={appMode === 'audio' ? 'audio' : activeTab.mode}
        allowedKinds={appMode === 'image' || (appMode === 'video' && activeTab.mode === 'keyframe') ? ['image'] : appMode === 'audio' ? (isSeedAudio15 ? ['image', 'video', 'audio'] : ['image', 'audio']) : ['image', 'video', 'audio']}
        onClose={() => { setShowCupsyAssets(false); standaloneCharacters.reload() }}
        onUse={useCupsyAsset}
        onPreview={setReferenceMedia}
        notify={notify}
      />}

      {/* 全屏 Prompt 编辑器弹窗 */}
      {ReactDOM.createPortal(
        <AnimatePresence>
          {showFullEditor && (
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              ref={fullEditorRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-label="提示词编辑器"
              className="fixed inset-0 z-[999] flex flex-col bg-surface-0/98 backdrop-blur-sm"
            >
              {/* 标题栏 */}
              <div className="editor-header liquid-glass-strong flex h-12 shrink-0 items-center justify-between px-3">
                <div className="flex min-w-0 items-center gap-2 text-sm text-fg-1">
                  <Maximize2 size={15} className="shrink-0 text-fg-2" />
                  <span className="font-semibold">提示词编辑器</span>
                  <span className="truncate font-mono text-xs text-fg-3">{appMode === 'video' ? 'video_prompt' : appMode === 'audio' ? 'audio_prompt' : 'image_prompt'}</span>
                </div>
                <div className="flex items-center gap-1">
                  <IconButton label="提示词库" onClick={() => setShowEditorVault(!showEditorVault)} className={showEditorVault ? 'is-active' : ''}><Library size={16} /></IconButton>
                  <IconButton label="保存提示词" onClick={handleSavePrompt} disabled={!currentEditorPrompt.trim()}><Save size={16} /></IconButton>
                  <IconButton label="关闭编辑器" onClick={() => { setShowFullEditor(false); setShowEditorVault(false) }}><X size={17} /></IconButton>
                </div>
              </div>

              {/* 编辑器主体 */}
              <div className="flex-grow flex min-h-0 relative">
                {/* 行号 */}
                <div className="editor-gutter w-14 shrink-0 select-none overflow-hidden border-r border-line bg-surface-1 py-4 pr-3 text-right font-mono text-xs text-fg-3/60">
                  {Array.from({ length: Math.max(50, currentEditorPrompt.split('\n').length) }, (_, i) => (
                    <div key={i} className="h-6 leading-6">{i + 1}</div>
                  ))}
                </div>
                {/* 输入区 */}
                <PromptMentionTextarea
                  autoFocus
                  aria-label="编辑提示词"
                  value={currentEditorPrompt}
                  onValueChange={setCurrentEditorPrompt}
                  mentionItems={promptMentionItems}
                  onMentionSelect={handleStandaloneMentionSelect}
                  filterMentionItems={standaloneMentionFilter}
                  isCharactersOnlyMention={isStandaloneCharactersOnly}
                  onBlur={handleStandaloneMentionBlur}
                  onKeyDown={handleStandaloneMentionKeyDown}
                  wrapperClassName="relative min-w-0 flex-grow"
                  className="absolute inset-0 resize-none overflow-y-auto whitespace-pre-wrap break-words bg-transparent p-4 font-mono text-sm leading-6 text-fg-1 outline-none custom-scrollbar"
                  spellCheck="true"
                  placeholder="输入提示词..."
                />
                {/* Vault 侧边栏 */}
                {showEditorVault && (
                  <aside className="editor-vault liquid-glass-strong flex w-[360px] shrink-0 flex-col overflow-hidden">
                    <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3 text-xs font-semibold text-fg-1"><Library size={14} className="text-fg-2" />提示词库</div>
                    <PromptCollection onSelectPrompt={setCurrentEditorPrompt} />
                  </aside>
                )}
              </div>

              {/* 底栏 */}
              <div className="flex h-8 shrink-0 items-center gap-4 border-t border-line bg-surface-1 px-4 font-mono text-xs text-fg-3">
                <span>行 {currentEditorPrompt.split('\n').length}</span>
                <span>字符 {currentEditorPrompt.length}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {showProviderSettings && <React.Suspense fallback={null}>
        <ProviderSettings onClose={() => setShowProviderSettings(false)} onSaved={() => { setProviderRevision(value => value + 1); fetchAllProviderCapabilities() }} />
      </React.Suspense>}
      <AnimatePresence>
        {notification && (
          <motion.div
            initial={{ opacity: 0, y: isMobile ? -6 : 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: isMobile ? -6 : 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            role={notification.tone === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            data-testid="app-notification"
            className={`app-toast-notification fixed bottom-[88px] left-1/2 -translate-x-1/2 z-[1200] pointer-events-none flex max-w-[min(560px,calc(100vw-32px))] items-center gap-2 rounded-md border px-3 py-2.5 text-sm shadow-2xl ${notification.tone === 'error' ? 'border-danger/35 bg-[#211417] text-danger' : 'border-accent/35 bg-[var(--surface-2)] text-fg-1'}`}
          >
            {notification.tone === 'error' ? <CircleAlert size={15} /> : <Check size={15} className="text-accent" />}
            {notification.message}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default App
