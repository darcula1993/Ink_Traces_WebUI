import {syncKeyframeGroups,releaseKeyframeGroups} from '../../lib/canvasKeyframeGroups'
import CanvasGroups from './CanvasGroups'
import {useGroupRunController} from './CanvasGroupRun'
import {adoptGroupRunTasks,isActiveRun} from '../../lib/canvasGroupRun'
import {organizeCanvas} from '../../lib/canvasLayout'
import {countOverlappingUnits} from '../../lib/canvasOverlap'
import {cleanGroups,createNodeGroup,groupBounds} from '../../lib/canvasGroups'
import './nodeGroups.css'
import React, { useCallback, useMemo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import {createPortal} from 'react-dom'
import {preloadMediaSizes,subscribeMediaSizes,mediaSizesVersion,mediaSize} from './mediaSizes'
import { Plus, MousePointer2, Hand, Image, Film, Music, Upload, X, Trash2, MoreHorizontal, RotateCw, Copy, ClipboardPaste, Keyboard, CircleHelp, LayoutGrid, Bell, Layers, Clapperboard, Receipt, Package, FolderKanban, SlidersHorizontal, Eye, Sparkles, CheckCircle2, History, Maximize2, ListChecks, Undo2, Redo2, AtSign, FileText, PanelRightOpen, Crosshair, ImagePlus, Images, Users, AlertCircle, AlertTriangle, Check, ChevronDown, ChevronUp, Download } from 'lucide-react'
import useViewportMode from '../../lib/useViewportMode'
import BottomSheet from '../ui/BottomSheet'
import MobileHeaderSlot, { MOBILE_HEADER_SLOT_EVENT, MOBILE_HEADER_SLOT_ID } from '../mobile/MobileHeaderSlot'
import { activeProviderShortLabel, getVideoProviderSubtitle, MobileParamForm, MobileParamSection, MobileDurationStrip, MobileImageParams, MobileOptionPills, MobileProviderChips, MobileRatioGrid, MobileSwitchGrid } from '../mobile/MobileParamControls'
import { VIDEO_TASK_TYPE_LABELS, formatAudioSampleRateShort, formatRatioShortLabel } from '../mobile/mobileShellHelpers'
import PromptMentionTextarea from '../PromptMentionTextarea'
import ReferenceThumbnails from './ReferenceThumbnails'
import { useProjectBudget } from './CanvasGroupRun'
import { evaluateBudgetWarning } from '../../lib/projectBudget'
import { decodeProviderError, sanitizeErrorText } from '../../lib/providerErrorHints'
import { clearCanvasFailureFocus, historicalFailureFor, useCanvasFailureFocus } from './canvasFailureFocus'
import CanvasMobileNodeList from './CanvasMobileNodeList'
import CanvasMobileEditCard from './CanvasMobileEditCard'
import CanvasMobileReferenceSheet from './CanvasMobileReferenceSheet'
import {mobileEditChips,referenceCandidates,viewportAvoidingCard} from './canvasMobileEdit'
import CostLedgerPanel from './CostLedgerPanel'
import CanvasExportPackDialog from './CanvasExportPackDialog'
import { SaveGroupTemplateDialog, ApplyGroupTemplateDialog } from './CanvasTemplateDialog'
import CanvasSequencePreviewModal from './CanvasSequencePreviewModal'
import { buildVideoFollowUpNode, canBuildVideoFollowUp } from '../../lib/canvasVideoExtend'
import { extractGroupTemplate, instantiateGroupTemplate, listCanvasTemplates, createCanvasTemplate, deleteCanvasTemplate } from '../../lib/canvasGroupTemplates'
import SidebarMenu,{menuPosition} from './SidebarMenu'
import CanvasNodeBoundary from './CanvasNodeBoundary'
import CanvasRail,{CanvasRailPanel,useCanvasRail} from './CanvasRail'
import CanvasProjectPanel from './CanvasProjectPanel'
import CanvasAssetPanel from './CanvasAssetPanel'
import CanvasPromptPanel from './CanvasPromptPanel'
import CanvasTaskPanel from './CanvasTaskPanel'
import CanvasShotPanel from './CanvasShotPanel'
import {ShotPickDialog,ShotProposalDialog} from './CanvasShotDialogs'
import {applyProposal,canJoinShot,cleanShots,createShot,dissolveShot,joinSourceShot,moveNodesToShot,removeNodesFromShots,renameShot,reorderShots,shotLabel,shotNumbers,shotOfNode} from '../../lib/canvasShots'
import {cutText} from '../../lib/text'
import CanvasNodeToolbar from './CanvasNodeToolbar'
import CanvasVersionPopover from './CanvasVersionPopover'
import CanvasVersionCompareModal from './CanvasVersionCompareModal'
import {canvasVideoModelParams,isKlingModel,KLING_NOTE,videoProviderSwitchParams,videoDefaults,defaultVideoResolution,VIDEO_AUTO_DURATION,VIDEO_RATIOS,normalizeVideoTaskType,videoDurations,videoResolutionLabel,videoOutputFormatLabel,videoAdaptiveRatioGuardrail,videoTaskTypeChangePatch} from '../../lib/videoGenerationRules'
import {SEEDANCE_26,SEEDANCE_25_MODERATED,videoModelLabel,AUDIO_OUTPUT_FORMATS,AUDIO_SPEAKERS,AUDIO_SUBTITLE_FORMATS,CUPSY_AUDIO_MODELS,SEED_AUDIO_15,audioFormatOptions,audioModelLabel,audioSampleRateOptions} from '../../lib/generationSettings'
import CanvasMinimap,{CanvasViewportTools} from './CanvasMinimap'
import CanvasEdges from './CanvasEdges'
import CanvasTabletDock from './CanvasTabletDock'
import {nodeToolbarVisible,nodeToolbarKind,nodeScreenRect,groupHeaderScreenRect,pinAllowed,PIN_REFUSED_MESSAGE,readMinimapPreference,writeMinimapPreference,summarizeCanvasTasks,railPanelDefaultWidth,pinnedPanelMax,RIGHT_PANEL_MIN,RIGHT_PANEL_COLLAPSED,PIN_MIN_CANVAS,PIN_GAPS,RAIL_WIDTH} from './canvasChrome'
import {insertPromptText} from './PromptLibraryPicker'
import SidebarNameDialog from './SidebarNameDialog'
import CanvasShortcutHelp,{canvasModifier} from './CanvasShortcutHelp'
import {CanvasEditHistory,copyCanvasSelection,pasteCanvasSelection,duplicateCanvasNode} from '../../lib/canvasEditHistory'
import {freeNodePosition,freeNodePositionInView,freeAssetNodePosition,viewportShowing} from '../../lib/canvasPlacement'
import {notifyLibraryChanged} from '../../lib/librarySync'
import {readRememberedLocation,writeLastLocation,MISSED_LOCATION_MESSAGE} from '../../lib/canvasLastLocation'
import {readCanvasUrlRoute,syncCanvasUrlRoute,subscribeCanvasUrlRoute,resolveCanvasRouteLocation,URL_MISSED_LOCATION_MESSAGE} from '../../lib/canvasUrlRoute'
import {writeDraft,readDraft,clearDraft,draftIncluded,mergeDraftDocument} from '../../lib/canvasDraftBackup'
import PendingDeletions from './PendingDeletions'
const ImageAssetEditor=React.lazy(()=>import('../image-editor/ImageAssetEditor'))
import CanvasVideoSplitDialog from './CanvasVideoSplitDialog'
import CanvasNodeMenu from './CanvasNodeMenu'
import AddToCharacterDialog from './AddToCharacterDialog'
import CanvasMoveToFolder from './CanvasMoveToFolder'
import useCanvasMediaStatus from './useCanvasMediaStatus'
import {uploadCanvasLibraryMedia,splitCanvasLibraryVideo,computeBatchUploadProgress,formatUploadBytes,resolveLibraryMedia,lookupMedia,readUploadFolder,writeUploadFolder} from '../../lib/canvasMedia'
import {isMediaAsset,isMediaId,mediaNodeAsset,isDeletedMedia,isTrashedMedia,markDeletedMedia} from '../../lib/canvasMediaStatus'
import MediaPreview,{previewItems} from './MediaPreview'
import {withPreviewPages} from './previewPages'
import DeleteCanvasDialog from './DeleteCanvasDialog'
const CanvasImageAnnotator = React.lazy(() => import('./CanvasImageAnnotator'))
import useCanvasInteractions from './useCanvasInteractions'
import {switchAssetVersion,rotateImageFile,downloadAsset} from '../../lib/canvasAssetVersions'
import CanvasContextMenu from './CanvasContextMenu'
import CanvasDownstreamMenu from './CanvasDownstreamMenu'
import {reorderNodeReferences,reconcileReferenceMentions,insertNodeReferenceAt,removeNodeReference} from '../../lib/canvasReferenceOrder'
import {deriveNodePorts,portAddError,pendingReferenceEdges,removeOverLimitReferences,PORT_KINDS} from '../../lib/canvasPorts'
import {portLayout,tabletPortGap,overLimitMessages,overLimitBlock,portDropAnnouncement} from '../../lib/canvasPortLayout'
import { canConnect, resolveNodeInputs, mediaKind, referenceTokenState, positionalMentionRebinds } from '../../lib/canvasReferences'
import { NODE_WIDTH, NODE_HEIGHT, nodeGeometry, overlapsNode, fitViewport, centerBounds, nodesBounds, LOD_ZOOM, COMPACT_ZOOM, OVERVIEW_ZOOM, resizableNode, clampNodeScale, sameViewport } from './canvasGeometry'
import CanvasPropertiesPanel,{PANEL_MAX,usePropertiesPanelPrefs,canvasContent,multiContent,groupContent,textContent,assetContent,generationContent} from './CanvasPropertiesPanel'
import CanvasNodePrompt,{CanvasPromptDialog,promptPlaceholder} from './CanvasNodePrompt'
import useNodeCharacters from './useNodeCharacters'
import useNodeGeneration,{quickGenerationBlock} from './useNodeGeneration'
import CanvasVideoEstimate,{useCanvasEstimate} from './CanvasVideoEstimate'
import CanvasLibrary from './CanvasLibrary'
import {resolveLibraryItems} from '../../lib/libraryApi'
import { listCanvasProjects, createCanvasProject, renameCanvasProject, listCanvasWorkflows, createCanvasWorkflow, duplicateCanvasWorkflow, getCanvasWorkflow, saveCanvasWorkflow, saveCanvasWorkflowKeepalive, keepaliveBodyFits, getCanvasCapabilities, getCanvasMediaSubtitleMeta, submitCanvasGeneration, cancelCanvasTask, getCanvasTask, getTaskDetail, syncCanvasTasks, fetchVersionSnapshots, getTaskStatuses, getCanvasProviderPreferences, saveCanvasProviderPreferences, selectedProvider, defaultProviderSelection, nodeProvider, deleteCanvasObject, bulkDeleteProjects } from '../../lib/canvasApi'
import { GENERATION_TYPES, applyVersionSnapshot, missingSnapshotIds } from '../../lib/canvasVersionSnapshots'
import { applyBatchParamPatch, BATCH_FIELD_LABELS, homogeneousGenerationType } from '../../lib/canvasBatchParams'
import { canvasShortcutScope, passiveFocusTarget } from '../../lib/canvasShortcutScope'
import { toSelection, selectionOptionId, canvasProviderPreferences, canvasRecentEntry, recentCanvasSelection } from '../../lib/canvasProviderSelection'
import './canvas.css'
import ConfirmDialog from '../ui/ConfirmDialog'
import askConfirm from '../ui/askConfirm'
import './sidebar.css'
import './canvasTheme.css'
import './canvasNodeMedia.css'
import './canvasMobile.css'
import {collectTaskUpdates,applyTaskUpdates,taskSyncPatches,mergeSavedDocument,sameServerDocument} from '../../lib/canvasTaskPolling'
import {isActiveTaskStatus,isBusyTaskStatus,isCancellableTask,isFailureTaskStatus,isGeneratingTaskStatus,isServerTaskStatus,taskStatusLabel,documentTask,sanitizeDocumentTasks,INVALID_STATUS_LABEL} from '../../lib/taskStatus'
import {batchRunPlan,batchReferenceVideos,formatCostRange} from '../../lib/canvasBatchRun'
import useReferenceVideoDurations from './useReferenceVideoDurations'
import {referenceDropError,referenceLimits} from '../../lib/canvasReferenceDrop'
import {PROJECT_ASSET_DRAG} from './AssetTree'
import {EmptyCanvasFlowArt,CanvasFileDropOverlay,isExternalFileDrag} from '../art/CanvasLibraryArt'
import {clipboardFiles} from '../../lib/canvasClipboard'
import {captureVideoFrame,frameFileName,formatFrameTime} from '../../lib/videoFrameCapture'
import {markStaleDownstream,clearStale,serializableDocument} from '../../lib/canvasStaleness'
import TaskDoneNotices from './TaskDoneNotices'
import {arrival,play} from '../../lib/motion.js'
import {useArrivals} from '../../lib/useArrivals.js'
import useCameraGlide from './useCameraGlide'
import {requestTaskCenter} from '../../lib/taskCenterLink'
import {CANVAS_APPLY_PNG_INFO_EVENT,CANVAS_LOCATE_NODE_EVENT,CANVAS_TOGGLE_PROMPTS_EVENT,announceCanvasRailPanel,buildCanvasPngInfoPatch,buildLayerSourceRequest,queueCanvasLocateNode,queueCanvasPngInfo,requestLayerSource,takePendingCanvasLocateNode,takePendingCanvasPngInfo} from '../../lib/canvasBridge'
import {shouldHideTaskEcho,FAILURE_ACTION_LABELS,formatTaskError} from '../../lib/canvasTaskEcho'
import {completionNotices,noteActiveTasks,mergeNotices,baseTitle,titleWithCount,pageInForeground,readSystemSetting,writeSystemSetting,notificationPermission,shouldAskSystem,systemEnabled} from '../../lib/taskDoneNotify'

const fresh = () => ({ version: 1, nodes: [], edges: [], viewport: { x: 100, y: 90, zoom: 1 } })
// P1-CANVAS-WORKFLOW-20261120 (P1-2): keep copied canvas nodes across workflow/project switches within this session.
let sessionClipboard = null
const uid = () => globalThis.crypto?.randomUUID?.() || `n-${Date.now()}-${Math.random().toString(36).slice(2)}`
const labels = { text: '文本', image: '画面生成', video: '视频生成', audio: '音频生成' }
const LAYER_RETURN_EVENT = 'ink-traces:canvas-add-layer-asset'
const LAYER_RETURN_STORAGE_KEY = 'ink-traces.canvas-layer-return.v1'
// V24-W1-URL-POLISH-20261121: leave enough horizontal/vertical room so new nodes never crowd
// existing left/right ports or port labels (canvasPlacement checks gap / 2 clearance per side).
const NODE_PORT_SAFE_GAP = 120
function takeStoredLayerReturn() {
  try {
    const raw = window.sessionStorage.getItem(LAYER_RETURN_STORAGE_KEY)
    if (!raw) return null
    window.sessionStorage.removeItem(LAYER_RETURN_STORAGE_KEY)
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && parsed.asset ? parsed : null
  } catch {
    try { window.sessionStorage.removeItem(LAYER_RETURN_STORAGE_KEY) } catch { /* ignore */ }
    return null
  }
}
export function nextGenerationNodeTitle(nodes = [], type) {
  const base = labels[type]
  if (!base || !['image', 'video', 'audio'].includes(type)) return base || '节点'
  const used = new Set((nodes || []).map(node => String(node?.title || '').trim()))
  const pattern = new RegExp(`^${base}\\s*([1-9]\\d*)$`)
  const numbers = [...used]
    .map(title => pattern.exec(title)?.[1])
    .map(Number)
    .filter(n => Number.isSafeInteger(n) && n < Number.MAX_SAFE_INTEGER - 1)
  let number = Math.max(0, ...numbers) + 1
  while (used.has(`${base} ${number}`)) number += 1
  return `${base} ${number}`
}
const activeTask = isActiveTaskStatus
// CANVAS-INPUT-20261114 #7a: wheel/buttons zoom up to 800%; double-click frames a node at 300% (less when it would not fit).
export const MAX_ZOOM = 8, FOCUS_ZOOM = 3, FOCUS_FILL = .9, FOCUS_MS = 350
// FIX-B2-20261114 #3, CANVAS-LAYOUT-1-20261117: the focused node is framed above the bottom bars, centred
// horizontally, at 300% or less, and never covered. Its settings are in the right properties panel (outside
// the surface), so no room is reserved below the node any more.
export const FOCUS_BOTTOM_BAR = 72, FOCUS_MARGIN = 16
export function focusViewport(node, size) {
  const {width, height} = nodeGeometry(node)
  const top = FOCUS_MARGIN, bottom = size.height - FOCUS_BOTTOM_BAR
  const zoom = Math.max(.2, Math.min(FOCUS_ZOOM, FOCUS_FILL * size.width / width, (bottom - top) / height))
  const nodeTop = top + Math.max(0, (bottom - top - height * zoom) / 2)
  return { zoom, x: size.width / 2 - (node.x + width / 2) * zoom, y: nodeTop - node.y * zoom }
}
// TASK-DONE-NOTIFY-20261114: while the page is hidden, active tasks are still polled (same requests) at this slower cadence so completion reminders can reach a background tab.
export const HIDDEN_POLL_MS = 30000
const messageOf = error => error?.response?.data?.error || error?.message || '操作失败，请重试'

export function uniqueProjectName(projects, base = '未命名项目') {
  const names = new Set((projects || []).map(item => String(item.title ?? item.name ?? '').trim()))
  if (!names.has(base)) return base
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`)) return `${base} ${n}`
}

const MOBILE_GENERATE_KIND_LABEL = { image: '图片', video: '视频', audio: '音频' }

function copyCanvasText(text, onDone) {
  const fallback = () => {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand?.('copy')
      document.body.removeChild(ta)
      if (ok) onDone(true)
    } catch { /* clipboard unavailable */ }
  }
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => onDone(true)).catch(fallback)
    return
  }
  fallback()
}

function MobileCanvasGenerateFooter({ node, estimate, disabledReason, onGenerate }) {
  const label = MOBILE_GENERATE_KIND_LABEL[node.type] || '节点'
  const reasonId = `cv-mobile-sheet-gen-reason-${node.id}`
  const budget = useProjectBudget({ enabled: true, refreshKey: `${node.id}:${node.task?.id || ''}:${node.task?.status || ''}` })
  const warning = evaluateBudgetWarning({ spent: budget?.billable, incoming: estimate, budgetUsd: budget?.budget_usd ?? null })
  return (
    <div className="cv-generation-actions cv-mobile-sheet-gen-footer">
      <div className="cv-pf-estimate">
        <span>费用估算</span>
        <CanvasVideoEstimate estimate={estimate} />
      </div>
      {warning.exceeds && (
        <div className="cv-budget-soft-warning" role="status" data-testid="budget-soft-warning">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{warning.message}</span>
        </div>
      )}
      {disabledReason && (
        <div id={reasonId} className="cv-mobile-edit-reason" role="status" data-testid="generate-disabled-reason">
          <AlertCircle size={13} aria-hidden="true" />
          <span>{disabledReason}</span>
        </div>
      )}
      <button
        type="button"
        className="btn btn-primary btn-block cv-pf-primary cv-generate"
        aria-label={`生成${label}`}
        title={disabledReason ? `无法生成：${disabledReason}` : `生成${label}`}
        aria-describedby={disabledReason ? reasonId : undefined}
        disabled={!!disabledReason}
        onClick={onGenerate}
      >
        <Sparkles size={14} aria-hidden="true" />
        生成{label}
      </button>
    </div>
  )
}

function MobileCanvasGenerationBody({
  node,
  provider,
  providerOptions = [],
  gen,
  inputAssets = [],
  resultUnknown,
  errorMessage = '',
  subtitleMeta = null,
  onDownloadSubtitle = null,
  onChange,
  onGenerate,
  onCancelTask,
  cancellingTaskIds,
  groupRunActive = false,
  onReorderReferences,
  onRemoveReference,
  onPreviewReference,
  onClearReferences,
  portWarnings = [],
  overLimitCount = 0,
  onRemoveOverLimit,
  onAddReference,
  onUpload,
  onLinkTask,
  onOpenTask,
  onDismissStale,
  onOrganizeGroup,
  focusSection = '',
}) {
  const [taskNumber, setTaskNumber] = useState('')
  const [copied, setCopied] = useState(false)
  const [errorCopied, setErrorCopied] = useState(false)
  const [errorExpanded, setErrorExpanded] = useState(false)
  const [regenerateConfirm, setRegenerateConfirm] = useState(false)
  const [activeSection, setActiveSection] = useState(focusSection || '')
  const rootRef = useRef(null)

  const {
    params,
    model,
    spec,
    ratio,
    unsupported,
    videoParamError = '',
    frames,
    imageAdapter,
    imageMetadata,
    imageDimensions,
    imageIssues,
    audioParams,
    audioIssue,
    audioPromptIssue = null,
    failure,
    failureClass,
    disabledReason,
  } = gen

  const task = node.task
  const selection = node.providerSelection
  const selectionId = provider ? provider.id : selectionOptionId(selection)

  useEffect(() => {
    setErrorExpanded(false)
    setErrorCopied(false)
    setCopied(false)
  }, [node.id, task?.id, task?.error])

  useEffect(() => {
    if (!errorCopied) return undefined
    const timer = setTimeout(() => setErrorCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [errorCopied])

  useEffect(() => {
    setActiveSection(focusSection || '')
  }, [focusSection, node.id])

  useEffect(() => {
    if (!activeSection || !rootRef.current) return undefined
    const target = rootRef.current.querySelector(`[data-param-section="${CSS.escape(activeSection)}"]`)
    if (!target) return undefined
    const frame = requestAnimationFrame(() => {
      target.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
  }, [activeSection, node.id])

  const setParam = (key, value) => onChange({ params: { ...params, [key]: value } })
  const handleProviderChange = nextId => {
    const chosen = providerOptions.find(option => option.id === nextId)
    if (!chosen) return
    const next = node.type === 'video' ? videoProviderSwitchParams(chosen, params) : null
    onChange({ providerSelection: toSelection(chosen), ...(next ? { params: next } : {}) })
  }

  const focusFieldSection = targetField => {
    const map = {
      output_format: 'format',
      ratio: 'ratio',
      resolution: 'resolution',
      model: node.type === 'image' ? 'provider' : 'model',
      provider: 'provider',
      references: 'references',
    }
    const mapped = map[targetField] || (node.type === 'image' ? 'ratio' : 'provider')
    setActiveSection(mapped)
  }

  const providerSelectionState = {
    options: providerOptions,
    selectValue: selectionId,
    staleOptionLabel: selectionId && !provider ? '原接口已停用或不可用' : '',
    unavailableReason: !provider
      ? (selection ? '节点所选接口已停用或不可用，请重新选择。' : '请先为节点选择接口。')
      : '',
  }

  const recovery = task && (task.status === 'unknown' || (task.status === 'submitting' && !task.id))
  const inFlight = Boolean(task && isGeneratingTaskStatus(task.status))
  const cancellable = isCancellableTask(task) && !resultUnknown
  const cancelling = cancellable && Boolean(cancellingTaskIds?.has(Number(task.id)))
  const rawError = failure ? sanitizeErrorText(formatTaskError(task?.error) || '') : ''
  const errorDisplayText = rawError || '服务端未返回失败原因'
  const isLongError = Boolean(rawError) && (rawError.length > 140 || rawError.split(/\r?\n/).length > 3)
  const failureFocus = useCanvasFailureFocus()
  const historical = historicalFailureFor(failureFocus, node, { currentParams: params, ratio: ratio.value })
  const decodedHint = failure
    ? decodeProviderError(task?.error, {
        resultUnknown,
        status: task?.status,
        failureCategory: failureClass?.category || '',
        nodeType: node.type,
        ratio: ratio.value,
        params,
      })
    : null
  const hasAudioSubtitle = node.type === 'audio' && Boolean(subtitleMeta?.has_subtitle && subtitleMeta?.download_url)
  const subtitleFormatText = String(subtitleMeta?.subtitle_format || 'srt').trim().toUpperCase()

  const videoResolution = params.resolution || '720p'
  const videoOutputFormat = params.output_format || 'mp4'
  const videoOutputFormats = spec?.outputFormats || ['mp4']
  const videoMode = params.video_mode || 'reference'
  const normalizedTaskType = normalizeVideoTaskType(params.omni_reference_task_type || 'auto')
  const referenceVideos = inputAssets.filter(asset => asset?.kind === 'video')
  const videoGuardrail = node.type === 'video'
    ? videoAdaptiveRatioGuardrail({
        model,
        ratio: ratio.value,
        duration: params.duration ?? 5,
        videoMode: params.video_mode,
        params,
        referenceVideos,
        prompt: node.text || '',
      })
    : null
  const allVideoDurations = node.type === 'video' ? videoDurations(model) : []
  const fixedVideoDurations = allVideoDurations.filter(v => v !== VIDEO_AUTO_DURATION)
  const videoSupportsAutoDuration = allVideoDurations.includes(VIDEO_AUTO_DURATION)
  const videoResOptions = (() => {
    const allowed = spec?.resolutions || [videoResolution]
    const list = allowed.map(v => ({ value: v, label: videoResolutionLabel(v) }))
    if (spec && !allowed.includes(videoResolution)) {
      list.unshift({ value: videoResolution, label: `${videoResolutionLabel(videoResolution)}（不支持）`, disabled: true })
    }
    return list
  })()
  const videoFormatOptions = (() => {
    const list = videoOutputFormats.map(v => ({ value: v, label: videoOutputFormatLabel(v) }))
    if (!videoOutputFormats.includes(videoOutputFormat)) {
      list.unshift({ value: videoOutputFormat, label: `${videoOutputFormatLabel(videoOutputFormat)}（不支持）`, disabled: true })
    }
    return list
  })()

  const audioModelOptions = provider?.models?.length
    ? provider.models
    : CUPSY_AUDIO_MODELS.map(id => ({ id, name: audioModelLabel(id) }))
  const isSeedAudio15 = audioParams.model === SEED_AUDIO_15
  const audioFormatList = audioFormatOptions(audioParams.model)
  const audioSampleRates = audioSampleRateOptions(audioParams.model, audioParams.output_format)
  const audioOggLocked = Boolean(isSeedAudio15 && audioParams.output_format === 'ogg_opus')
  const audioSpeakerLabel = AUDIO_SPEAKERS.find(item => item.value === audioParams.speaker)?.label || audioParams.speaker || '模型自动'

  return (
    <div ref={rootRef} className="cv-mobile-gen-body" data-testid="mobile-canvas-generation-params">
      {(inFlight || failure || historical || node.upstreamStale || recovery || hasAudioSubtitle) && (
        <section className="cv-mobile-param-group" aria-label="节点状态">
          <div className="cv-mobile-param-group-head">状态</div>
          {inFlight && (
            <div className="cv-task-active" data-testid="panel-task-active" data-task-status={task.status}>
              <div className="cv-task-active-head">
                <span className="cv-task-active-meta">
                  <strong>{taskStatusLabel(task.status)}</strong>
                  {task.id && onOpenTask && (
                    <button type="button" className="cv-prop-link" title={`在任务中心查看 #${task.id}`} onClick={() => onOpenTask(task)}>#{task.id}</button>
                  )}
                  {task.id && !onOpenTask && <span>#{task.id}</span>}
                </span>
                {cancellable && onCancelTask && (
                  <button type="button" className="btn btn-secondary btn-sm cv-cancel-task" data-testid="panel-cancel-task" disabled={cancelling} onClick={() => onCancelTask(node.id)}>
                    {cancelling ? '取消中…' : '取消任务'}
                  </button>
                )}
                {task.status === 'cancel_requested' && (
                  <button type="button" className="btn btn-secondary btn-sm cv-cancel-task" data-testid="panel-cancel-task" disabled>取消中</button>
                )}
              </div>
              {task.status === 'submitting' && <p className="cv-task-active-note">正在提交到服务端，尚未取得任务编号，暂不可取消。</p>}
              {task.status === 'cancel_requested' && <p className="cv-task-active-note">已请求取消，等待执行器停止；若请求已发往外部服务，可能仍会产生部分费用。</p>}
              {cancellable && groupRunActive && <p className="cv-task-active-note">该节点属于运行中节点组；单节点取消将阻断其下游节点，其他分支继续运行。</p>}
            </div>
          )}
          {failure && (
            <div className={`cv-task-failure ${resultUnknown || task.status === 'unknown' ? 'is-unknown' : ''}`} role={errorMessage && errorMessage === task.error ? undefined : 'alert'} data-testid="node-task-error">
              <strong>
                {resultUnknown ? '结果未知，可能已计费' : task.status === 'unknown' ? '提交结果未知' : (failureClass?.label || '生成失败')}
                {(resultUnknown || task.status === 'unknown') && <span> · 请求可能已发出，请先核查；不会自动重试</span>}
              </strong>
              {failureClass?.hint && <p className="cv-task-failure-hint" data-testid="panel-failure-hint" data-failure-category={failureClass.category || undefined}>{failureClass.hint}</p>}
              {decodedHint && (
                <div className="cv-provider-error-hint" data-testid="panel-provider-error-hint" data-hint-code={decodedHint.code}>
                  <span className="cv-provider-error-hint-title"><AlertTriangle size={13} aria-hidden="true" />{decodedHint.title}</span>
                  <p className="cv-provider-error-hint-text">{decodedHint.suggestion}</p>
                  <div className="cv-provider-error-hint-actions">
                    {decodedHint.quickFix && (
                      <button type="button" className="btn btn-secondary btn-sm" data-testid="panel-error-quickfix" onClick={() => { onChange({ params: { ...params, ...decodedHint.quickFix.patch } }); focusFieldSection(decodedHint.targetField) }}>
                        {decodedHint.quickFix.label}
                      </button>
                    )}
                    {decodedHint.targetField && (
                      <button type="button" className="btn btn-ghost btn-sm" data-testid="panel-error-locate" onClick={() => focusFieldSection(decodedHint.targetField)}>定位参数</button>
                    )}
                  </div>
                </div>
              )}
              <p className={`cv-task-failure-raw ${isLongError ? (errorExpanded ? 'is-expanded' : 'is-clamped') : ''}`} data-testid="panel-error-raw" title={rawError || undefined}>{errorDisplayText}</p>
              <div className="cv-task-failure-tools">
                {isLongError && (
                  <button type="button" data-testid="panel-error-expand" aria-expanded={errorExpanded} onClick={() => setErrorExpanded(v => !v)}>
                    {errorExpanded ? <><ChevronUp size={12} aria-hidden="true" />收起完整错误</> : <><ChevronDown size={12} aria-hidden="true" />展开完整错误</>}
                  </button>
                )}
                <button type="button" data-testid="panel-copy-error" aria-label="复制错误信息" onClick={() => copyCanvasText(errorDisplayText, setErrorCopied)}>
                  {errorCopied ? <><Check size={12} aria-hidden="true" />已复制错误信息</> : <><Copy size={12} aria-hidden="true" />复制错误信息</>}
                </button>
              </div>
              {failureClass && failureClass.action !== 'none' && (
                <div className="cv-task-failure-actions">
                  {failureClass.action === 'regenerate_confirm' && (
                    <button type="button" className="btn btn-secondary btn-sm" data-testid="panel-failure-action" data-action="regenerate_confirm" disabled={!!disabledReason} onClick={() => setRegenerateConfirm(true)}>
                      {FAILURE_ACTION_LABELS.regenerate_confirm}
                    </button>
                  )}
                  {failureClass.action === 'edit_params' && (
                    <button type="button" className="btn btn-secondary btn-sm" data-testid="panel-failure-action" data-action="edit_params" onClick={() => focusFieldSection('ratio')}>
                      {FAILURE_ACTION_LABELS.edit_params}
                    </button>
                  )}
                  {failureClass.action === 'check_task' && task.id && (
                    <button type="button" className="btn btn-secondary btn-sm" data-testid="panel-failure-action" data-action="check_task" onClick={() => onOpenTask?.(task)}>
                      {FAILURE_ACTION_LABELS.check_task}
                    </button>
                  )}
                </div>
              )}
              {task.id && (
                <span className="cv-task-check">
                  任务 #{task.id} · 可在任务记录中按编号核查
                  <button type="button" aria-label={`复制任务编号 ${task.id}`} onClick={() => copyCanvasText(String(task.id), setCopied)}>
                    <Copy size={12} />{copied ? '已复制' : '复制编号'}
                  </button>
                </span>
              )}
            </div>
          )}
          {historical && (
            <div className="cv-task-failure is-historical" data-testid="panel-historical-failure" data-task-id={historical.taskId}>
              <strong>{historical.title} · 任务 #{historical.taskId}（非最新任务）</strong>
              <p className="cv-task-failure-hint">这是从任务中心定位来的历史失败；修正只改节点参数，不会自动生成。</p>
              {historical.hint && <p className="cv-task-failure-hint">{historical.hint}</p>}
              {historical.decoded && (
                <div className="cv-provider-error-hint" data-testid="panel-historical-error-hint" data-hint-code={historical.decoded.code}>
                  <span className="cv-provider-error-hint-title"><AlertTriangle size={13} aria-hidden="true" />{historical.decoded.title}</span>
                  <p className="cv-provider-error-hint-text">{historical.decoded.suggestion}</p>
                  <div className="cv-provider-error-hint-actions">
                    {historical.decoded.quickFix && (
                      <button type="button" className="btn btn-secondary btn-sm" data-testid="panel-historical-quickfix" onClick={() => { onChange({ params: { ...params, ...historical.decoded.quickFix.patch } }); focusFieldSection(historical.decoded.targetField) }}>
                        {historical.decoded.quickFix.label}
                      </button>
                    )}
                    {historical.decoded.targetField && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => focusFieldSection(historical.decoded.targetField)}>定位参数</button>
                    )}
                  </div>
                </div>
              )}
              <p className="cv-task-failure-raw is-clamped">{historical.rawError || '服务端未返回失败原因'}</p>
              <div className="cv-task-failure-tools">
                {onOpenTask && <button type="button" onClick={() => onOpenTask({ id: historical.taskId })}>在任务中心查看 #{historical.taskId}</button>}
                <button type="button" data-testid="panel-historical-dismiss" onClick={clearCanvasFailureFocus}>收起</button>
              </div>
            </div>
          )}
          {node.upstreamStale && (
            <div className="cv-stale-notice" role="status">
              <span>上游已更新：此节点的结果基于旧输入，重新生成成功后标记消失；不会自动生成。</span>
              {onDismissStale && <button type="button" onClick={onDismissStale}>忽略标记</button>}
            </div>
          )}
          {recovery && (
            <div className="cv-task-recovery">
              <span>请核查并关联已有任务，不会重新生成。</span>
              <label>
                本地任务编号
                <input type="number" min="1" inputMode="numeric" value={taskNumber} onChange={e => setTaskNumber(e.target.value)} />
              </label>
              <button type="button" disabled={!taskNumber} onClick={() => onLinkTask(taskNumber)}>关联已有任务</button>
            </div>
          )}
          {hasAudioSubtitle && (
            <div className="cv-pf-buttons cv-audio-subtitle-row" data-testid="panel-audio-subtitle">
              <a
                className="btn btn-secondary btn-sm"
                href={subtitleMeta.download_url}
                download
                data-testid="panel-download-subtitle"
                aria-label={`下载字幕 (${subtitleFormatText})`}
                onClick={event => {
                  if (onDownloadSubtitle) {
                    event.preventDefault()
                    onDownloadSubtitle()
                  }
                }}
              >
                <Download size={13} aria-hidden="true" />
                下载字幕 ({subtitleFormatText})
              </a>
            </div>
          )}
        </section>
      )}

      <div className="cv-mobile-params-section">
        {node.type === 'image' ? (
          <>
            <MobileImageParams
              compact
              providerSelectionState={providerSelectionState}
              capabilitiesReady
              onProviderChange={handleProviderChange}
              provider={imageAdapter || 'ark'}
              model={provider?.capability_model || provider?.model || ''}
              params={params}
              onChange={next => onChange({ params: { ...params, ...next } })}
              references={imageMetadata.references}
              dimensions={imageDimensions}
              issues={imageIssues}
              highlightSection={activeSection}
            />
            {imageMetadata.error && (
              <div className="mp-inline-alert" role="status">
                <AlertCircle size={13} aria-hidden="true" />
                <span>{imageMetadata.error}</span>
              </div>
            )}
          </>
        ) : node.type === 'video' ? (
          <MobileParamForm
            key={node.id}
            compact
            testId="mobile-canvas-video-params"
            provider={providerSelectionState}
            highlight={activeSection}
            warning={videoGuardrail ? 'ratio' : ''}
          >
            <MobileParamSection sectionKey="provider" title="接口" valueSummary={activeProviderShortLabel(providerSelectionState)} highlighted={activeSection === 'provider'}>
              <MobileProviderChips
                label="视频接口"
                ariaLabel="节点生成接口"
                options={providerSelectionState.options}
                value={providerSelectionState.selectValue}
                ready
                staleLabel={providerSelectionState.staleOptionLabel}
                unavailableReason={providerSelectionState.unavailableReason}
                getSubtitle={getVideoProviderSubtitle}
                onChange={handleProviderChange}
              />
            </MobileParamSection>

            {provider?.models?.length > 0 && (
              <MobileParamSection
                sectionKey="model"
                title="模型"
                valueSummary={provider.models.find(m => m.id === model)?.name || model}
                highlighted={activeSection === 'model'}
              >
                <MobileOptionPills
                  ariaLabel="视频模型"
                  options={provider.models.map(m => ({ value: m.id, label: m.id === SEEDANCE_25_MODERATED ? '2.5 · 加强审核' : m.name }))}
                  value={model}
                  layout="equal"
                  onChange={value => onChange({ params: canvasVideoModelParams(value, params) })}
                />
                {unsupported && (
                  <div className="mp-inline-alert" role="status">
                    <AlertCircle size={13} aria-hidden="true" />
                    <span>当前接口不支持原模型，请选择受支持的模型；原参数已保留。</span>
                  </div>
                )}
              </MobileParamSection>
            )}

            <MobileParamSection
              sectionKey="mode"
              title="生成模式"
              valueSummary={videoMode === 'keyframe' ? '首尾帧' : '全能参考'}
              highlighted={activeSection === 'mode'}
            >
              <MobileOptionPills
                ariaLabel="视频生成模式"
                note={isKlingModel(model) ? KLING_NOTE : ''}
                options={[
                  ...(isKlingModel(model) ? [] : [{ value: 'reference', label: '全能参考' }]),
                  { value: 'keyframe', label: '首尾帧' },
                ]}
                value={videoMode}
                layout="equal"
                onChange={value => setParam('video_mode', value)}
              />
            </MobileParamSection>

            {provider?.provider === 'cupsy' && (
              <MobileParamSection
                sectionKey="taskType"
                title="任务类型"
                valueSummary={VIDEO_TASK_TYPE_LABELS[normalizedTaskType]}
                highlighted={activeSection === 'taskType'}
              >
                <MobileOptionPills
                  ariaLabel="任务类型"
                  options={[
                    { value: 'auto', label: VIDEO_TASK_TYPE_LABELS.auto },
                    { value: 'reference', label: VIDEO_TASK_TYPE_LABELS.reference },
                    { value: 'edit', label: VIDEO_TASK_TYPE_LABELS.edit },
                    { value: 'extend', label: VIDEO_TASK_TYPE_LABELS.extend },
                  ]}
                  value={normalizedTaskType}
                  disabled={videoMode === 'keyframe'}
                  note={videoMode === 'keyframe' ? '仅全能参考模式可用任务类型；切换模式后即可选择' : ''}
                  layout="equal"
                  onChange={nextType => {
                    const normalized = normalizeVideoTaskType(nextType)
                    onChange({ params: { ...params, omni_reference_task_type: normalized, ...videoTaskTypeChangePatch(model, normalized) } })
                  }}
                />
              </MobileParamSection>
            )}

            <MobileParamSection
              sectionKey="ratio"
              title="画幅比例"
              valueSummary={formatRatioShortLabel(ratio.value)}
              highlighted={activeSection === 'ratio'}
            >
              <MobileRatioGrid
                ratios={VIDEO_RATIOS}
                value={ratio.value}
                disabled={ratio.locked}
                lockedHint={ratio.locked ? `${videoModelLabel(model)} 首尾帧模式自动保持首帧比例` : ''}
                ariaLabel="视频画幅"
                onChange={value => setParam('ratio', value)}
              />
              {videoGuardrail && (
                <div
                  className={`mp-guardrail ${videoGuardrail.required ? 'is-required' : ''}`}
                  role="status"
                  data-testid="video-adaptive-guardrail"
                  data-severity={videoGuardrail.required ? 'required' : 'advisory'}
                  data-reason={videoGuardrail.reason}
                >
                  <div className="mp-guardrail-head">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>{videoGuardrail.message}</span>
                  </div>
                  <button
                    type="button"
                    className="mp-guardrail-btn"
                    data-testid="video-switch-adaptive"
                    onClick={() => onChange({ params: { ...params, ...(videoGuardrail.patch || { ratio: 'adaptive' }) } })}
                  >
                    {videoGuardrail.actionLabel}
                  </button>
                </div>
              )}
            </MobileParamSection>

            <MobileParamSection
              sectionKey="duration"
              title="时长"
              valueSummary={(params.duration ?? 5) === VIDEO_AUTO_DURATION ? '自动' : `${params.duration ?? 5}s`}
              highlighted={activeSection === 'duration'}
            >
              <MobileDurationStrip
                durations={fixedVideoDurations}
                value={params.duration ?? 5}
                includeAuto={videoSupportsAutoDuration}
                autoLabel="自动"
                ariaLabel="视频时长"
                onChange={value => setParam('duration', Number(value))}
              />
            </MobileParamSection>

            <MobileParamSection
              sectionKey="resolution"
              title="分辨率"
              valueSummary={videoResolutionLabel(videoResolution)}
              highlighted={activeSection === 'resolution'}
            >
              <MobileOptionPills
                ariaLabel="视频分辨率"
                options={videoResOptions}
                value={videoResolution}
                layout="equal"
                onChange={value => setParam('resolution', value)}
              />
            </MobileParamSection>

            {(videoOutputFormats.length > 1 || !videoOutputFormats.includes(videoOutputFormat)) && (
              <MobileParamSection
                sectionKey="format"
                title="输出格式"
                valueSummary={videoOutputFormatLabel(videoOutputFormat)}
                highlighted={activeSection === 'format'}
              >
                <MobileOptionPills
                  ariaLabel="视频输出格式"
                  options={videoFormatOptions}
                  value={videoOutputFormat}
                  layout="equal"
                  onChange={value => setParam('output_format', value)}
                />
              </MobileParamSection>
            )}

            {!isKlingModel(model) && <MobileParamSection sectionKey="options" title="附加选项" valueSummary={params.generate_audio === false ? '静音' : '有声'} highlighted={activeSection === 'options'}>
              <MobileSwitchGrid
                items={[
                  {
                    id: `cv-mobile-video-audio-${node.id}`,
                    label: '输出音频',
                    hint: params.generate_audio === false ? '静音视频' : '同步配音/音效',
                    checked: params.generate_audio === undefined || params.generate_audio === true,
                    onChange: checked => setParam('generate_audio', checked),
                  },
                  ...(model === SEEDANCE_26 ? [{
                    id: `cv-mobile-video-watermark-${node.id}`,
                    label: '视频水印',
                    checked: params.watermark === true,
                    onChange: checked => setParam('watermark', checked),
                  }] : []),
                ]}
              />
            </MobileParamSection>}

            {videoParamError && (
              <div className="mp-inline-alert" role="status" data-testid="video-param-issue">
                <AlertCircle size={13} aria-hidden="true" />
                <span>{videoParamError}；原参数已保留，请重新选择受支持的参数。</span>
              </div>
            )}
          </MobileParamForm>
        ) : (
          <MobileParamForm
            key={node.id}
            compact
            testId="mobile-canvas-audio-params"
            provider={providerSelectionState}
            highlight={activeSection}
            warning={audioIssue || audioPromptIssue ? 'options' : ''}
          >
            <MobileParamSection sectionKey="provider" title="接口" valueSummary={activeProviderShortLabel(providerSelectionState)} highlighted={activeSection === 'provider'}>
              <MobileProviderChips
                label="音频接口"
                ariaLabel="节点生成接口"
                options={providerSelectionState.options}
                value={providerSelectionState.selectValue}
                ready
                staleLabel={providerSelectionState.staleOptionLabel}
                unavailableReason={providerSelectionState.unavailableReason}
                getSubtitle={option => audioModelLabel(option.model || CUPSY_AUDIO_MODELS[0])}
                onChange={handleProviderChange}
              />
            </MobileParamSection>

            <MobileParamSection
              sectionKey="model"
              title="模型"
              valueSummary={audioModelLabel(audioParams.model)}
              highlighted={activeSection === 'model'}
            >
              <MobileOptionPills
                ariaLabel="音频模型"
                options={audioModelOptions.map(m => ({ value: m.id, label: m.name }))}
                value={audioParams.model}
                layout="equal"
                onChange={value => setParam('model', value)}
              />
            </MobileParamSection>

            <MobileParamSection
              sectionKey="speaker"
              title="预设声线"
              valueSummary={audioSpeakerLabel}
              highlighted={activeSection === 'speaker'}
            >
              <MobileOptionPills
                ariaLabel="音频预设声线"
                options={AUDIO_SPEAKERS}
                value={audioParams.speaker}
                layout="scrollable"
                onChange={value => setParam('speaker', value)}
              />
            </MobileParamSection>

            <MobileParamSection
              sectionKey="format"
              title="输出格式"
              valueSummary={AUDIO_OUTPUT_FORMATS.find(item => item.value === audioParams.output_format)?.label || String(audioParams.output_format).toUpperCase()}
              highlighted={activeSection === 'format'}
            >
              <MobileOptionPills
                ariaLabel="音频格式"
                options={audioFormatList}
                value={audioParams.output_format}
                note={audioParams.output_format === 'pcm' ? 'PCM 原始音频不支持浏览器直接播放，生成后请下载使用' : ''}
                layout={audioFormatList.length > 3 ? 'grid2' : 'equal'}
                onChange={nextFormat => onChange({
                  params: {
                    ...params,
                    output_format: nextFormat,
                    ...(isSeedAudio15 && nextFormat === 'ogg_opus' ? { sample_rate: 48000 } : {}),
                  },
                })}
              />
            </MobileParamSection>

            <MobileParamSection
              sectionKey="sampleRate"
              title="采样率"
              valueSummary={formatAudioSampleRateShort(audioParams.sample_rate)}
              highlighted={activeSection === 'sampleRate'}
            >
              <MobileOptionPills
                ariaLabel="音频采样率"
                options={audioSampleRates.map(rate => ({ value: rate, label: formatAudioSampleRateShort(rate) }))}
                value={Number(audioParams.sample_rate)}
                disabled={audioOggLocked}
                note={audioOggLocked ? 'Seed Audio 1.5 的 OGG Opus 固定使用 48 kHz' : ''}
                layout={audioSampleRates.length === 1 ? 'equal' : 'grid3'}
                onChange={rate => setParam('sample_rate', Number(rate))}
              />
            </MobileParamSection>

            <MobileParamSection sectionKey="options" title="附加选项" valueSummary={audioParams.enable_subtitle ? '生成字幕' : '仅音频'} highlighted={activeSection === 'options'}>
              <MobileSwitchGrid
                items={[
                  {
                    id: `cv-mobile-audio-sub-${node.id}`,
                    label: '生成字幕',
                    hint: audioParams.enable_subtitle ? '输出时间轴字幕' : '仅音频',
                    checked: audioParams.enable_subtitle === true,
                    onChange: checked => setParam('enable_subtitle', checked),
                  },
                ]}
              />
              {isSeedAudio15 && audioParams.enable_subtitle === true && (
                <div className="mp-sub-field">
                  <div className="mp-section-head">
                    <span className="mp-section-title">字幕格式</span>
                    <span className="mp-section-summary">{String(audioParams.subtitle_format || 'srt').toUpperCase()}</span>
                  </div>
                  <MobileOptionPills
                    ariaLabel="字幕格式"
                    options={AUDIO_SUBTITLE_FORMATS}
                    value={audioParams.subtitle_format}
                    layout="equal"
                    onChange={value => setParam('subtitle_format', value)}
                  />
                </div>
              )}
              <p className="mp-field-note" data-testid="audio-model-note">
                {isSeedAudio15
                  ? '时长由内容决定，最长 360 秒。支持 1 张图片，或最多 6 段音频/声线 + 1 段视频对轨。'
                  : '时长由内容决定，最长 120 秒。预设声线不能与图片参考同时使用。'}
              </p>
              {(audioIssue || audioPromptIssue) && (
                <div className="mp-inline-alert" role="status" data-testid="audio-param-issue">
                  <AlertCircle size={13} aria-hidden="true" />
                  <span>{audioIssue || audioPromptIssue}</span>
                </div>
              )}
            </MobileParamSection>
          </MobileParamForm>
        )}
      </div>

      <section
        data-param-section="references"
        className={`cv-mobile-param-group cv-mobile-refs-section ${activeSection === 'references' ? 'is-highlighted' : ''}`}
        aria-label="参考素材"
      >
        <div className="cv-mobile-refs-head">
          <span className="cv-mobile-param-group-head">参考{inputAssets.length ? `（${inputAssets.length}）` : ''}</span>
          <div className="cv-mobile-refs-head-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onAddReference}>
              <Plus size={14} aria-hidden="true" />
              添加参考
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onUpload}>
              <Upload size={14} aria-hidden="true" />
              上传
            </button>
          </div>
        </div>
        {inputAssets.length > 0 ? (
          <ReferenceThumbnails
            assets={inputAssets}
            frames={frames}
            onReorder={onReorderReferences}
            onRemove={onRemoveReference}
            onPreview={onPreviewReference}
          />
        ) : (
          <p className="mp-field-note">点击「添加参考」选择画布节点或素材库文件</p>
        )}
        {portWarnings.length > 0 && (
          <div className="cv-reference-warning cv-port-limit" role="status" data-testid="reference-over-limit">
            <span>{portWarnings.join('；')}。超出的参考已标红，生成已禁用；不会自动删除。</span>
            {overLimitCount > 0 && onRemoveOverLimit && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onRemoveOverLimit}>
                移除超出的 {overLimitCount} 个参考
              </button>
            )}
          </div>
        )}
        {node.referenceGroups?.map(group => <small key={group.id}>旧素材组：{group.title}</small>)}
        {node.type === 'video' && params.video_mode === 'keyframe' && frames.issues.length > 0 && (
          <div className="cv-panel-frames">
            {frames.issues.map(issue => <span key={issue} role="status">{issue}</span>)}
          </div>
        )}
        {(inputAssets.length > 0 || onOrganizeGroup) && (
          <div className="cv-mobile-refs-footer">
            {onOrganizeGroup && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOrganizeGroup}>
                <LayoutGrid size={14} aria-hidden="true" />
                整理首尾帧组
              </button>
            )}
            {inputAssets.length > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClearReferences}>
                <Trash2 size={14} aria-hidden="true" />
                清空所有参考
              </button>
            )}
          </div>
        )}
      </section>

      {regenerateConfirm && (
        <ConfirmDialog
          className="canvas-studio-confirm"
          title="确认重新生成？"
          danger
          confirmLabel="确认重新生成（会再次计费）"
          onClose={() => setRegenerateConfirm(false)}
          onConfirm={() => { setRegenerateConfirm(false); onGenerate() }}
        >
          <p>{failureClass?.hint || '上次生成失败。'}</p>
          <p>重新生成会按当前提示词与参数<strong>提交新任务并再次计费</strong>；不会自动重试。</p>
        </ConfirmDialog>
      )}
    </div>
  )
}
export default function CanvasStudio({ notify, providerRevision = 0,  beforeLeaveRef }) {
  const [sidebarRename,setSidebarRename]=useState(null)
  const [workflows, setWorkflows] = useState([])
  const [projects, setProjects] = useState([])
  const [surfaceSize, setSurfaceSize] = useState({width:1000,height:700})
  const [projectId, setProjectId] = useState(null)
  const projectIdRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [generationCount, setGenerationCount] = useState(0)
  const [ioCount, setIoCount] = useState(0)
  const ioRef = useRef(0), navigationRef = useRef(false)
  const [renameDraft, setRenameDraft] = useState(null), [renameMode, setRenameMode] = useState('rename')
  const renameInputRef = useRef(null), titleInputRef = useRef(null)
  const renameOpen = renameDraft !== null
  // The sidebar menu restores focus to its trigger when it unmounts; focus the name field after that.
  useEffect(() => { if (!renameOpen) return; const frame = requestAnimationFrame(() => { renameInputRef.current?.focus(); renameInputRef.current?.select() }); return () => cancelAnimationFrame(frame) }, [renameOpen])
  const [workflow, setWorkflow] = useState(null)
  const [doc, setDoc] = useState(fresh)
  const [title, setTitle] = useState('未命名画布')
  const [selectedEdge, setSelectedEdge] = useState(null)
  const [connection, setConnection] = useState(null), [portHover, setPortHover] = useState(null)
  const [contextMenu,setContextMenu] = useState(null)
  const [downstreamMenu,setDownstreamMenu] = useState(null)
  const [pendingDeletions,setPendingDeletions]=useState(false)
  const [nodeMenu,setNodeMenu]=useState(null),[preview,setPreview]=useState(null),[historyNode,setHistoryNode]=useState(null),[compareNodeId,setCompareNodeId]=useState(null),[annotation,setAnnotation]=useState(null),[deletion,setDeletion]=useState(null),[assetRefresh,setAssetRefresh]=useState(0),[mediaRefresh,setMediaRefresh]=useState(0)
  // VERSION-SNAPSHOT-20261123: runtime cache of legacy version snapshots fetched on demand (media_id -> snapshot | null).
  const [fetchedVersionSnapshots, setFetchedVersionSnapshots] = useState({})
  const fetchedSnapshotsRef = useRef({}), snapshotInflightRef = useRef(new Map())
  // CUPSY-AUDIO-15: runtime cache of audio result subtitle metadata keyed by media asset id.
  const [audioSubtitleCache, setAudioSubtitleCache] = useState({})
  const audioSubtitleCacheRef = useRef({}), audioSubtitleInflightRef = useRef(new Map())
  const [ledgerOpen,setLedgerOpen]=useState(false),[sequencePreviewOpen,setSequencePreviewOpen]=useState(false),[exportPackOpen,setExportPackOpen]=useState(false)
  const [shotProposal,setShotProposal]=useState(null),[shotPick,setShotPick]=useState(null)
  const [saveTemplateState,setSaveTemplateState]=useState(null),[saveTemplateBusy,setSaveTemplateBusy]=useState(false),[saveTemplateError,setSaveTemplateError]=useState('')
  const [applyTemplateAnchor,setApplyTemplateAnchor]=useState(undefined),[templatesList,setTemplatesList]=useState([]),[templatesLoading,setTemplatesLoading]=useState(false),[templateBusyId,setTemplateBusyId]=useState(null),[templateError,setTemplateError]=useState(''),[templateWarning,setTemplateWarning]=useState(null)
  const annotationOwner=useRef(null),replacementOwner=useRef(null),replacementInput=useRef(null),historyReturn=useRef(null),compareReturn=useRef(null)
  const uploadPoint = useRef(null), lastPointer = useRef(null), pendingKeyPaste = useRef(false)
  // CANVAS-INPUT-20261114 #2: drag-to-connect from an output port (runtime only, never saved).
  const [portDrag,setPortDrag] = useState(null), portDragRef = useRef(null), suppressPortClick = useRef(false)
  const [tool, setTool] = useState('select')
  const editHistory=useRef(new CanvasEditHistory()),clipboard=useRef(sessionClipboard),pasteCount=useRef(0),editCommands=useRef(null)
  const [historyRevision,setHistoryRevision]=useState(0),[shortcutsOpen,setShortcutsOpen]=useState(false),[moreMenu,setMoreMenu]=useState(null),moreTrigger=useRef(null)
  const [fileDragging,setFileDragging]=useState(false),fileDragDepth=useRef(0)
  const [uploadProgress,setUploadProgress]=useState(null)
  useEffect(()=>{
    const resetFileDrag=()=>{fileDragDepth.current=0;setFileDragging(false)}
    window.addEventListener('dragend',resetFileDrag);window.addEventListener('drop',resetFileDrag)
    return()=>{window.removeEventListener('dragend',resetFileDrag);window.removeEventListener('drop',resetFileDrag)}
  },[])
  const refreshHistory=()=>setHistoryRevision(value=>value+1)
  const [saveState, setSaveState] = useState('尚未创建')
  const [libraryTarget, setLibraryTarget] = useState(null),libraryOwner=useRef(null),[replaceOwner,setReplaceOwner]=useState(null),[characterTarget,setCharacterTarget]=useState(null),[movingAssets,setMovingAssets]=useState(null),movingOpener=useRef(null),[revealMedia,setRevealMedia]=useState(null)
  // LIBRARY-GLOBAL S5: canvas uploads/pastes/frames/save-as go to the library root or this folder (per viewer).
  const [uploadFolder,setUploadFolderState]=useState(readUploadFolder),uploadFolderRef=useRef(uploadFolder)
  const setUploadFolder=id=>{uploadFolderRef.current=id||null;setUploadFolderState(id||null);writeUploadFolder(id||null)}
  function openLibrary(target,initialSource='local'){if(keyframeSlot.current!==target)keyframeSlot.current=null;libraryOwner.current={workflowId:workflowRef.current?.id,projectId:projectIdRef.current,targetId:target,initialSource};setLibraryTarget(target)}
  const [error, setError] = useState('')
  const [overlapCount, setOverlapCount] = useState(0)
  const [pollWarning,setPollWarning]=useState(null),[alertDismissed,setAlertDismissed]=useState(null),[statusAnomalies,setStatusAnomalies]=useState(null)
  const [unknownTasks,setUnknownTasks]=useState(()=>new Set()),[generateConfirm,setGenerateConfirm]=useState(null),[batchPlan,setBatchPlan]=useState(null)
  const [conflict, setConflict] = useState(null) // null, or whether the unsaved edits are backed up in this browser: 'backed' | 'unbacked'
  // FIX-B2 rework: unsaved local draft found when opening a canvas ({draft, newer}); offered, never applied automatically.
  const [draftOffer, setDraftOffer] = useState(null)
  const [loading, setLoading] = useState(true)
  const [capabilities, setCapabilities] = useState({ image: [], video: [], audio: [] })
  // Last interface chosen per node type (server workspace state); preselects new generation nodes.
  const providerPreferences = useRef({})
  // UI-W1-CANVAS-20261203 #4: per canvas, the latest explicit provider choice this session (workflowId → entry).
  const recentProvider = useRef(new Map())
  // UI-W1 #8: phone auto-fit on entering a canvas (display only; see withStoredViewport).
  const autoFitPending = useRef(null), displayFit = useRef(null)
  // UI-W1 #5: a file/library pick started from an existing keyframe group's own slot joins that group (only that one).
  const keyframeSlot = useRef(null)
  const keyframeSlotSync = (before, next) => {
    const id = keyframeSlot.current
    if (!id || !next.groups?.some(group => group.keyframeNodeId === id)) return next
    if (!next.edges.some(edge => edge.target === id && !before.edges.some(old => old.target === id && old.source === edge.source)) && next.nodes.find(node => node.id === id)?.referenceAssets === before.nodes.find(node => node.id === id)?.referenceAssets) return next
    keyframeSlot.current = null
    return syncKeyframeGroups(before, next, uid, new Set([id]))
  }
  const canvasPreferences = () => canvasProviderPreferences(capabilities, providerPreferences.current, recentCanvasSelection(docRef.current, recentProvider.current.get(workflowRef.current?.id)))
  const rootRef = useRef(null), fileRef = useRef(null), uploadTarget = useRef(null)
  // UI-W2-CANVAS-FOCUS-20261203: the stage is re-focused by script after pointer actions; Chrome may still report
  // :focus-visible. Track the last input modality on the stage so CSS shows the 2px ring only for keyboard users.
  useEffect(() => {
    const mark = mode => () => { if (rootRef.current) rootRef.current.dataset.focusMode = mode }
    // Only Tab navigation switches to keyboard mode, so shortcuts (Delete, Ctrl+Z…) after a click don't pop the ring.
    const onPointer = mark('pointer'), toKeyboard = mark('keyboard'), onKey = event => { if (event.key === 'Tab') toKeyboard() }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('pointerdown', onPointer, true); window.removeEventListener('keydown', onKey, true) }
  }, [])
  const worldId = React.useId()
  const docRef = useRef(doc), workflowRef = useRef(null), titleRef = useRef(title)
  const camera = useCameraGlide(rootRef, docRef)
  const mediaStatus = useCanvasMediaStatus(doc)
  const version = useRef(0), savedVersion = useRef(0), contentVersion = useRef(0), savedContentVersion = useRef(0), queue = useRef(Promise.resolve()), drag = useRef(null), space = useRef(false)
  const creatingWorkflow = useRef(null), staleBaselines = useRef(new Map())
  const conflictRef = useRef(false), mounted = useRef(true), generationLocks = useRef(new Set()), polling = useRef(false)
  const pollTasksNowRef = useRef(null), repollTasksRef = useRef(false)
  const cancellingTasksRef = useRef(new Set()), [cancellingTasks, setCancellingTasks] = useState(() => new Set())
  // CANVAS-WRITEBACK-20261114: last document this window knows the server holds, and task-sync retry throttle (taskId -> time).
  // The document of a save that was sent and not answered (null: none). The server may hold it, so equality with
  // serverDocRef proves nothing then: the next save must not be skipped and the local draft must not be dropped.
  const unconfirmedSave = useRef(null)
  const serverDocRef = useRef(null), serverTitleRef = useRef(''), syncRetry = useRef(new Map())
  // TASK-DONE-NOTIFY-20261114: completion reminders (runtime only, never saved).
  const [doneNotices,setDoneNotices]=useState([]),notifiedTasks=useRef(new Set()),watchedTasks=useRef(new Set()),unreadDone=useRef(0),titleBase=useRef(null)
  const [systemSetting,setSystemSetting]=useState(()=>readSystemSetting()),[permission,setPermission]=useState(()=>notificationPermission()),[askSystem,setAskSystem]=useState(false)
  const remindRef=useRef(null)

  const showError = useCallback(error => { const msg = typeof error === 'string' ? error : messageOf(error); setError(msg) }, [])
  const edit = useCallback((transform,options={}) => {
    // UI-ITER-R2A #14: a pure viewport change (pan/zoom/fit/locate) is not an edit; it still autosaves, silently.
    const before=docRef.current,raw=transform(before)
    if(raw===before)return
    const viewOnly=Object.keys({...raw,...before}).every(key=>key==='viewport'||raw[key]===before[key])
    if(viewOnly&&sameViewport(before.viewport,raw.viewport))return
    // UI-W1-CANVAS-20261203 #5 (user 12-03): keyframe mode no longer builds or updates node groups automatically; it only
    // marks first/last frame by reference order. Existing groups are left as they are; 整理首尾帧节点组 stays a manual action.
    const transformed=cleanShots(cleanGroups(raw));const staleAware=options.history!==false||options.runtime;let next = (staleAware?markStaleDownstream:(_,value)=>value)(before,reconcileReferenceMentions(before,options.history!==false?keyframeSlotSync(before,releaseKeyframeGroups(transformed)):transformed),staleBaselines.current)
    const created=next.groups?.find(group=>group.keyframeNodeId&&!before.groups?.some(old=>old.id===group.id));if(created&&options.history!==false&&rootRef.current){const bounds=groupBounds(created,next.nodes),rect=rootRef.current.getBoundingClientRect(),zoom=Math.min(next.viewport.zoom,(rect.width-80)/bounds.width,(rect.height-120)/bounds.height);next={...next,viewport:{x:rect.width/2-(bounds.x+bounds.width/2)*zoom,y:(rect.height-60)/2-(bounds.y+bounds.height/2)*zoom,zoom:Math.max(.15,zoom)}}}
    if(options.runtime)editHistory.current.rebaseReferenceAssets(before,next)
    // CANVAS-INPUT-20261114 #6: report mentions that followed a reference position (non-blocking panel notice).
    if(options.history!==false){const notes=[];for(const node of next.nodes){const old=before.nodes.find(item=>item.id===node.id);if(!old?.referenceMentions||!node.referenceMentions||old.referenceMentions===node.referenceMentions)continue;const inputs=resolveNodeInputs(node,next.nodes,next.edges).assets;for(const [token,id] of Object.entries(node.referenceMentions)){const was=old.referenceMentions[token];if(was&&was!==id&&!inputs.some(asset=>asset.id===was)){const asset=inputs.find(item=>item.id===id);if(asset)notes.push({nodeId:node.id,key:JSON.stringify(node.referenceMentions),text:`${token} 已改为指向 ${asset.name||'当前参考'}`})}}}if(notes.length)setMentionNotice({nodeId:notes[0].nodeId,key:notes[0].key,text:notes.filter(note=>note.nodeId===notes[0].nodeId).map(note=>note.text).join('；')})}
    if(options.history!==false){editHistory.current.record(before,next,options.key,options.description);setHistoryRevision(value=>value+1)}
    // V140 #14: transient runtime updates (task progress only) change nothing the server stores, so they never trigger a save.
    docRef.current = next; setDoc(next); if(options.transient)return; version.current += 1; if(!viewOnly){contentVersion.current += 1; setSaveState('未保存')}
  }, [])
  const viewportMode = useViewportMode()
  const { isMobile, isTablet, isDesktop } = viewportMode
  const isMobileRef = useRef(isMobile)
  isMobileRef.current = isMobile
  const [mobileView, setMobileView] = useState('canvas')
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false)
  const [mobileFocusSection, setMobileFocusSection] = useState('')
  const [hasMobileHeaderSlot, setHasMobileHeaderSlot] = useState(() =>
    typeof document !== 'undefined' && Boolean(document.getElementById(MOBILE_HEADER_SLOT_ID))
  )
  const [mobileProjectsOpen, setMobileProjectsOpen] = useState(false)
  const [mobileAddOpen, setMobileAddOpen] = useState(false)
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)
  const [mobileTasksOpen, setMobileTasksOpen] = useState(false)
  const [mobileTitleOpen, setMobileTitleOpen] = useState(false)
  const [mobileTitleDraft, setMobileTitleDraft] = useState('')
  const [tabletPropsOpen, setTabletPropsOpen] = useState(false)
  const tabletPanelsBtnRef = useRef(null), lastTabletPanel = useRef('project')
  // MOB-M4-CANVAS-20261203: 添加参考 sheet target and the measured height of the bottom edit card (FABs + auto-pan).
  const [mobileRefTarget, setMobileRefTarget] = useState(null)
  const [mobileCardHeight, setMobileCardHeight] = useState(0)
  const mobileCardObserver = useRef(null)
  const mobilePromptHostRef = useRef(null)
  const mobileCharacterAtRef = useRef(null)

  useEffect(() => {
    if (!isMobile) {
      setMobileView('canvas')
      setMobileSheetOpen(false)
      setMobileFocusSection('')
      setMobileProjectsOpen(false)
      setMobileAddOpen(false)
      setMobileMoreOpen(false)
      setMobileTasksOpen(false)
      setMobileTitleOpen(false)
      setMobileRefTarget(null)
      setHasMobileHeaderSlot(false)
      return undefined
    }
    if (typeof document === 'undefined') return undefined
    const syncSlot = () => setHasMobileHeaderSlot(Boolean(document.getElementById(MOBILE_HEADER_SLOT_ID)))
    syncSlot()
    window.addEventListener(MOBILE_HEADER_SLOT_EVENT, syncSlot)
    return () => window.removeEventListener(MOBILE_HEADER_SLOT_EVENT, syncSlot)
  }, [isMobile])
  useEffect(() => {
    if (!isTablet) setTabletPropsOpen(false)
  }, [isTablet])

  const interaction = useCanvasInteractions({rootRef,docRef,edit,drag,space,tool,touchMarquee:isTablet,blocked:ioCount>0 || busy,minZoom:.2,maxZoom:MAX_ZOOM,onGestureStart:()=>editHistory.current.begin(docRef.current),onGestureEnd:()=>{editHistory.current.finish(docRef.current);refreshHistory()},onGestureCancel:()=>{const before=editHistory.current.transaction;editHistory.current.transaction=null;if(before)edit(current=>({...current,nodes:current.nodes.map(node=>{const old=before.nodes.find(n=>n.id===node.id);return old?{...node,x:old.x,y:old.y}:node})}),{history:false})},onContextMenu:openContextMenu,onNodeMenu:openNodeMenu,onNodeDouble:id=>{if(isMobileRef.current){setFocusedGroup(null);setSelectedEdge(null);interaction.selectSingle(id);setMobileSheetOpen(true);return}focusZoom(id)}})
  const batchVideos = useReferenceVideoDurations(batchReferenceVideos(doc,interaction.selectedIds))
  // CARD-PROMPT-RESIZE-20261118 (user 11-18): manual node size (node.size = {scale}; absent = automatic). A pointer
  // gesture previews with transient edits (no save, no history) and commits once on release as one undoable edit;
  // double-click / Home restores the automatic size; keyboard steps coalesce into one history entry per node.
  const resizeRef=useRef(null)
  const withNodeSize=(document,id,scale)=>({...document,nodes:document.nodes.map(node=>{if(node.id!==id)return node;const {size,...rest}=node;const value=scale==null?null:clampNodeScale(node,scale);return value==null||value===1?rest:{...rest,size:{scale:value}}})})
  function resizeNode(id,scale,phase){
    const node=docRef.current.nodes.find(item=>item.id===id)
    if(!node||!resizableNode(node))return
    if(phase==='start'){resizeRef.current=null;if(ioRef.current)return;setFocusedGroup(null);setSelectedEdge(null);if(!(interaction.selectedIds.length===1&&interaction.selectedIds[0]===id))interaction.selectSingle(id);return}
    if(phase==='move'){if(ioRef.current||conflictRef.current)return;if(!resizeRef.current)resizeRef.current={id,size:node.size};edit(current=>withNodeSize(current,id,scale),{transient:true,history:false});return}
    const started=resizeRef.current?.id===id?resizeRef.current:null;resizeRef.current=null
    if(started)edit(current=>withNodeSize(current,id,started.size?.scale??null),{transient:true,history:false})
    if(phase==='cancel'||ioRef.current||conflictRef.current)return
    const before=started?started.size?.scale??null:node.size?.scale??null,target=phase==='reset'?null:scale
    if((before??1)===(target==null?1:clampNodeScale(node,target)))return
    edit(current=>withNodeSize(current,id,target),{description:phase==='reset'?`恢复节点“${node.title}”自动大小`:`调整节点“${node.title}”大小`,key:phase==='key'?`size:${id}`:undefined})
  }
  function organizeKeyframes(id){edit(current=>syncKeyframeGroups({...current,nodes:current.nodes.map(node=>node.id===id?{...node,params:{...node.params,video_mode:'reference'}}:node)},current,uid),{description:'整理首尾帧节点组'})}
  // CANVAS-SHOTS-20261223: the shot list. Each action is one undoable edit of document.shots and never touches the
  // nodes, their links or results, and never starts a generation.
  function editShots(transform,description,message){
    if(conflictRef.current){showError('画布有版本冲突，请先处理冲突提示，镜头未改动');return false}
    if(ioRef.current){showError('正在处理素材，请稍后再调整镜头');return false}
    const before=docRef.current
    try{edit(transform,{description})}catch(failure){showError(failure);return false}
    if(docRef.current!==before&&message)notify?.(message(docRef.current),'success')
    return docRef.current!==before
  }
  // The dialog's opener may be gone by now; never leave the keyboard without a place to continue from.
  function focusIfLost(selector){requestAnimationFrame(()=>{if(document.activeElement===document.body)(document.querySelector(selector)||rootRef.current)?.focus({preventScroll:true})})}
  function numberProposal(proposal){const start=docRef.current.shots?.length||0;editShots(current=>applyProposal(current,proposal,uid),`编号 ${proposal.shots.length} 个镜头`,()=>`已编号 ${proposal.shots.length} 个镜头（${canvasModifier()}+Z 可撤销）`);setShotProposal(null);focusIfLost(`.cv-panel-shots [data-shot-id]:nth-child(${start+1}) .cv-shot-main`)}
  function makeShot(ids){editShots(current=>createShot(current,ids,uid()),'创建镜头',current=>`已创建镜头 ${current.shots.length}`)}
  function moveToShot(ids,shotId){editShots(current=>moveNodesToShot(current,ids,shotId),'移入镜头',current=>`已移入镜头 ${current.shots.findIndex(shot=>shot.id===shotId)+1}`);setShotPick(null);focusIfLost('.cv-surface')}
  function leaveShot(ids){editShots(current=>removeNodesFromShots(current,ids),'移出镜头',()=>'已移出镜头，节点保留在画布上')}
  // Selects the shot's nodes and frames them at a readable size (100%, or less when they do not fit), beside an open floating panel.
  function locateShot(shot){
    const nodes=docRef.current.nodes.filter(node=>shot.nodeIds.includes(node.id)),bounds=nodesBounds(nodes),rect=rootRef.current?.getBoundingClientRect()
    if(!bounds||!rect)return
    setFocusedGroup(null);setSelectedEdge(null);interaction.choose(nodes.map(node=>node.id))
    const panel=document.querySelector('.canvas-studio .cv-rail-panel-shell.is-floating')?.getBoundingClientRect()
    const pad={left:40+Math.max(0,(panel?.right??rect.left)-rect.left),right:40,top:40,bottom:96}
    const viewport=centerBounds(bounds,rect,Math.min(1,fitViewport(bounds,rect,pad).zoom),pad)
    camera.glide()
    if(!sameViewport(docRef.current.viewport,viewport))edit(current=>({...current,viewport}),{history:false,transient:true})
  }
  function makeGroup(){try{edit(current=>createNodeGroup(current,interaction.selectedIds,uid()),{description:'将选区创建为节点组'})}catch(error){showError(error)}}
  function locateGroup(group){setFocusedGroup(group.id);const bounds=groupBounds(group,docRef.current.nodes),rect=rootRef.current.getBoundingClientRect();if(!bounds)return;interaction.choose(group.nodeIds);camera.glide();edit(current=>({...current,viewport:{...current.viewport,x:rect.width/2-(bounds.x+bounds.width/2)*current.viewport.zoom,y:rect.height/2-(bounds.y+bounds.height/2)*current.viewport.zoom}}),{history:false})}
  function ungroup(group){edit(current=>({...current,groups:(current.groups||[]).filter(item=>item.id!==group.id)}),{description:`解组“${group.title}”（保留节点）`})}
  function renameGroup(group){setGroupDraft({id:group.id,title:group.title})}
  function copyGroup(group){try{const result=pasteCanvasSelection(docRef.current,copyCanvasSelection(docRef.current,group.nodeIds,workflowRef.current.id),workflowRef.current.id,uid);edit(()=>result.document);interaction.choose(result.ids)}catch(error){showError(error)}}
  function openSaveTemplate(group) {
    if (!group?.id || ioRef.current || busy) return
    try {
      const preview = extractGroupTemplate(docRef.current, group.id, { name: group.title || '未命名模板', includePrompts: false })
      setSaveTemplateError('')
      setSaveTemplateState({
        groupId: group.id,
        defaultName: group.title || '',
        nodeCount: preview.payload.nodes.length,
        edgeCount: preview.payload.edges.length,
        skippedAssetCount: preview.skippedAssetCount,
      })
    } catch (failure) { showError(failure) }
  }
  async function submitSaveTemplate({ name, includePrompts }) {
    if (!saveTemplateState?.groupId || saveTemplateBusy) return
    setSaveTemplateBusy(true); setSaveTemplateError('')
    try {
      const extracted = extractGroupTemplate(docRef.current, saveTemplateState.groupId, { name, includePrompts })
      const saved = await createCanvasTemplate({ name: extracted.name, include_prompts: extracted.include_prompts, payload: extracted.payload })
      if (!mounted.current) return
      setSaveTemplateState(null)
      notify?.(`已保存结构模板“${saved?.name || extracted.name}”`, 'success')
    } catch (failure) {
      if (mounted.current) setSaveTemplateError(messageOf(failure))
    } finally {
      if (mounted.current) setSaveTemplateBusy(false)
    }
  }
  async function openApplyTemplates(anchorPoint = null) {
    if (ioRef.current || navigationRef.current || conflictRef.current) return
    setApplyTemplateAnchor(anchorPoint)
    setTemplateError('')
    setTemplatesLoading(true)
    try {
      const list = await listCanvasTemplates()
      if (mounted.current) setTemplatesList(list)
    } catch (failure) {
      if (mounted.current) setTemplateError(messageOf(failure))
    } finally {
      if (mounted.current) setTemplatesLoading(false)
    }
  }
  function computeTemplateAnchor(payload, explicitPoint) {
    if (explicitPoint && Number.isFinite(explicitPoint.x) && Number.isFinite(explicitPoint.y)) {
      return { x: Math.round(explicitPoint.x), y: Math.round(explicitPoint.y) }
    }
    const rect = rootRef.current?.getBoundingClientRect()
    const center = rect ? worldPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) : { x: 120, y: 120 }
    const nodes = Array.isArray(payload?.nodes) ? payload.nodes : []
    const spanW = nodes.length ? Math.max(...nodes.map(n => (Number(n.dx) || 0) + NODE_WIDTH)) : NODE_WIDTH
    const spanH = nodes.length ? Math.max(...nodes.map(n => (Number(n.dy) || 0) + NODE_HEIGHT)) : NODE_HEIGHT
    let anchor = { x: Math.round(center.x - spanW / 2), y: Math.round(center.y - spanH / 2) }
    if (docRef.current.nodes.length) {
      const boxes = docRef.current.nodes.map(n => ({ x: n.x, y: n.y, ...nodeGeometry(n) }))
      const collides = pt => boxes.some(b => pt.x - 40 < b.x + b.width && pt.x + spanW + 40 > b.x && pt.y - 40 < b.y + b.height && pt.y + spanH + 40 > b.y)
      if (collides(anchor)) {
        const maxRight = Math.max(...boxes.map(b => b.x + b.width))
        const minTop = Math.min(...boxes.map(b => b.y))
        anchor = { x: Math.round(maxRight + 120), y: Math.round(minTop) }
      }
    }
    return anchor
  }
  async function applyGroupTemplate(template) {
    if (!template || templateBusyId) return
    setTemplateBusyId(template.id); setTemplateError('')
    try {
      if (!workflowRef.current && !(await newWorkflow())) return
      const anchor = computeTemplateAnchor(template.payload, applyTemplateAnchor)
      const inst = instantiateGroupTemplate(template, anchor, capabilities, { newId: uid, existingGroups: docRef.current.groups || [] })
      if (docRef.current.nodes.length + inst.nodes.length > 500 || docRef.current.edges.length + inst.edges.length > 2000) {
        throw new Error('套用模板会超过画布上限（500节点／2000连线）')
      }
      edit(current => ({
        ...current,
        nodes: [...current.nodes, ...inst.nodes],
        edges: [...current.edges, ...inst.edges],
        groups: [...(current.groups || []), inst.group],
      }), { description: `套用结构模板“${template.name}”` })
      setApplyTemplateAnchor(undefined)
      setFocusedGroup(inst.group.id)
      interaction.choose(inst.group.nodeIds)
      setSelectedEdge(null)
      requestAnimationFrame(() => {
        const bounds = groupBounds(inst.group, docRef.current.nodes)
        const rect = rootRef.current?.getBoundingClientRect()
        if (bounds && rect) {
          edit(current => ({
            ...current,
            viewport: {
              ...current.viewport,
              x: rect.width / 2 - (bounds.x + bounds.width / 2) * current.viewport.zoom,
              y: rect.height / 2 - (bounds.y + bounds.height / 2) * current.viewport.zoom,
            },
          }), { history: false })
        }
      })
      if (inst.unavailableBindings.length > 0) {
        const names = inst.unavailableBindings.map(item => item.nodeTitle || item.nodeType).join('、')
        notify?.(`已套用模板“${template.name}”，但以下节点原接口已停用或已删除，请重新选择：${names}`, 'warning')
        setTemplateWarning({ templateName: template.name, items: inst.unavailableBindings })
      } else {
        notify?.(`已套用结构模板“${template.name}”（${inst.nodes.length} 个节点）`, 'success')
      }
    } catch (failure) {
      if (mounted.current) setTemplateError(messageOf(failure))
    } finally {
      if (mounted.current) setTemplateBusyId(null)
    }
  }
  async function handleDeleteTemplate(template) {
    if (!template?.id || templateBusyId) return
    const confirmed = await askConfirm({
      title: '删除结构模板',
      message: `确认删除结构模板“${template.name}”？不会影响画布上已套用的节点。`,
      confirmLabel: '确认删除',
      cancelLabel: '取消',
      danger: true,
    })
    if (!confirmed || !mounted.current) return
    setTemplateBusyId(template.id); setTemplateError('')
    try {
      await deleteCanvasTemplate(template.id)
      if (mounted.current) {
        setTemplatesList(prev => prev.filter(item => item.id !== template.id))
        notify?.(`已删除结构模板“${template.name}”`, 'success')
      }
    } catch (failure) {
      if (mounted.current) setTemplateError(messageOf(failure))
    } finally {
      if (mounted.current) setTemplateBusyId(null)
    }
  }
  function canFollowUpVideoNode(node) {
    if (!node || !node.asset?.url) return false
    if (isMediaAsset(node.asset) && isDeletedMedia(node.asset.id)) return false
    return canBuildVideoFollowUp(node)
  }
  function createVideoFollowUp(sourceId, mode) {
    setNodeMenu(null)
    if (ioRef.current || navigationRef.current || conflictRef.current) {
      showError('请等待当前操作完成后再创建后续视频节点')
      return
    }
    const source = docRef.current.nodes.find(item => item.id === sourceId)
    if (!canFollowUpVideoNode(source)) {
      showError('源节点没有可用的视频结果，请先生成或绑定有效视频后再操作')
      return
    }
    if (docRef.current.nodes.length + 1 > 500 || docRef.current.edges.length + 1 > 2000) {
      showError('添加会超过画布上限（500节点／2000连线）')
      return
    }
    try {
      const result = buildVideoFollowUpNode(source, mode, capabilities, canvasPreferences(), {
        newId: uid,
        existingNodes: docRef.current.nodes,
      })
      const actionLabel = mode === 'extend' ? '延长此视频' : '编辑此视频'
      edit(current => ({
        ...current,
        nodes: [...current.nodes, result.node],
        edges: [...current.edges, result.edge],
      }), { description: `${actionLabel}：${result.node.title}` })
      setFocusedGroup(null)
      setSelected(result.node.id)
      setSelectedEdge(null)
      requestAnimationFrame(() => interaction.reveal(result.node.id))
      if (result.warning) {
        setError(result.warning)
        notify?.(result.warning, 'warning')
      } else {
        setError('')
        notify?.(
          mode === 'extend'
            ? `已创建延长视频节点“${result.node.title}”（未自动生成）`
            : `已创建编辑视频节点“${result.node.title}”（未自动生成）`,
          'success',
        )
      }
    } catch (failure) { showError(failure) }
  }
  const [groupDraft,setGroupDraft]=useState(null),[mentionNotice,setMentionNotice]=useState(null)
  const [focusedGroup,setFocusedGroup]=useState(null)
  // CANVAS-LAYOUT-1-20261117: right properties panel preferences (per browser) and the prompt editors' runtime state.
  const panelToggle=useRef(null),chromeKeys=useRef({}),toolbarRef=useRef(null),railRef=useRef(null)
  const [imageEditing,setImageEditing]=useState(null),[videoSplitting,setVideoSplitting]=useState(null),[railPanelPx,setRailPanelPx]=useState(0)
  const [cardGenerate,setCardGenerate]=useState(null)
  const panelPrefs=usePropertiesPanelPrefs(),[promptDialog,setPromptDialog]=useState(null),[promptFocus,setPromptFocus]=useState({id:null,n:0})
  // CANVAS-LAYOUT-2-WIRE-20261118: left icon rail + pop-out panel (spec 2.2). A pinned panel keeps the canvas >= 640
  // wide (spec 1.5): both side panels are narrowed first; where that is not enough the panel floats, and it docks
  // again once the window has room. The stored preference stays as the user set it.
  const pinLayout={viewport:panelPrefs.viewportWidth,rightPanel:panelPrefs.collapsed?RIGHT_PANEL_COLLAPSED:RIGHT_PANEL_MIN},pinFits=pinAllowed(pinLayout),pinRefusal=pinFits?'':PIN_REFUSED_MESSAGE
  const rail=useCanvasRail({canPin:()=>pinRefusal||null,restorePinned:pinFits})
  railRef.current=rail
  useEffect(()=>{announceCanvasRailPanel(rail.panel);return()=>announceCanvasRailPanel(null)},[rail.panel])
  const applyPngInfoRef=useRef(null),locateCanvasTargetRef=useRef(null),applyLayerReturnRef=useRef(null),pendingLayerReturnRef=useRef(null),handlePopStateRouteRef=useRef(null),loadingRef=useRef(true),highlightTimerRef=useRef(null)
  loadingRef.current=loading
  const [highlightedNodeId,setHighlightedNodeId]=useState(null)
  const [showCanvasLoading,setShowCanvasLoading]=useState(false)
  useEffect(()=>{
    if(!loading){setShowCanvasLoading(false);return undefined}
    const timer=window.setTimeout(()=>setShowCanvasLoading(true),180)
    return()=>window.clearTimeout(timer)
  },[loading])
  useEffect(()=>()=>{if(highlightTimerRef.current)clearTimeout(highlightTimerRef.current)},[])
  useEffect(()=>{
    const onTogglePrompts=event=>{event.preventDefault();railRef.current?.toggle('prompts')}
    const onApplyPngInfo=event=>{const metadata=event.detail?.metadata;if(!metadata)return;event.preventDefault();applyPngInfoRef.current?.(metadata)}
    const onLocateNode=event=>{const target=event.detail?.target;if(!target?.workflowId)return;event.preventDefault();takePendingCanvasLocateNode();locateCanvasTargetRef.current?.(target)}
    const onLayerReturn=event=>{
      const detail=event?.detail
      const payload=detail?.asset?detail:detail?.payload
      if(!payload?.asset)return
      event.preventDefault()
      try{window.sessionStorage.removeItem(LAYER_RETURN_STORAGE_KEY)}catch{/* ignore */}
      if(loadingRef.current){pendingLayerReturnRef.current=payload;return}
      applyLayerReturnRef.current?.(payload)
    }
    window.addEventListener(CANVAS_TOGGLE_PROMPTS_EVENT,onTogglePrompts)
    window.addEventListener(CANVAS_APPLY_PNG_INFO_EVENT,onApplyPngInfo)
    window.addEventListener(CANVAS_LOCATE_NODE_EVENT,onLocateNode)
    window.addEventListener(LAYER_RETURN_EVENT,onLayerReturn)
    const unsubRoute=subscribeCanvasUrlRoute(route=>{if(!route||loadingRef.current)return;handlePopStateRouteRef.current?.(route)})
    return()=>{window.removeEventListener(CANVAS_TOGGLE_PROMPTS_EVENT,onTogglePrompts);window.removeEventListener(CANVAS_APPLY_PNG_INFO_EVENT,onApplyPngInfo);window.removeEventListener(CANVAS_LOCATE_NODE_EVENT,onLocateNode);window.removeEventListener(LAYER_RETURN_EVENT,onLayerReturn);unsubRoute()}
  },[])
  useEffect(()=>{
    if(loading)return
    const pending=takePendingCanvasPngInfo();if(pending)applyPngInfoRef.current?.(pending)
    const pendingLocate=takePendingCanvasLocateNode();if(pendingLocate)locateCanvasTargetRef.current?.(pendingLocate)
    const pendingLayer=pendingLayerReturnRef.current||takeStoredLayerReturn()
    pendingLayerReturnRef.current=null
    if(pendingLayer)applyLayerReturnRef.current?.(pendingLayer)
  },[loading])
  const togglePin=()=>{const message=rail.togglePin();if(message)notify?.(message,'info')}
  const [minimapOpen,setMinimapOpen]=useState(()=>readMinimapPreference(typeof window==='undefined'?1440:window.innerWidth-RAIL_WIDTH-panelPrefs.width))
  const [,setGestureTick]=useState(0)
  const selected=interaction.selected,setSelected=(id,append=false)=>{setFocusedGroup(null);interaction.selectSingle(id,append)}
  const locateNode=id=>{setFocusedGroup(null);interaction.locate(id)}
  // The version popover belongs to one selected node: selecting something else closes it.
  useEffect(()=>{if(historyNode&&selected!==historyNode)setHistoryNode(null)},[selected,historyNode])
  // NODE-ECHO-20261115: task number → task center of that tool (app shell listens); fallback names the id.
  const openTaskCenter=(task,type)=>{if(task?.id&&!requestTaskCenter({taskId:task.id,type}))notify?.(`请到${{image:'图片',video:'视频',audio:'音频'}[type]||''}工具的任务中心按编号 #${task.id} 查找该任务`,'info')}
  const patchNode = (id, patch, runtime=false) => edit(current => ({ ...current, nodes: current.nodes.map(node => node.id === id ? { ...node, ...patch } : node) }),runtime?{history:false,runtime:true}:{key:`${id}:${Object.keys(patch).map(key=>key==='params'?'params:'+Object.keys(patch.params).filter(p=>JSON.stringify(patch.params[p])!==JSON.stringify(docRef.current.nodes.find(n=>n.id===id)?.params?.[p])).join(','):key).sort().join(',')}`})

  async function renameSidebarProject(name) {
    setBusy(true)
    try { const renamed=await renameCanvasProject(projectIdRef.current,name); setProjects(items=>items.map(item=>item.id===renamed.id?renamed:item)) }
    finally { setBusy(false) }
  }
  async function renameSidebarWorkflow(name, targetId) {
    if (targetId != null && String(targetId) !== String(workflowRef.current?.id)) {
      setBusy(true)
      try {
        const full = await getCanvasWorkflow(targetId)
        const saved = await saveCanvasWorkflow(targetId, { title: name, document: full.document, revision: full.revision })
        setWorkflows(items => items.map(item => String(item.id) === String(targetId) ? { ...item, title: saved.title || name, revision: saved.revision ?? item.revision } : item))
      } finally { setBusy(false) }
      return
    }
    const previousTitle=titleRef.current
    setBusy(true)
    try { titleRef.current=name;setTitle(name);version.current+=1;contentVersion.current+=1;await save() }
    catch (failure) { titleRef.current=previousTitle;setTitle(previousTitle);version.current+=1;contentVersion.current+=1;throw failure }
    finally { setBusy(false) }
  }

  // FIX-B2-20261114 #2: saves run one at a time through `queue`; when idle, the request starts synchronously
  // so a page-exit flush ({keepalive:true}) is on the wire before pagehide returns. keepaliveVersion is the
  // version a keepalive request in flight already carries.
  const queuedSaves = useRef(0), keepaliveVersion = useRef(-1)
  // FIX-B2 rework (B2-FLUSH-1/2): lastSaveFailed keeps the leave prompt after a failed save; backupDraft keeps
  // unsaved edits in localStorage so a keepalive PUT that fails or gets 409 after unload can be restored later.
  const lastSaveFailed = useRef(false)
  const backupDraft = useCallback(() => {
    const current = workflowRef.current
    if (!current || contentVersion.current === savedContentVersion.current) return true
    return writeDraft({ workflowId: current.id, baseRevision: current.revision, title: titleRef.current || '未命名画布', document: docRef.current, known: serverDocRef.current, unconfirmed: unconfirmedSave.current })
  }, [])
  // The dialog promises that a reload can bring the edits back only when the backup was really written.
  const enterConflict = useCallback(() => {
    conflictRef.current = true
    const backedUp = backupDraft()
    if (mounted.current) setConflict(backedUp ? 'backed' : 'unbacked')
  }, [backupDraft])
  // UI-W1 #8: while the phone auto-fit view is untouched, saves carry the stored viewport instead of the fitted one.
  const withStoredViewport = document => {
    const fitState = displayFit.current
    if (!fitState || fitState.workflowId !== workflowRef.current?.id) return document
    if (!sameViewport(document.viewport, fitState.viewport)) { displayFit.current = null; return document }
    return { ...document, viewport: fitState.saved }
  }
  const save = useCallback((options = {}) => {
    const run = async () => {
      const currentWorkflow = workflowRef.current
      if (!currentWorkflow || savedVersion.current === version.current) return currentWorkflow
      if (conflictRef.current) throw new Error('画布有版本冲突，请先保留本地内容并重新载入。')
      const savingVersion = version.current, savingContent = contentVersion.current, silent = savingContent === savedContentVersion.current
      const payload = { title: titleRef.current || '未命名画布', document: sanitizeDocumentTasks(serializableDocument(withStoredViewport(docRef.current))), revision: currentWorkflow.revision }
      if (!unconfirmedSave.current && serverDocRef.current && payload.title === serverTitleRef.current && sameServerDocument(payload.document, serverDocRef.current)) {
        savedVersion.current = savingVersion; savedContentVersion.current = savingContent; lastSaveFailed.current = false
        if (contentVersion.current === savingContent) clearDraft(currentWorkflow.id)
        if (mounted.current && !silent) setSaveState(contentVersion.current === savingContent ? '已保存' : '未保存')
        return currentWorkflow
      }
      const body = options.keepalive ? JSON.stringify(payload) : null, keepalive = !!body && keepaliveBodyFits(body)
      if (mounted.current && !silent) setSaveState('保存中…')
      if (keepalive) keepaliveVersion.current = savingVersion
      const unansweredBefore = unconfirmedSave.current
      unconfirmedSave.current = unansweredBefore?.shots?.length ? unansweredBefore : payload.document
      try {
        const result = keepalive ? await saveCanvasWorkflowKeepalive(currentWorkflow.id, body) : await saveCanvasWorkflow(currentWorkflow.id, payload)
        if (workflowRef.current?.id === currentWorkflow.id) {
          // Contract C: the server merged write-backs into this save. Take the returned
          // fields, keep input typed after the PUT was sent (no undo step, not "未保存").
          if (result.merged && result.document) {
            const merged = mergeSavedDocument({ sent: payload.document, returned: result.document, local: docRef.current })
            if (merged !== docRef.current) edit(() => merged, { history: false, runtime: true, transient: true })
          }
          serverDocRef.current = result.merged && result.document ? result.document : payload.document; unconfirmedSave.current = null
          serverTitleRef.current = result.title || payload.title
          const { merged: _merged, ...stored } = result
          workflowRef.current = { ...currentWorkflow, ...stored, document: docRef.current }
          savedVersion.current = savingVersion; savedContentVersion.current = savingContent; lastSaveFailed.current = false
          if (contentVersion.current === savingContent) clearDraft(currentWorkflow.id)
          if (mounted.current) {
            setWorkflow(workflowRef.current)
            setWorkflows(items => items.map(item => item.id === stored.id ? { ...item, ...stored } : item))
            if (!silent) setSaveState(contentVersion.current === savingContent ? '已保存' : '未保存')
          }
        }
        return result
      } catch (failure) {
        if (workflowRef.current?.id === currentWorkflow.id) {
          // A 4xx answer is a definite refusal of this save; an earlier unanswered one stays open.
          const status = failure?.status ?? failure?.response?.status
          if (status >= 400 && status < 500) unconfirmedSave.current = unansweredBefore
          lastSaveFailed.current = true; backupDraft()
        }
        if (failure?.status === 409 || failure?.response?.status === 409) enterConflict()
        if (mounted.current) setSaveState('保存失败')
        throw failure
      } finally { if (keepaliveVersion.current === savingVersion) keepaliveVersion.current = -1 }
    }
    const operation = queuedSaves.current ? queue.current.catch(() => {}).then(run) : run()
    queuedSaves.current += 1; const settle = () => { queuedSaves.current -= 1 }; operation.then(settle, settle)
    queue.current = operation
    return operation
  }, [backupDraft, enterConflict])
  // Page exit (pagehide / tab hidden / beforeunload): back up and send unsaved edits now. Returns true when the
  // current version is saved or carried by a keepalive request in flight; false when it could not be guaranteed
  // (conflict, body too large, a save in flight, or the last save failed — then the leave prompt stays).
  const flushOnExit = useCallback(() => {
    backupDraft()
    if (!workflowRef.current || conflictRef.current) return savedVersion.current === version.current
    if (savedVersion.current === version.current) return true
    const failed = lastSaveFailed.current
    if (keepaliveVersion.current !== version.current) save({ keepalive: true }).catch(() => {})
    return !failed && keepaliveVersion.current === version.current
  }, [save, backupDraft])

  useEffect(() => {
    if (!beforeLeaveRef) return undefined
    beforeLeaveRef.current = async () => {
      if (navigationRef.current || ioRef.current > 0 || generationLocks.current.size > 0) {
        showError('请等待当前画布操作完成后再切换工具'); return false
      }
      const hasUnsaved = version.current !== savedVersion.current
        || contentVersion.current !== savedContentVersion.current
        || queuedSaves.current > 0
        || saveState === '未保存'
      // Initial read-only loading (no dirty edits / active IO / queued save) allows switching tools immediately.
      if (!hasUnsaved) return true
      navigationRef.current = true; setBusy(true)
      try {
        await save()
        if (savedVersion.current !== version.current) {
          showError('画布仍有新的未保存修改，请稍后再切换工具'); return false
        }
        return true
      } catch (failure) { showError(failure); return false }
      finally { navigationRef.current = false; setBusy(false) }
    }
    return () => { beforeLeaveRef.current = null }
  }, [beforeLeaveRef, save, saveState, showError])

  const installWorkflow = useCallback(value => {
    editHistory.current.clear();pasteCount.current=0;setHistoryRevision(value=>value+1)
    const document = value.document || fresh()
    const hadSubmitting = document.nodes?.some(node => node.task?.status === 'submitting')
    const normalized = { ...fresh(), ...document, nodes: (document.nodes || []).map(node => node.task?.status === 'submitting' ? { ...node, task: { ...node.task, status: 'unknown', error: '上次提交被中断，请到任务记录核查。' } } : node), viewport: { ...fresh().viewport, ...document.viewport } }
    autoFitPending.current = value.id; displayFit.current = null
    workflowRef.current = value; docRef.current = normalized; titleRef.current = value.title; staleBaselines.current = new Map(); serverDocRef.current = document; unconfirmedSave.current = null; serverTitleRef.current = value.title || '未命名画布'; syncRetry.current = new Map()
    const nextProjectId = value.project_id ?? projectIdRef.current
    writeLastLocation({ projectId: nextProjectId, workflowId: value.id })
    syncCanvasUrlRoute({ projectId: nextProjectId, workflowId: value.id })
    version.current = hadSubmitting ? 1 : 0; savedVersion.current = 0; contentVersion.current = version.current; savedContentVersion.current = 0; conflictRef.current = false
    setOverlapCount(countOverlappingUnits(normalized)); setWorkflow(value); setDoc(normalized); setTitle(value.title); setSelected(null); setSelectedEdge(null); setConnection(null); setContextMenu(null); setNodeMenu(null);setHistoryNode(null);setCompareNodeId(null);setMobileSheetOpen(false);setMobileAddOpen(false);setMobileMoreOpen(false);setMobileTasksOpen(false);setMobileTitleOpen(false);setMobileRefTarget(null);fetchedSnapshotsRef.current={};snapshotInflightRef.current.clear();setFetchedVersionSnapshots({});setPreview(null);setSequencePreviewOpen(false);setSaveTemplateState(null);setApplyTemplateAnchor(undefined);setTemplateWarning(null); setConflict(false); setSaveState(hadSubmitting ? '提交待核查' : '已保存')
    lastSaveFailed.current = false; setDraftOffer(null); checkDraftRef.current?.(value, 0)
  }, [])
  // FIX-B2 rework: compare a local draft with the opened version. Contained → cleared silently. Same revision as
  // the draft's base → its keepalive PUT may still be landing, so re-read twice (800ms apart) while this window
  // has no edits. Otherwise offer restore / discard.
  const checkDraftRef = useRef(null)
  checkDraftRef.current = (value, attempt) => {
    const draft = readDraft(value.id)
    if (!draft) return
    if (draftIncluded(draft, value)) { clearDraft(value.id); return }
    const current = () => workflowRef.current?.id === value.id && workflowRef.current?.revision === value.revision
    if (value.revision === draft.baseRevision && attempt < 2) {
      setTimeout(async () => {
        if (!mounted.current || !current()) return
        let fresh = null
        try { fresh = await getCanvasWorkflow(value.id) } catch { fresh = null }
        if (!mounted.current || !current()) return
        if (fresh && fresh.revision !== value.revision && version.current === savedVersion.current && !conflictRef.current) installWorkflow(fresh)
        else checkDraftRef.current(value, attempt + 1)
      }, 800)
      return
    }
    if (mounted.current && current()) setDraftOffer({ draft, newer: value.revision !== draft.baseRevision })
  }
  function restoreDraft() {
    const offer = draftOffer
    if (!offer || workflowRef.current?.id !== offer.draft.workflowId) { setDraftOffer(null); return }
    const { draft } = offer
    titleRef.current = draft.title || titleRef.current; setTitle(titleRef.current)
    // DRAFT-MERGE-FIX-20261114: merge onto the current document (opened server version + results already
    // taken from task-sync); written-back task/versions/selection come from the server (mergeDraftDocument).
    // Results written back after this point reach the next PUT through contract C (stale base → merged).
    edit(current => ({ ...current, ...mergeDraftDocument(draft, current).document, viewport: current.viewport }), { description: '恢复本地未保存修改' })
    setDraftOffer(null)
  }
  function discardDraft() { if (draftOffer) clearDraft(draftOffer.draft.workflowId); setDraftOffer(null) }

  useEffect(() => {
    mounted.current = true
    let alive = true
    Promise.allSettled([listCanvasProjects(), getCanvasCapabilities()]).then(async ([listed, caps]) => {
      if (!alive) return
      if (caps.status === 'fulfilled') setCapabilities(caps.value)
      else showError(caps.reason)
      if (listed.status === 'fulfilled') {
        setProjects(listed.value)
        const urlRoute = readCanvasUrlRoute()
        if (listed.value.length) {
          try {
            // V24-W1-URL-POLISH-20261121: URL query params > tab/browser remembered location > server most recent.
            const found = await resolveCanvasRouteLocation({
              projects: listed.value,
              urlRoute,
              remembered: readRememberedLocation(),
              listWorkflows: listCanvasWorkflows,
              getWorkflow: getCanvasWorkflow,
            })
            if (!alive) return
            if (found) {
              projectIdRef.current = found.projectId; setProjectId(found.projectId); setWorkflows(found.workflows)
              if (found.workflow) installWorkflow(found.workflow)
              else syncCanvasUrlRoute({ projectId: found.projectId, workflowId: null })
              if (found.missed) notify?.(found.source === 'url' ? URL_MISSED_LOCATION_MESSAGE : MISSED_LOCATION_MESSAGE, 'info')
            }
          } catch (failure) { if (alive) showError(failure) }
        } else if (urlRoute) {
          syncCanvasUrlRoute({ projectId: null, workflowId: null })
          notify?.(URL_MISSED_LOCATION_MESSAGE, 'info')
        }
      } else showError(listed.reason)
      if (alive) setLoading(false)
    })
    return () => { alive = false; mounted.current = false; save().catch(() => {}) }
  }, [installWorkflow, save, showError])

  useEffect(() => {
    let alive = true
    getCanvasProviderPreferences().then(value => { if (alive) providerPreferences.current = { ...value, ...providerPreferences.current } }).catch(() => {})
    return () => { alive = false }
  }, [])
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSurfaceSize({width:entry.contentRect.width,height:entry.contentRect.height}))
    observer.observe(rootRef.current); return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!providerRevision) return
    let alive = true
    getCanvasCapabilities().then(value => { if (alive) setCapabilities(value) }).catch(showError)
    return () => { alive = false }
  }, [providerRevision, showError])

  // UI-ITER-R2A #2: node sizes follow measured media; re-render when a size arrives and measure off-screen media.
  const mediaSizeRevision = useSyncExternalStore(subscribeMediaSizes, mediaSizesVersion)
  useEffect(() => { preloadMediaSizes(doc.nodes.map(node => node.asset).filter(Boolean)) }, [doc.nodes])

  useEffect(() => {
    if (!workflow || conflict || version.current === savedVersion.current) return
    const timeout = setTimeout(() => save().catch(showError), 800)
    return () => clearTimeout(timeout)
  }, [doc, title, workflow?.id, conflict, save, showError])

  useEffect(() => {
    // FIX-B2-20261114 #2: leaving/hiding the page flushes unsaved edits (keepalive). The leave prompt only
    // remains when the flush cannot carry them (version conflict, body too large for keepalive).
    const beforeUnload = event => { if (contentVersion.current !== savedContentVersion.current && !flushOnExit()) { event.preventDefault(); event.returnValue = '' } }
    const pageHide = () => { flushOnExit() }
    const hidden = () => { if (document.visibilityState === 'hidden') flushOnExit() }
    const keydown = event => {
      const target = event.target
      // Dialogs own their keyboard interaction; canvas shortcuts must not leak through.
      if (event.defaultPrevented || target.closest?.('dialog, [role="dialog"], [role="alertdialog"], .cv-studio-overlay')) return
      // FIX-B2 #3: an open native select reports its <option> as the target; Esc there only closes the list.
      const editable = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable || !!target.closest?.('select')
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); save().catch(showError); return }
      // CANVAS-LAYOUT-1-20261117: Ctrl/⌘+. collapses / expands the right properties panel (works from any field).
      if ((event.ctrlKey || event.metaKey) && event.key === '.' && !event.altKey && !event.shiftKey) { event.preventDefault(); panelToggle.current?.(); return }
      // CANVAS-LAYOUT-2-WIRE-20261118 (spec 1.4): F6 / Shift+F6 cycle rail → open panel → canvas → properties panel.
      if (event.key === 'F6' && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); chromeKeys.current.cycle?.(event.shiftKey); return }
      if (editable) return
      // UI-W1-CANVAS-20261203 #1 (I-01): any non-text focus on the canvas page (surface, panel/toolbar buttons, body)
      // reaches the canvas shortcuts, not only the focused surface; menus, players and open dialogs keep their keys.
      const inCanvas=canvasShortcutScope(target)
      if(inCanvas && !rootRef.current?.closest('.canvas-studio')?.querySelector('[role=dialog],.cv-studio-overlay')) {
        const key=event.key.toLowerCase(),modifier=event.ctrlKey||event.metaKey
        if(modifier&&key==='v'&&!event.shiftKey&&!event.altKey&&!window.getSelection()?.toString()){
          // #1: let the browser fire "paste" so clipboard files can be read; if no paste event follows, paste copied nodes.
          pendingKeyPaste.current=true;setTimeout(()=>{if(pendingKeyPaste.current){pendingKeyPaste.current=false;editCommands.current?.handle('v')}},0);return
        }
        if(modifier&&['z','y','c'].includes(key)&&!window.getSelection()?.toString()){
          if(editCommands.current?.handle(key,event.shiftKey)){event.preventDefault();return}
        }
        // #3: Delete/Backspace remove the selection; panels, players and popovers keep their own keys.
        if((event.key==='Delete'||event.key==='Backspace')&&!modifier&&!event.altKey&&!target.closest?.('.cv-media-player,.cv-history-popover,.cv-context-menu')){
          if(editCommands.current?.remove()){event.preventDefault();return}
        }
        if(event.key==='?'){event.preventDefault();setShortcutsOpen(true);return}
        // #2 (I-02): Enter / Shift+Enter with one node selected by mouse (focus left on the surface) edits its card
        // prompt / goes to the properties panel, as the help says. A focused button keeps its own Enter.
        if(event.key==='Enter'&&!modifier&&!event.altKey&&passiveFocusTarget(target,rootRef.current)&&chromeKeys.current.promptKey?.(event.shiftKey)){event.preventDefault();return}
        // Spec 3.3: Alt+T moves focus into the selected image node's toolbar (Esc there returns to the node).
        if(event.altKey&&!modifier&&!event.shiftKey&&event.code==='KeyT'&&chromeKeys.current.toolbar?.()){event.preventDefault();return}
      }
      if (event.code === 'Space') {
        // Preserve native Space activation/playback for focused interactive elements.
        if (target.closest?.('button, a, summary, video, audio, [role="button"], [role="checkbox"], [role="switch"]')) return
        event.preventDefault(); space.current = true
      }
      if (event.key === 'Escape') { if(portDragRef.current){portDragRef.current=null;setPortDrag(null);return} setConnection(null); setSelectedEdge(null); setSelected(null) }
    }
    const paste = event => {
      const target = event.target
      if (event.defaultPrevented || target.closest?.('dialog, [role="dialog"], [role="alertdialog"], .cv-studio-overlay')) { pendingKeyPaste.current = false; return }
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable) { pendingKeyPaste.current = false; return }
      if (!canvasShortcutScope(target) || rootRef.current?.closest('.canvas-studio')?.querySelector('[role=dialog],.cv-studio-overlay')) { pendingKeyPaste.current = false; return }
      pendingKeyPaste.current = false; event.preventDefault()
      const files = clipboardFiles(event.clipboardData)
      // Files win over copied nodes; a text-only clipboard falls back to copied nodes (text itself is never pasted).
      if (files.length) editCommands.current?.pasteFiles(files); else editCommands.current?.handle('v')
    }
    const keyup = event => { if (event.code === 'Space') space.current = false }
    const blur = () => { space.current = false; editCommands.current?.cancel() }
    window.addEventListener('beforeunload', beforeUnload); window.addEventListener('pagehide', pageHide); document.addEventListener('visibilitychange', hidden); window.addEventListener('keydown', keydown); window.addEventListener('paste', paste); window.addEventListener('keyup', keyup); window.addEventListener('blur', blur)
    return () => { window.removeEventListener('beforeunload', beforeUnload); window.removeEventListener('pagehide', pageHide); document.removeEventListener('visibilitychange', hidden); window.removeEventListener('keydown', keydown); window.removeEventListener('paste', paste); window.removeEventListener('keyup', keyup); window.removeEventListener('blur', blur) }
  }, [save, showError, flushOnExit])

  // D: with no unsaved local change, take the server revision after a write-back.
  // Revisions between our base and it may include another window's real save; adopt
  // only when the server document equals ours, otherwise keep the base so the next
  // PUT is merged (write-backs only) or conflicts (409) as before. Runs in the save queue.
  const adoptServerRevision = useCallback((workflowId, revision) => {
    const operation = queue.current.catch(() => {}).then(async () => {
      const clean = () => workflowRef.current?.id === workflowId && !conflictRef.current && version.current === savedVersion.current
      if (!clean() || workflowRef.current.revision >= revision) return
      const atVersion = version.current, fresh = await getCanvasWorkflow(workflowId)
      if (!clean() || version.current !== atVersion || fresh.revision <= workflowRef.current.revision) return
      if ((fresh.title || '') !== (titleRef.current || '') || !sameServerDocument(withStoredViewport(docRef.current), fresh.document)) return
      serverDocRef.current = fresh.document
      serverTitleRef.current = fresh.title || '未命名画布'
      const { document: _document, ...stored } = fresh
      workflowRef.current = { ...workflowRef.current, ...stored, document: docRef.current }
      if (mounted.current) { setWorkflow(workflowRef.current); setWorkflows(items => items.map(item => item.id === stored.id ? { ...item, ...stored } : item)) }
    }).catch(() => {})
    queue.current = operation
    return operation
  }, [])

  // Poll active tasks with one batch status request per cycle (100 ids each).
  // Hidden pages pause; returning to the foreground polls immediately.
  // Unchanged results neither edit nor save the canvas.
  useEffect(() => {
    let alive = true, lastTick = 0
    const tick = async (force = false) => {
      if (!alive || conflictRef.current || !workflowRef.current) return
      if (polling.current) { if (force) repollTasksRef.current = true; return }
      if (!force && document.hidden && Date.now() - lastTick < HIDDEN_POLL_MS) return
      lastTick = Date.now()
      const currentWorkflowId = workflowRef.current.id
      const isCurrent = () => alive && mounted.current && workflowRef.current?.id === currentWorkflowId
      polling.current = true
      try {
        const result = await collectTaskUpdates({ document: docRef.current, getDocument: () => docRef.current, isCurrent,
          fetchStatuses: async ids => noteActiveTasks(await getTaskStatuses(ids), watchedTasks.current), fetchDetail: getTaskDetail })
        if (result.stale || !isCurrent()) return
        // Out-of-vocabulary statuses are never written; the node keeps its previous state.
        setStatusAnomalies(result.anomalies.size ? { workflowId: currentWorkflowId, nodes: result.anomalies } : null)
        // Status words and progress only update the interface (no save, no revision).
        if (result.patches.size) edit(current => applyTaskUpdates(current, result.patches), { history: false, runtime: true, transient: true })
        let failed = result.failed
        const now = Date.now(), due = new Map([...result.terminal].filter(([, task]) => (syncRetry.current.get(task.id) || 0) <= now))
        failed += result.terminal.size - due.size
        if (due.size) {
          // CANVAS-WRITEBACK-20261114 D: the server writes results back; fetch its node fields.
          let synced = null
          try { synced = await syncCanvasTasks(currentWorkflowId, [...due.values()].map(task => task.id)) } catch { synced = null }
          if (!isCurrent()) return
          if (!synced) { failed += due.size; for (const task of due.values()) syncRetry.current.set(task.id, now + 30000) }
          else {
            const { patches, missing } = taskSyncPatches({ document: docRef.current, serverNodes: synced.nodes, terminal: due, known: serverDocRef.current })
            for (const nodeId of missing) syncRetry.current.set(due.get(nodeId).id, now + 30000)
            failed += missing.length
            const unknown = [...patches.values()].filter(patch => patch.task.resultUnknown).map(patch => patch.task.id)
            if (unknown.length) setUnknownTasks(current => new Set([...current, ...unknown]))
            if (patches.size) edit(current => applyTaskUpdates(current, patches), { history: false, runtime: true, transient: true })
            // V2-FIX-20261117 F4: written-back results are new library media (生成历史) → refresh the sidebar tree and counts.
            if ([...patches.values()].some(patch => patch.additions?.length || patch.task.status === 'succeeded')) { setMediaRefresh(value => value + 1); notifyLibraryChanged({ source: 'canvas_task_done' }) }
            // TASK-DONE-NOTIFY-20261114: remind from the written-back terminal state only.
            if (patches.size) remindRef.current?.(completionNotices({ patches, document: docRef.current, workflowId: currentWorkflowId, notified: notifiedTasks.current, eligible: watchedTasks.current }))
            if (Number.isInteger(synced.revision) && synced.revision > (workflowRef.current?.revision || 0)) adoptServerRevision(currentWorkflowId, synced.revision)
          }
        }
        setPollWarning(failed ? { workflowId: currentWorkflowId, count: failed } : null)
      } catch { /* the next cycle retries; per-node failures are counted above */ }
      finally {
        polling.current = false
        if (repollTasksRef.current && alive) { repollTasksRef.current = false; tick(true) }
      }
    }
    pollTasksNowRef.current = () => tick(true)
    const timer = setInterval(() => tick(false), 3000)
    const visible = () => { if (!document.hidden) tick(false) }
    document.addEventListener('visibilitychange', visible)
    return () => { alive = false; pollTasksNowRef.current = null; repollTasksRef.current = false; clearInterval(timer); document.removeEventListener('visibilitychange', visible) }
  }, [edit, adoptServerRevision])

  // result_unknown is server state; hydrate it for failed nodes after loading a canvas.
  useEffect(() => {
    const id = workflow?.id
    setUnknownTasks(new Set())
    if (!id) return undefined
    let alive = true
    const failed = docRef.current.nodes.filter(node => node.task?.id && node.task.status === 'failed').map(node => node.task.id)
    if (failed.length) getTaskStatuses(failed).then(result => {
      if (!alive || workflowRef.current?.id !== id) return
      setUnknownTasks(new Set(result.tasks.filter(task => task.status === 'failed' && task.result?.result_unknown === true).map(task => Number(task.id))))
    }).catch(() => {})
    return () => { alive = false }
  }, [workflow?.id])

  // TASK-DONE-NOTIFY-20261114: in-page reminders, unread count in the tab title, optional system notifications.
  const systemOn=systemEnabled({setting:systemSetting,permission})
  function locateNotice(notice){
    setDoneNotices(current=>current.filter(item=>item.key!==notice.key))
    const node=docRef.current.nodes.find(item=>item.id===notice.nodeId),rect=rootRef.current?.getBoundingClientRect()
    if(workflowRef.current?.id!==notice.workflowId||!node||!rect)return
    // Like the double-click locate, but the zoom level is kept: only pan the node to the centre and select it.
    stopViewAnimation();setFocusedGroup(null);interaction.selectSingle(node.id);rootRef.current.focus({preventScroll:true})
    const {width,height}=nodeGeometry(node)
    camera.glide()
    edit(current=>({...current,viewport:{...current.viewport,x:rect.width/2-(node.x+width/2)*current.viewport.zoom,y:rect.height/2-(node.y+height/2)*current.viewport.zoom}}),{history:false})
  }
  function showTitleCount(){if(titleBase.current===null)titleBase.current=baseTitle(document.title);document.title=titleWithCount(titleBase.current,unreadDone.current)}
  remindRef.current=notices=>{
    if(!notices.length||!mounted.current)return
    setDoneNotices(current=>mergeNotices(current,notices))
    if(!pageInForeground()){
      unreadDone.current+=notices.length;showTitleCount()
      if(systemOn)for(const notice of notices){try{const item=new Notification('Ink Traces',{body:notice.text,tag:`ink-task-${notice.taskId}`});item.onclick=()=>{try{window.focus()}catch{/* ignore */}locateNotice(notice);item.close()}}catch{/* notifications unavailable in this context */}}
    }
    if(shouldAskSystem({setting:systemSetting,permission:notificationPermission()}))setAskSystem(true)
  }
  useEffect(()=>{
    const clear=()=>{if(!pageInForeground()||!unreadDone.current)return;unreadDone.current=0;showTitleCount()}
    document.addEventListener('visibilitychange',clear);window.addEventListener('focus',clear)
    return()=>{document.removeEventListener('visibilitychange',clear);window.removeEventListener('focus',clear);if(titleBase.current!==null)document.title=titleBase.current}
  },[])
  useEffect(()=>{setDoneNotices([])},[workflow?.id])
  function chooseSystem(value){writeSystemSetting(value);setSystemSetting(value)}
  async function enableSystem(){
    setAskSystem(false)
    const current=notificationPermission()
    if(current==='unsupported'){notify?.('当前浏览器不支持系统通知','error');return}
    if(current==='denied'){setPermission(current);chooseSystem('off');notify?.('浏览器已阻止本站通知，请在浏览器的网站设置中允许后再开启','error');return}
    let result=current
    if(current==='default'){try{result=await Notification.requestPermission()}catch{result=notificationPermission()}}
    setPermission(result)
    if(result==='granted'){chooseSystem('on');notify?.('已开启系统完成通知','success')}
    else{chooseSystem('off');notify?.('浏览器未允许通知，已保持关闭','error')}
  }
  function declineSystem(){setAskSystem(false);chooseSystem('off')}

  async function newWorkflow({ focusTitle = false } = {}) {
    if (creatingWorkflow.current) return creatingWorkflow.current
    if (navigationRef.current || ioRef.current || generationLocks.current.size) return null
    navigationRef.current = true
    const operation = (async () => {
      setBusy(true)
      try {
        await save()
        let owner = projectIdRef.current
        if (!owner) { const createdProject = await createCanvasProject(uniqueProjectName(projects)); owner = createdProject.id; projectIdRef.current = owner; setProjectId(owner); setProjects(items => [createdProject, ...items]) }
        const created = await createCanvasWorkflow(owner, '未命名画布')
        await save()
        installWorkflow(created); setWorkflows(items => [created, ...items]); setError('')
        if (focusTitle) {
          if (railRef.current?.panel && !railRef.current?.pinned) railRef.current.close({ returnFocus: false })
          requestAnimationFrame(() => { titleInputRef.current?.focus({ preventScroll: true }); titleInputRef.current?.select() })
        }
        return created
      } catch (failure) { showError(failure); return null } finally { setBusy(false); creatingWorkflow.current = null; navigationRef.current = false }
    })()
    creatingWorkflow.current = operation
    return operation
  }
  // V140 #3: "创建新项目" first asks for the name (prefilled with a unique default); Esc cancels without creating.
  function requestNewProject() {
    if (navigationRef.current || ioRef.current || generationLocks.current.size) return false
    setError(''); setRenameMode('create'); setRenameDraft(uniqueProjectName(projects)); return true
  }
  async function newProject(name) {
    if (navigationRef.current || ioRef.current || generationLocks.current.size) return false
    navigationRef.current = true; setBusy(true)
    try {
      await save()
      const created = await createCanvasProject(name || uniqueProjectName(projects))
      const first = await createCanvasWorkflow(created.id, '未命名画布')
      await save()
      projectIdRef.current = created.id; setProjectId(created.id); setProjects(items => [created, ...items]); setWorkflows([first]); installWorkflow(first); setError(''); return true
    } catch (failure) { showError(failure); return false } finally { setBusy(false); navigationRef.current = false }
  }
  async function chooseProject(id) {
    if (String(projectIdRef.current) === String(id)) return true
    if (navigationRef.current || ioRef.current || generationLocks.current.size) return false
    navigationRef.current = true; setBusy(true)
    try {
      await save()
      const items = await listCanvasWorkflows(id)
      const full = items.length ? await getCanvasWorkflow(items[0].id) : await createCanvasWorkflow(id, '未命名画布')
      await save()
      projectIdRef.current = id; setProjectId(id); setWorkflows(items.length ? items : [full]); installWorkflow(full); setError(''); return true
    } catch (failure) { showError(failure); return false } finally { setBusy(false); navigationRef.current = false }
  }
  async function chooseWorkflow(id) {
    if (String(id) === String(workflowRef.current?.id)) return true
    if (navigationRef.current || ioRef.current || generationLocks.current.size) return false
    navigationRef.current = true; setBusy(true)
    try { await save(); const next = await getCanvasWorkflow(id); await save(); installWorkflow(next); setError(''); return true } catch (failure) { showError(failure); return false } finally { setBusy(false); navigationRef.current = false }
  }
  async function duplicateWorkflow(target = workflowRef.current) {
    if (!target?.id || navigationRef.current || ioRef.current || generationLocks.current.size) return null
    navigationRef.current = true; setBusy(true)
    try {
      await save()
      const created = await duplicateCanvasWorkflow(target.id)
      setWorkflows(items => [created, ...items])
      installWorkflow(created)
      setError('')
      notify?.(`已复制画布“${created.title}”`, 'success')
      return created
    } catch (failure) { showError(failure); return null } finally { setBusy(false); navigationRef.current = false }
  }
  const worldPoint = (clientX, clientY) => {
    const rect = rootRef.current.getBoundingClientRect(), view = docRef.current.viewport
    return { x: (clientX - rect.left - view.x) / view.zoom, y: (clientY - rect.top - view.y) / view.zoom }
  }
  function generationNode(type, position, asset = null) {
    const providerSelection = defaultProviderSelection(capabilities, type, canvasPreferences()), provider = selectedProvider(capabilities, providerSelection, type)
    const model = provider?.model || provider?.models?.[0]?.id || ''
    const params = {
      model, ratio: type === 'image' ? '1:1' : '16:9', duration: 5,
      resolution: type === 'image' ? '1K' : type === 'video' ? defaultVideoResolution(model, provider?.models, provider?.provider) : '720p',
      ...(type === 'video' && model === SEEDANCE_26 ? videoDefaults(model) : {}),
      ...(type === 'video' && isKlingModel(model) ? { video_mode: 'keyframe' } : {}),
    }
    return { id: uid(), type, title: asset?.name || nextGenerationNodeTitle(docRef.current.nodes, type), x: position.x, y: position.y, text: '', providerSelection, params, asset, candidates: asset ? [asset] : [], selectedCandidateId: asset?.id || null, task: null }
  }
  // UI-W1-CANVAS-20261203 #3 (user 12-03, I-10): chained creation. With one node selected that has a result, adding a
  // node from the bottom bar / add sheet / node menu places it to the right and connects that result as reference 1;
  // a drag from an output port released on empty canvas opens a menu that does the same at the drop point. Only the
  // node and the edge are created — never a generation. Over the model's reference limit: created but not connected.
  const DOWNSTREAM_LABEL = { image: '图像生成节点', video: '视频生成节点', audio: '音频生成节点' }
  function nodeHasResult(node) {
    return !!node && PORT_KINDS.includes(mediaKind(node)) && !!node.asset?.url && !(isMediaAsset(node.asset) && isDeletedMedia(node.asset.id))
  }
  function downstreamRefusal(sourceId, type) {
    const current = docRef.current, probe = { ...generationNode(type, { x: 0, y: 0 }), id: '__downstream_probe__' }
    return connectionRefusal(sourceId, probe.id, { ...current, nodes: [...current.nodes, probe] })
  }
  function addDownstreamNode(sourceId, type, point = null) {
    if (ioRef.current || conflictRef.current || navigationRef.current || !workflowRef.current) return null
    const current = docRef.current, source = current.nodes.find(node => node.id === sourceId)
    if (!source || !['image','video','audio'].includes(type)) return null
    if (current.nodes.length + 1 > 500 || current.edges.length + 1 > 2000) { showError('添加会超过画布上限（500节点／2000连线）'); return null }
    const sourceGeometry = nodeGeometry(source)
    const start = point || { x: source.x + sourceGeometry.width + NODE_PORT_SAFE_GAP, y: source.y }
    const position = freeNodePosition(current, { type }, start, { gap: point ? 24 : NODE_PORT_SAFE_GAP })
    const node = generationNode(type, position)
    const refusal = connectionRefusal(sourceId, node.id, { ...current, nodes: [...current.nodes, node] })
    try {
      edit(doc => { const added = { ...doc, nodes: [...doc.nodes, node], edges: refusal ? doc.edges : [...doc.edges, { id: uid(), source: sourceId, target: node.id }] }; return refusal ? added : joinSourceShot(added, sourceId, node.id) }, { description: refusal ? `添加${DOWNSTREAM_LABEL[type]}` : `添加下游${DOWNSTREAM_LABEL[type]}并接入参考 1` })
    } catch (failure) { showError(failure); return null }
    setFocusedGroup(null); setSelected(node.id); setSelectedEdge(null)
    requestAnimationFrame(() => {
      const rect = rootRef.current?.getBoundingClientRect(), doc = docRef.current
      const added = doc.nodes.find(item => item.id === node.id), upstream = doc.nodes.find(item => item.id === sourceId)
      if (!rect || !added || !upstream) return
      const next = viewportShowing(doc.viewport, [upstream, added].map(item => ({ x: item.x, y: item.y, ...nodeGeometry(item) })), rect, { bottom: FOCUS_BOTTOM_BAR + 24 })
      if (!sameViewport(doc.viewport, next)) edit(value => ({ ...value, viewport: next }), { history: false, transient: true })
    })
    if (refusal) { const reason = refusal.replace(/；未接入参考$/, ''); setError(`${reason}；新节点未接线`); notify?.(`${reason}；已新建节点但未接线`, 'warning') }
    else { const shotNumber = shotNumbers(docRef.current.shots).get(node.id); setError(''); notify?.(`已新建“${node.title}”并接入“${source.title}”为参考 1${shotNumber ? `，归入镜头 ${shotNumber}` : ''}（不会自动生成，${canvasModifier()}+Z 可撤销）`, 'success') }
    return node
  }
  // Bottom bar / add sheet: chain from the single selected node with a result when its output fits the new type.
  async function addNodeFromBar(type) {
    const id = interaction.selectedIds.length === 1 ? interaction.selectedIds[0] : null, source = id && docRef.current.nodes.find(node => node.id === id)
    if (nodeHasResult(source) && canConnect(source, { id: '__new__', type })) { const created = addDownstreamNode(source.id, type); if (created) return created }
    return addNode(type)
  }
  function openDownstreamMenu(sourceId, clientX, clientY) {
    const source = docRef.current.nodes.find(node => node.id === sourceId), rect = rootRef.current?.getBoundingClientRect()
    if (!source || !rect || ioRef.current || conflictRef.current) return
    const options = ['image','video','audio'].map(type => ({ type, label: DOWNSTREAM_LABEL[type], reason: downstreamRefusal(sourceId, type).replace(/；未接入参考$/, '') }))
    setContextMenu(null); setNodeMenu(null)
    setDownstreamMenu({ sourceId, sourceTitle: source.title, options, point: worldPoint(clientX, clientY), position: { x: clientX - rect.left, y: clientY - rect.top } })
  }
  async function addNode(type, point, asset = null) {
    if (!workflowRef.current && !await newWorkflow()) return
    const rect = rootRef.current.getBoundingClientRect()
    const geometry=nodeGeometry({type}),middle=worldPoint(rect.left+rect.width/2,rect.top+rect.height/2)
    // V140 #5: start at the requested point (or the viewport centre) and move to the nearest free slot.
    // FIX-B2 #3: without a requested point, the free slot is searched inside the visible area first.
    const view=docRef.current.viewport,margin=24/view.zoom,visible={x:-view.x/view.zoom+margin,y:-view.y/view.zoom+margin,width:rect.width/view.zoom-2*margin,height:(rect.height-FOCUS_BOTTOM_BAR)/view.zoom-2*margin}
    const start={x:middle.x-geometry.width/2,y:middle.y-geometry.height/2}
    let searchStart = start
    if (!point && docRef.current.nodes.length) {
      const pad = NODE_PORT_SAFE_GAP / 2
      const blocker = docRef.current.nodes.find(existing => {
        const g = nodeGeometry(existing)
        return start.x - pad < existing.x + g.width && start.x + geometry.width + pad > existing.x && start.y - pad < existing.y + g.height && start.y + geometry.height + pad > existing.y
      })
      if (blocker) {
        const bg = nodeGeometry(blocker)
        searchStart = { x: blocker.x + bg.width + 88, y: blocker.y }
      }
    }
    let position = point
      ? freeNodePosition(docRef.current, {type}, point, { gap: NODE_PORT_SAFE_GAP })
      : freeNodePositionInView(docRef.current, {type}, searchStart, visible, { gap: NODE_PORT_SAFE_GAP })
    if (!point) {
      const minGap = NODE_PORT_SAFE_GAP / 2
      const crowdsPort = docRef.current.nodes.some(existing => {
        const g = nodeGeometry(existing)
        return position.x - minGap < existing.x + g.width && position.x + geometry.width + minGap > existing.x && position.y - minGap < existing.y + g.height && position.y + geometry.height + minGap > existing.y
      })
      if (crowdsPort) position = freeNodePosition(docRef.current, {type}, searchStart, { gap: NODE_PORT_SAFE_GAP })
    }
    const node = generationNode(type, position, asset)
    edit(current => ({ ...current, nodes: [...current.nodes, node] })); setSelected(node.id); setSelectedEdge(null);requestAnimationFrame(()=>interaction.reveal(node.id))
    return node
  }
  function addAssetNodes(assets, targetId, point, titles = null) {
    const current = docRef.current, target = targetId && current.nodes.find(node => node.id === targetId)
    if (targetId && !target) throw new Error('目标节点不存在，请重新选择。')
    const unique = [...new Map(assets.map(asset => [asset.id,asset])).values()]
    if (target && unique.some(asset => !canConnect({id:'new-reference',type:'asset',asset},target))) throw new Error('素材类型不兼容：图像仅接受图片，视频接受图片/视频/音频，音频接受图片/视频/音频。')
    const rect = rootRef.current.getBoundingClientRect()
    const origin = point || (target ? {x:target.x - NODE_WIDTH - 60,y:target.y} : worldPoint(rect.left+rect.width/2-145,rect.top+rect.height/2-100))
    const nodes = [...current.nodes], edges = [...current.edges], added = []
    for (const [index,asset] of unique.entries()) {
      let source = nodes.find(node => node.type === 'asset' && node.asset?.id === asset.id)
      if (!source) {
        // V2-REAL-USE F9: avoid overlapping both existing nodes and node groups.
        const {x,y}=freeAssetNodePosition(current,nodes,{type:'asset',asset},origin,{target:Boolean(target)})
        source = {id:uid(),type:'asset',title:titles?.get(asset.id) || asset.name || '素材',x,y,text:'',params:{},asset,candidates:[asset],selectedCandidateId:asset.id,task:null};nodes.push(source)
      }
      added.push(source)
      if (target && !edges.some(edge => edge.source===source.id && edge.target===target.id)) edges.push({id:uid(),source:source.id,target:target.id})
    }
    if(nodes.length>500||edges.length>2000)throw new Error('添加会超过画布上限（500节点／2000连线），请减少素材数量')
    if(added.some(node=>Math.abs(node.x)>1e6||Math.abs(node.y)>1e6))throw new Error('添加位置超出画布坐标范围，请先平移视口')
    edit(() => ({...current,nodes,edges}));setSelected(target?.id || added[0]?.id || null);setSelectedEdge(null)
    return {created:nodes.length-current.nodes.length,reused:unique.length-(nodes.length-current.nodes.length)}
  }
  // LIBRARY-GLOBAL S5: library media are referenced directly (media id); nothing is copied into the canvas.
  // S7: `source` may be an async loader (folder pages). The owner project/canvas is captured and the I/O lock
  // (which disables project/canvas switching) is taken before reading, so a slow read never writes elsewhere.
  async function addProjectAssets(source,point=null,targetId=null,check=null) {
    if(ioRef.current||navigationRef.current||generationLocks.current.size)throw new Error('请等待当前操作完成后再添加素材')
    let projectOwner=projectIdRef.current,owner=workflowRef.current?.id||null,locked=true
    const switched=()=>projectIdRef.current!==projectOwner||(workflowRef.current?.id||null)!==owner
    const unlock=()=>{if(locked){locked=false;ioRef.current--;if(mounted.current)setIoCount(ioRef.current)}}
    ioRef.current++;setIoCount(ioRef.current)
    try {
      const mediaAssets=typeof source==='function'?await source():source
      if(switched())throw new Error('原画布已切换，未添加到其他画布')
      const assets=[...new Map(mediaAssets.filter(isMediaAsset).map(asset=>[asset.id,asset])).values()]
      if(!assets.length)throw new Error('文件夹中没有可添加的素材')
      const deleted=assets.find(asset=>isDeletedMedia(asset.id));if(deleted)throw new Error(`素材“${deleted.name}”已在素材库中删除，未添加`)
      check?.(mediaAssets)
      if(docRef.current.nodes.length+assets.length>500)throw new Error('所选素材会超过画布500节点上限，请选择更少的素材')
      if(!workflowRef.current){
        // newWorkflow refuses while I/O is locked; release and re-take synchronously around it.
        unlock();if(!await newWorkflow())throw new Error('无法创建画布，请重试')
        if(ioRef.current||navigationRef.current)throw new Error('请等待当前操作完成后再添加素材')
        projectOwner=projectIdRef.current;owner=workflowRef.current.id;locked=true;ioRef.current++;setIoCount(ioRef.current)
      }
      await Promise.race([preloadMediaSizes(assets),new Promise(r=>setTimeout(r,2500))])
      if(switched())throw new Error('原画布已切换，未添加到其他画布')
      if(targetId&&!docRef.current.nodes.some(n=>n.id===targetId))throw new Error('目标节点已不存在，未添加参考')
      const result=addAssetNodes(assets,targetId,point);await save();notify?.(targetId?`已追加 ${assets.length} 个参考到节点末尾`:`已添加 ${result.created} 个素材节点${result.reused?`，复用 ${result.reused} 个已有节点`:''}`,'success')
    }finally{unlock()}
  }
  // Drag from the asset tree (or its keyboard menu) onto a generation node:
  // append as references, one undo step; type/count limits refuse with a reason.
  async function addProjectReferences(source,kinds,targetId){
    const check=items=>{
      const target=docRef.current.nodes.find(n=>n.id===targetId)
      const issue=referenceDropError(target,target?[...resolveNodeInputs(target,docRef.current.nodes,docRef.current.edges).assets,...pendingReferenceEdges(target,docRef.current.nodes,docRef.current.edges).map(item=>({kind:item.kind}))]:[],kinds||items.map(asset=>asset.kind),target&&nodeProvider(capabilities,target))
      if(issue)throw new Error(`${issue}；未添加参考`)
    }
    if(typeof source!=='function')check(source)
    await addProjectAssets(source,null,targetId,check)
  }
  function dropProjectAssets(event){
    let payload;try{payload=JSON.parse(event.dataTransfer.getData(PROJECT_ASSET_DRAG))}catch{return}
    if(!Array.isArray(payload?.media)||!payload.media.length||!payload.media.every(isMediaAsset)){showError('只能拖入素材库中的素材');return}
    const targetElement=event.target.closest?.('[data-node-id]'),target=targetElement&&docRef.current.nodes.find(n=>n.id===targetElement.dataset.nodeId)
    const run=target&&['image','video','audio'].includes(target.type)?addProjectReferences(payload.media,payload.media.map(asset=>asset.kind),target.id):addProjectAssets(payload.media,worldPoint(event.clientX,event.clientY))
    run.catch(showError)
  }
  // User 11-17 Q2: the explicit "移除超出的 K 个参考" (one undo step); nothing is removed automatically.
  function removeOverLimit(id) {
    const node = docRef.current.nodes.find(item => item.id === id)
    if (!node) return
    try { const result = removeOverLimitReferences(docRef.current, id, {provider:nodeProvider(capabilities,node)}); if (!result.removed.length) return; edit(() => result.document, {description:`移除超出上限的 ${result.removed.length} 个参考`}); notify?.(`已移除 ${result.removed.length} 个超出上限的参考（${canvasModifier()}+Z 可撤销）`,'success') } catch (failure) { showError(failure) }
  }
  function clearReferences(id) { edit(current => ({...current,nodes:current.nodes.map(node => node.id===id?{...node,referenceAssets:[],referenceGroups:[]}:node),edges:current.edges.filter(edge=>edge.target!==id)})) }
  function removeReference(nodeId, asset) {
    if (!asset?.id) return
    edit(current => removeNodeReference(current, nodeId, asset.id), { description: `移除参考素材“${asset.name || asset.id}”` })
  }
  function openReferencePreview(asset, assets = []) {
    if (!asset?.url || (isMediaAsset(asset) && isDeletedMedia(asset.id))) return
    const live = (assets || []).filter(item => item?.url && !(isMediaAsset(item) && isDeletedMedia(item.id)))
    previewOwner.current = null
    setPreview(withPreviewPages(asset, live))
  }
  function closeContextMenu() {setContextMenu(null);rootRef.current?.focus()}
  function openContextMenu(event) {
    if(event.target.closest('.cv-node,.cv-properties,.cv-tools,.cv-viewport-tools,.cv-node-toolbar,.cv-rail,.cv-rail-panel,.cv-rail-panel-shell,.cv-sidebar-resizer,.cv-context-menu,.cv-alert,.cv-overlap-notice')) return
    event.preventDefault(); const rect=rootRef.current.getBoundingClientRect()
    const x=event.clientX || rect.left+rect.width/2,y=event.clientY || rect.top+rect.height/2
    setContextMenu({x:x-rect.left,y:y-rect.top,point:worldPoint(x,y)});setSelected(null);setSelectedEdge(null)
  }
  function deleteNode(id) {
    const node = docRef.current.nodes.find(item => item.id === id)
    if (ioRef.current || generationLocks.current.has(id) || isBusyTaskStatus(node?.task?.status)) return
    edit(current => ({ ...current, nodes: current.nodes.filter(node => node.id !== id), edges: current.edges.filter(edge => edge.source !== id && edge.target !== id) })); setSelected(null); setConnection(null)
  }
  // #3: keyboard delete of the whole selection as one undo step; busy/locked nodes stay and are reported.
  function deleteNodes(ids) {
    const current = docRef.current, existing = ids.filter(id => current.nodes.some(node => node.id === id))
    if (!existing.length) return false
    if (ioRef.current || navigationRef.current || conflictRef.current) { showError('请等待当前操作完成后再删除节点'); return true }
    const kept = existing.filter(id => generationLocks.current.has(id) || isBusyTaskStatus(current.nodes.find(node => node.id === id)?.task?.status))
    const removed = new Set(existing.filter(id => !kept.includes(id)))
    if (removed.size) edit(doc => ({ ...doc, nodes: doc.nodes.filter(node => !removed.has(node.id)), edges: doc.edges.filter(edge => !removed.has(edge.source) && !removed.has(edge.target)) }), { description: `删除 ${removed.size} 个节点` })
    setFocusedGroup(null); interaction.choose(kept); setSelectedEdge(null); setConnection(null); setNodeMenu(null)
    if (kept.length) showError(`${kept.length} 个生成中的节点未删除`); else setError('')
    rootRef.current?.focus({ preventScroll: true })
    return true
  }
  function deleteEdge(id) {
    if (!docRef.current.edges.some(edge => edge.id === id)) { setSelectedEdge(null); return false }
    edit(current => ({ ...current, edges: current.edges.filter(edge => edge.id !== id) }), { description: '移除连接' }); setSelectedEdge(null); rootRef.current?.focus({ preventScroll: true }); return true
  }
  const preselectedProvider=type=>defaultProviderSelection(capabilities,type,canvasPreferences())
  // Any explicit choice on a node becomes the next preselection for that node type.
  function rememberProvider(type,selection){
    if(!['image','video','audio'].includes(type)||!selection)return
    const next={...providerPreferences.current,[type]:{provider:selection.provider,profile_id:selection.profile_id||null}}
    providerPreferences.current=next
    if(workflowRef.current?.id)recentProvider.current.set(workflowRef.current.id,canvasRecentEntry(docRef.current,selection))
    saveCanvasProviderPreferences(next).catch(()=>notify?.('接口偏好未能保存到服务端，本次会话仍按最近选择预选','error'))
  }
  function copyNode(node) {
    try{const position=freeNodePosition(docRef.current,node,{x:node.x+40,y:node.y+40}),result=duplicateCanvasNode(docRef.current,node.id,uid,position,preselectedProvider)
    edit(()=>result.document,{description:`复制 1 个节点`});interaction.choose(result.ids)}catch(failure){showError(failure)}
  }
  function copySelection(ids = interaction.selectedIds){
    const list = (ids || []).filter(id => docRef.current.nodes.some(node => node.id === id))
    if(!workflowRef.current||!list.length)return false
    const copied = copyCanvasSelection(docRef.current,list,workflowRef.current.id)
    clipboard.current = copied
    sessionClipboard = copied
    pasteCount.current=0;refreshHistory();notify?.(`已复制 ${copied.nodes.length} 个节点，可在当前或其他画布粘贴`,'success');return true
  }
  function pasteSelection(anchor = null){
    const clip = clipboard.current || sessionClipboard
    if(!clip?.nodes?.length)return false
    clipboard.current = clip
    let targetAnchor = anchor
    const crossWorkflow = clip.workflowId !== workflowRef.current?.id
    const count = ++pasteCount.current
    if (!targetAnchor && crossWorkflow && rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect()
      const view = docRef.current.viewport
      const minX = Math.min(...clip.nodes.map(n => n.x)), minY = Math.min(...clip.nodes.map(n => n.y))
      const maxX = Math.max(...clip.nodes.map(n => n.x + nodeGeometry(n).width)), maxY = Math.max(...clip.nodes.map(n => n.y + nodeGeometry(n).height))
      const inView = (maxX * view.zoom + view.x) > 40 && (minX * view.zoom + view.x) < rect.width - 40
        && (maxY * view.zoom + view.y) > 40 && (minY * view.zoom + view.y) < rect.height - 80
      if (!inView) {
        const origin = worldPoint(rect.left + Math.min(120, rect.width * 0.2), rect.top + Math.min(100, rect.height * 0.2))
        targetAnchor = { x: origin.x + 40 * (count - 1), y: origin.y + 40 * (count - 1) }
      }
    }
    try{const result=pasteCanvasSelection(docRef.current,clip,workflowRef.current?.id,uid,40*count,preselectedProvider,targetAnchor?{anchor:targetAnchor}:{});edit(()=>result.document,{description:`粘贴 ${result.ids.length} 个节点`});interaction.choose(result.ids);setSelectedEdge(null)}catch(failure){showError(failure)}return true
  }
  function travelHistory(redo=false){
    if(ioRef.current||navigationRef.current||drag.current||conflictRef.current)return
    try{const previousIds=new Set(docRef.current.nodes.map(n=>n.id)),next=editHistory.current.apply(docRef.current,redo);if(next!==docRef.current)edit(()=>next,{history:false});const restored=next.nodes.filter(n=>!previousIds.has(n.id)).map(n=>n.id);interaction.choose(restored.length?restored:interaction.selectedIds.filter(id=>next.nodes.some(n=>n.id===id)));setSelectedEdge(null);setConnection(null);setHistoryNode(null);refreshHistory()}catch(failure){showError(failure)}
  }
  editCommands.current={cancel:interaction.cancel,handle:(key,shift)=>{
    if(ioRef.current||navigationRef.current||drag.current||conflictRef.current)return true
    if(key==='z'||key==='y'){travelHistory(key==='y'||shift);return true}
    return key==='c'?copySelection():pasteSelection()
  },remove:()=>selectedEdge?deleteEdge(selectedEdge):deleteNodes(interaction.selectedIds),
  pasteFiles:files=>{
    if(ioRef.current||navigationRef.current||conflictRef.current){showError('请等待当前操作完成后再粘贴素材');return}
    const pointer=lastPointer.current,point=pointer?worldPoint(pointer.x,pointer.y):null
    importFiles(files,point,null,'paste').catch?.(showError)
  }}
  // Shared by click-then-click and drag-to-connect (#2): same rules and messages.
  // Why `sourceId` cannot be connected into `id` (self, type, cycle, reference limit incl. pending — user 11-17), or ''.
  function connectionRefusal(sourceId, id, current = docRef.current) {
    if (sourceId === id) return '不能将节点连接到自身。'
    const source = current.nodes.find(node => node.id === sourceId), target = current.nodes.find(node => node.id === id)
    if (!canConnect(source,target)) return '素材类型不兼容：图像仅接受图片，视频接受图片/视频/音频，音频接受图片/视频/音频。'
    if (current.edges.some(edge => edge.source === sourceId && edge.target === id)) return ''
    const reachable = new Set([id]); let changed = true
    while (changed) { changed = false; for (const edge of current.edges) if (reachable.has(edge.source) && !reachable.has(edge.target)) { reachable.add(edge.target); changed = true } }
    if (reachable.has(sourceId)) return '该连接会形成循环，请调整连接方向。'
    const kind = mediaKind(source)
    // Legacy text sources keep their old behaviour (user 11-17 Q3: no new text ports); media follow the port limits.
    const limit = PORT_KINDS.includes(kind) && source.asset?.id && resolveNodeInputs(target,current.nodes,current.edges).assets.some(asset => asset.id === source.asset.id) ? null : PORT_KINDS.includes(kind) ? portAddError(target,current.nodes,current.edges,kind,{provider:nodeProvider(capabilities,target)}) : null
    return limit ? `${limit}；未接入参考` : ''
  }
  // Shared by click-then-click, drag-to-connect and keyboard (#2): same rules and messages. A drop on occupied
  // port N of the source's kind inserts the reference at position N (user 11-17 Q4) in the same undo step.
  function connectNodes(sourceId, id, port = null) {
    const current = docRef.current, refusal = connectionRefusal(sourceId, id, current)
    if (refusal) { showError(refusal); return false }
    if (current.edges.some(edge => edge.source === sourceId && edge.target === id)) { setConnection(null); return true }
    const source = current.nodes.find(node => node.id === sourceId), kind = mediaKind(source), assetId = source?.asset?.id
    const insertAt = port && port.kind === kind && port.index && assetId && port.source !== 'empty' ? port.index : null
    const targetNode = current.nodes.find(node => node.id === id), before = targetNode?.text
    const beforeIds = resolveNodeInputs(targetNode, current.nodes, current.edges).assets.map(asset => asset.id)
    try {
      edit(doc => {
        let added = { ...doc, edges: [...doc.edges, { id: uid(), source: sourceId, target: id }] }
        // Connected sources resolve before library picks, so a new edge would otherwise land in front of them. Keep
        // "append to the end" (spec §4.2) by writing the full order — only when the resolved order would differ.
        if (assetId && !beforeIds.includes(assetId)) {
          const ids = resolveNodeInputs(added.nodes.find(node => node.id === id), added.nodes, added.edges).assets.map(asset => asset.id)
          if (ids.at(-1) !== assetId) added = { ...added, nodes: added.nodes.map(node => node.id === id ? { ...node, referenceOrder: [...beforeIds, assetId] } : node) }
        }
        return insertAt ? insertNodeReferenceAt(added, id, assetId, insertAt) : added
      }, insertAt ? { description: `接入参考并插入为第 ${insertAt} 位` } : undefined)
    } catch (failure) { showError(failure); return false }
    setConnection(null); setError('')
    if (insertAt && docRef.current.nodes.find(node => node.id === id)?.text !== before) notify?.(`已同步更新提示词中的引用（${canvasModifier()}+Z 可撤销）`, 'success')
    return true
  }
  function port(id, kind, target = null) {
    if (kind === 'output') { if (suppressPortClick.current) { suppressPortClick.current = false; return } setConnection(id); return }
    if (!connection) { showError('请先点击上游节点右侧的输出连接点。'); return }
    connectNodes(connection, id, target)
  }
  function startPortDrag(event, id) {
    suppressPortClick.current = false
    if (event.button !== 0 || ioRef.current || conflictRef.current || drag.current) return
    portDragRef.current = { source: id, startX: event.clientX, startY: event.clientY, active: false, pointerId: event.pointerId }
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* capture is optional */ }
  }
  const dropTargetAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('.cv-world [data-node-id]')?.dataset.nodeId || null
  // The port under the pointer (kind/index/source), so a drop on occupied port N inserts at N.
  const dropPortAt = (x, y) => { const element = document.elementFromPoint(x, y)?.closest?.('.cv-world [data-port-kind]'); return element && !element.dataset.portGroup ? { kind: element.dataset.portKind, index: Number(element.dataset.portIndex) || null, source: element.dataset.portSource } : null }
  const portDragHandlers = useRef(null)
  portDragHandlers.current = {
    move(event) {
      const state = portDragRef.current
      if (!state || event.pointerId !== state.pointerId) return
      if (!state.active && Math.hypot(event.clientX - state.startX, event.clientY - state.startY) <= 4) return
      state.active = true
      const hover = dropTargetAt(event.clientX, event.clientY)
      setPortDrag({ source: state.source, point: worldPoint(event.clientX, event.clientY), target: hover && hover !== state.source ? hover : null })
    },
    end(event, cancelled = false) {
      const state = portDragRef.current
      if (!state || event.pointerId !== state.pointerId) return
      portDragRef.current = null
      if (!state.active) return
      suppressPortClick.current = true; setPortDrag(null)
      if (cancelled) return
      const target = dropTargetAt(event.clientX, event.clientY)
      if (target) { connectNodes(state.source, target, dropPortAt(event.clientX, event.clientY)); return }
      // UI-W1 #3: released on empty canvas → offer a new downstream node (nothing is created until one is chosen).
      const under = document.elementFromPoint(event.clientX, event.clientY)
      if (under && rootRef.current?.contains(under) && !under.closest('button,a,input,textarea,select,[role=menu],[role=dialog],[role=toolbar],.cv-tools,.cv-minimap')) openDownstreamMenu(state.source, event.clientX, event.clientY)
    },
  }
  useEffect(() => {
    const move = event => portDragHandlers.current.move(event), up = event => portDragHandlers.current.end(event), cancel = event => portDragHandlers.current.end(event, true)
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel) }
  }, [])
  // #7: preview the node's current result; closing returns focus to the node.
  const previewOwner = useRef(null)
  function openPreview(id) {
    const node = docRef.current.nodes.find(item => item.id === id)
    if (!node?.asset?.url) return
    previewOwner.current = id; setPreview({ ...node.asset, items: previewItems(node, docRef.current) })
  }
  function closePreview() {
    const id = previewOwner.current; previewOwner.current = null; setPreview(null)
    if (id) requestAnimationFrame(() => rootRef.current?.querySelector(`.cv-world [data-node-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }))
  }
  // #7a: animated camera move; any wheel/drag/zoom input stops it immediately.
  const viewAnimation = useRef(null)
  function stopViewAnimation() { camera.stop(); if (viewAnimation.current) { cancelAnimationFrame(viewAnimation.current.frame); const last = viewAnimation.current.last; viewAnimation.current = null; if (last) edit(current => ({ ...current, viewport: last }), { history: false }) } }
  function focusZoom(id) {
    const node = docRef.current.nodes.find(item => item.id === id), rect = rootRef.current?.getBoundingClientRect()
    if (!node || !rect) return
    stopViewAnimation(); setFocusedGroup(null); interaction.selectSingle(id); rootRef.current.focus({ preventScroll: true }); if (panelPrefs.collapsed) panelPrefs.setCollapsed(false)
    const target = focusViewport(node, { width: rootRef.current.clientWidth || rect.width, height: rootRef.current.clientHeight || rect.height }), from = { ...docRef.current.viewport }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { edit(current => ({ ...current, viewport: target }), { history: false }); return }
    const start = performance.now(), ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
    // Interpolate in log-zoom and keep the node's centre on a straight screen path so the node stays in view.
    const cx = node.x + nodeGeometry(node).width / 2, cy = node.y + nodeGeometry(node).height / 2
    const sx = from.x + cx * from.zoom, sy = from.y + cy * from.zoom, tx = target.x + cx * target.zoom, ty = target.y + cy * target.zoom
    const step = now => {
      const t = Math.min(1, (now - start) / FOCUS_MS), k = ease(t), zoom = Math.exp(Math.log(from.zoom) + (Math.log(target.zoom) - Math.log(from.zoom)) * k)
      const px = sx + (tx - sx) * k, py = sy + (ty - sy) * k, viewport = t >= 1 ? target : { zoom, x: px - cx * zoom, y: py - cy * zoom }
      if (t >= 1) { viewAnimation.current = null; edit(current => ({ ...current, viewport }), { history: false }); return }
      viewAnimation.current = { frame: requestAnimationFrame(step), last: viewport }
      edit(current => ({ ...current, viewport }), { history: false, transient: true })
    }
    viewAnimation.current = { frame: requestAnimationFrame(step), last: null }
  }
  function startDrag(event,node,options) {stopViewAnimation();setFocusedGroup(null);setContextMenu(null);setNodeMenu(null);interaction.startNode(event,node,options);setSelectedEdge(null) }
  function startSurface(event) { stopViewAnimation(); setContextMenu(null);setNodeMenu(null);interaction.startSurface(event) }
  function captureSurfacePointer(event) {
    if (event.pointerType !== 'touch' || !interaction.hasActiveTouch() || portDragRef.current) return
    if (event.target.closest?.('.cv-bottom-dock,.cv-node-toolbar,.cv-context-menu,.cv-history-popover,.cv-mobile-selected-bar,.cv-alert,.cv-overlap-notice,.cv-done-notices,.cv-connection-note')) return
    stopViewAnimation(); setContextMenu(null); setNodeMenu(null); interaction.startSurface(event)
  }
  function movePointer(event) { interaction.move(event) }
  function zoomAt(factor, x, y) {
    stopViewAnimation()
    const rect = rootRef.current.getBoundingClientRect(), cx = x ?? rect.width / 2, cy = y ?? rect.height / 2
    edit(current => { const view = current.viewport, zoom = Math.min(MAX_ZOOM, Math.max(.2, view.zoom * factor)); const scale = zoom / view.zoom; return { ...current, viewport: { x: cx - (cx - view.x) * scale, y: cy - (cy - view.y) * scale, zoom } } })
  }
  const stepZoom = factor => { camera.glide(180); zoomAt(factor) }
  const zoomRef = useRef(zoomAt); zoomRef.current = zoomAt
  useEffect(() => {
    const surface = rootRef.current
    if (!surface) return
    const wheel = event => {
      if (event.target.closest('textarea,input,select,video,audio,.cv-node-text,.cv-properties,.cv-tools,.cv-viewport-tools,.cv-node-toolbar,.cv-rail,.cv-rail-panel,.cv-context-menu')) return
      event.preventDefault(); const rect = surface.getBoundingClientRect(); zoomRef.current(Math.exp(-event.deltaY * .0015), event.clientX - rect.left, event.clientY - rect.top)
    }
    surface.addEventListener('wheel', wheel, { passive: false }); return () => surface.removeEventListener('wheel', wheel)
  }, [loading])
  function organize(){if(!docRef.current.nodes.length||ioRef.current||navigationRef.current||drag.current||conflictRef.current)return;try{edit(organizeCanvas,{description:`整理画布（${docRef.current.nodes.length}个节点）`});setOverlapCount(0);fit()}catch(failure){showError(failure)}}
  function fitView() {
    const nodes = docRef.current.nodes
    if (!nodes.length || !rootRef.current) return null
    const bounds=[...nodes.map(n=>({x:n.x,y:n.y,...nodeGeometry(n)})),...(docRef.current.groups||[]).map(group=>groupBounds(group,nodes)).filter(Boolean)],rect = rootRef.current.getBoundingClientRect(), minX = Math.min(...bounds.map(n => n.x)), minY = Math.min(...bounds.map(n => n.y)), maxX = Math.max(...bounds.map(n => n.x + n.width)), maxY = Math.max(...bounds.map(n => n.y + n.height))
    return fitViewport({ minX, minY, maxX, maxY }, rect)
  }
  function fit() {
    const viewport = fitView()
    camera.glide()
    if (viewport) edit(current => ({ ...current, viewport }))
  }
  // CANVAS-OVERVIEW-20261222: zoom presets keep the selection in the middle; without one they keep the canvas centre.
  const selectionBounds = () => nodesBounds(docRef.current.nodes.filter(node => interaction.selectedIds.includes(node.id)))
  const surfaceInnerSize = () => ({ width: rootRef.current.clientWidth, height: rootRef.current.clientHeight })
  function zoomTo(zoom) {
    const bounds = selectionBounds()
    camera.glide()
    if (!bounds) { zoomAt(zoom / docRef.current.viewport.zoom); return }
    stopViewAnimation()
    const viewport = centerBounds(bounds, surfaceInnerSize(), zoom)
    edit(current => ({ ...current, viewport }))
  }
  function fitSelection() {
    const bounds = selectionBounds()
    if (!bounds) return
    stopViewAnimation()
    const viewport = fitViewport(bounds, surfaceInnerSize())
    camera.glide()
    edit(current => ({ ...current, viewport }))
  }
  // UI-W1-CANVAS-20261203 #8 (mobile #16): on a phone, entering a canvas fits all nodes on screen for display only.
  // The fitted viewport is not saved: saves keep the stored viewport until the user pans/zooms on their own.
  useEffect(() => {
    const id = workflow?.id
    if (!id || autoFitPending.current !== id || loading) return
    autoFitPending.current = null
    if (!isMobile || !docRef.current.nodes.length) return
    const frame = requestAnimationFrame(() => {
      if (workflowRef.current?.id !== id) return
      const viewport = fitView()
      if (!viewport) return
      displayFit.current = { workflowId: id, viewport, saved: docRef.current.viewport }
      edit(current => ({ ...current, viewport }), { history: false, transient: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [workflow?.id, loading, isMobile, edit])
  async function importFiles(files, point, targetId, origin = 'canvas_upload') {
    if (!files.length) return
    if (!workflowRef.current && !await newWorkflow()) return
    const owner = workflowRef.current.id
    const batchTarget = targetId && docRef.current.nodes.find(node => node.id === targetId)
    const rect = rootRef.current.getBoundingClientRect()
    const batchOrigin = point || (batchTarget ? {x:batchTarget.x-NODE_WIDTH-60,y:batchTarget.y} : worldPoint(rect.left+rect.width/2-145,rect.top+rect.height/2-100))
    ioRef.current += 1; setIoCount(ioRef.current)
    // CANVAS-INPUT-20261114 #1: upload every file first, then add all nodes in one edit (one undo step per drop/paste).
    // A deduplicated upload returns the existing library media (its stored name); the new node keeps this file's name.
    const uploaded = [], problems = [], titles = new Map(), validFiles = []
    let folderFallback = false
    for (const file of [...files]) {
      const kind = (file.type || '').split('/')[0]
      if (!['image', 'video', 'audio'].includes(kind)) { problems.push(`不支持的素材类型：${file.name || file.type || '未知文件'}（仅支持图片、视频、音频）`); continue }
      const target = targetId && docRef.current.nodes.find(node => node.id === targetId)
      if (target && !canConnect({id:'uploaded-reference',type:'asset',asset:{kind}},target)) { problems.push('所选素材类型不能接入该生成节点。'); continue }
      validFiles.push(file)
    }
    const totalFiles = validFiles.length
    const totalBytes = validFiles.reduce((sum, file) => sum + (Number(file?.size) > 0 ? Number(file.size) : 0), 0)
    let completedBytes = 0
    try {
    for (let index = 0; index < validFiles.length; index += 1) {
      const file = validFiles[index]
      const fileName = file.name || '素材'
      const fileSize = Number(file?.size) > 0 ? Number(file.size) : 0
      if (mounted.current) {
        setUploadProgress(computeBatchUploadProgress({
          totalFiles,
          currentIndex: index + 1,
          fileName,
          completedBytes,
          totalBytes,
          fileLoaded: 0,
          fileTotal: fileSize,
          phase: 'uploading',
        }))
      }
      try {
        const saved = await uploadCanvasLibraryMedia(file, {
          origin,
          folderId: uploadFolderRef.current,
          onProgress: ({ loaded, total, phase }) => {
            if (!mounted.current) return
            setUploadProgress(computeBatchUploadProgress({
              totalFiles,
              currentIndex: index + 1,
              fileName,
              completedBytes,
              totalBytes,
              fileLoaded: loaded,
              fileTotal: total || fileSize,
              phase,
            }))
          },
        })
        if (saved.folderFallback) { folderFallback = true; setUploadFolder(null) }
        if (workflowRef.current?.id !== owner) { problems.push('素材已保存到素材库；当前画布已切换，未添加节点，可从素材库拖入。'); uploaded.length = 0; break }
        uploaded.push(saved.asset); if (file.name) titles.set(saved.asset.id, cutText(file.name, 240))
      } catch (failure) { const status = failure?.response?.status; problems.push(`${file.name || '文件'}：${status === 413 ? '文件过大，超过服务器上传上限' : messageOf(failure)}`) }
      completedBytes += fileSize
    }
    if (uploaded.length && workflowRef.current?.id === owner) {
      if (mounted.current) {
        setUploadProgress(computeBatchUploadProgress({
          totalFiles,
          currentIndex: totalFiles,
          fileName: validFiles[validFiles.length - 1]?.name || '素材',
          completedBytes: totalBytes,
          totalBytes,
          phase: 'saving',
        }))
      }
      try { addAssetNodes(uploaded,targetId,{x:batchOrigin.x,y:batchOrigin.y},titles); await save() } catch (failure) { problems.push(messageOf(failure)) }
    }
    if (folderFallback) problems.push('画布上传文件夹已不存在，素材已存到素材库根目录')
    if (problems.length) showError(problems.join('；'))
    } finally { ioRef.current -= 1; if (mounted.current) { setIoCount(ioRef.current); setUploadProgress(null) } }
  }
  // FRAME-CAPTURE-20261114: capture a still from a video node and add it as an image material
  // node to the right of the source, through the same upload path as paste/drop (one undo step).
  function nodePlayer(id) { return rootRef.current?.querySelector(`[data-node-id="${CSS.escape(id)}"] video`) || null }
  function currentFrameNote(id) {
    const player = nodePlayer(id)
    if (!player || !(player.played?.length || player.currentTime > 0)) return '节点内播放器未播放过，将截取首帧'
    return `${player.paused ? '暂停于' : '播放中，将暂停于'} ${formatFrameTime(player.currentTime)}`
  }
  async function captureFrame(id, tail) {
    setNodeMenu(null)
    const node = docRef.current.nodes.find(item => item.id === id), owner = workflowRef.current?.id
    if (!node?.asset?.url || mediaKind(node) !== 'video' || !owner) { showError('该节点没有可截取的视频'); return }
    if (ioRef.current) { showError('请等待当前操作完成后再截帧'); return }
    let time = 0, note = ''
    if (!tail) {
      const player = nodePlayer(id)
      if (player && (player.played?.length || player.currentTime > 0)) { if (!player.paused) player.pause(); time = player.currentTime }
      else note = '节点内播放器未播放过，已截取首帧'
    }
    let frame
    try { frame = await captureVideoFrame(node.asset.url, { tail, time }) } catch (failure) { showError(`截帧失败：${messageOf(failure)}；未新建节点`); return }
    if (!mounted.current || workflowRef.current?.id !== owner) return
    const name = frameFileName(node.title, { tail, time: frame.time }), before = docRef.current.nodes.length
    const source = docRef.current.nodes.find(item => item.id === id) || node
    await importFiles([new File([frame.blob], name, { type: 'image/png' })], { x: source.x + nodeGeometry(source).width + 60, y: source.y }, null, 'frame')
    if (mounted.current && docRef.current.nodes.length > before) notify?.(`已截取 ${name}（${frame.width}×${frame.height}）${note ? `；${note}` : ''}`)
  }
  function pickFile(id = null, point = null) {
    if (keyframeSlot.current !== id) keyframeSlot.current = null
    const target = id && docRef.current.nodes.find(node => node.id === id)
    uploadTarget.current = id; uploadPoint.current = point
    const audioAccept = target?.type === 'audio' && (referenceLimits(target, nodeProvider(capabilities, target))?.video || 0) > 0
      ? 'image/*,video/*,audio/*'
      : 'image/*,audio/*'
    fileRef.current.accept = target?.type === 'image' ? 'image/*' : target?.type === 'audio' ? audioAccept : 'image/*,video/*,audio/*'
    fileRef.current.multiple = true
    fileRef.current.click()
  }
  async function refreshCapabilities() {
    const caps = await getCanvasCapabilities()
    if (mounted.current) setCapabilities(caps)
  }
  // GROUP-RUN-20261115 B5: server-side group runs (state polled from the server; never edits member node fields).
  const groupRunBlock='该节点正在节点组运行中，由组运行按顺序提交，不能手动生成；如需单独生成请先取消整组'
  const groupRun=useGroupRunController({workflowId:workflow?.id,save,getRevision:()=>workflowRef.current?.revision,titleOf:id=>docRef.current.nodes.find(n=>n.id===id)?.title||id,groupTitleOf:id=>docRef.current.groups?.find(g=>g.id===id)?.title||id,showError})
  // QA D-L1: show results of members the server submits while this page is open (task poll + task-sync; runtime only, no save).
  useEffect(()=>{if(adoptGroupRunTasks(docRef.current,groupRun.runs)!==docRef.current)edit(current=>adoptGroupRunTasks(current,groupRun.runs),{history:false,runtime:true,transient:true})},[groupRun.runs,edit])
  async function generate(id) {
    if (groupRun.owningRun(id)) { showError(groupRunBlock); return }
    if (generationLocks.current.has(id) || conflictRef.current) return
    const owner = workflowRef.current?.id
    const node = docRef.current.nodes.find(item => item.id === id)
    if (!owner || !node || !['image','video','audio'].includes(node.type) || isBusyTaskStatus(node.task?.status)) return
    generationLocks.current.add(id); setGenerationCount(generationLocks.current.size); setError('')
    let submitted = false, receivedTask = null
    const snapshot = docRef.current
    try {
      patchNode(id, { task: { id: null, status: 'submitting', error: null } },true)
      await refreshCapabilities()
      await save()
      submitted = true
      const task = await submitCanvasGeneration(owner, snapshot.nodes.find(item => item.id === id), snapshot.nodes, snapshot.edges)
      receivedTask = task
      if (task?.id) watchedTasks.current.add(Number(task.id))
      if (workflowRef.current?.id === owner) { patchNode(id, { task: documentTask(task) },true); if(task.invalidStatus)showError(`${INVALID_STATUS_LABEL}：提交返回了未知状态“${task.invalidStatus}”，已按等待生成记录并继续以服务端状态为准`); await save() }
    } catch (failure) {
      if (workflowRef.current?.id === owner) {
        const status = failure?.status || failure?.response?.status
        const knownRejection = failure.validation || (status >= 400 && status < 500)
        if (status === 409 || failure.validation) await refreshCapabilities().catch(() => {})
        if (!receivedTask) patchNode(id, { task: { id: null, status: submitted && !knownRejection ? 'unknown' : 'failed', error: messageOf(failure) } },true)
        await save().catch(() => {})
      }
      showError(failure)
    } finally { generationLocks.current.delete(id); if (mounted.current) setGenerationCount(generationLocks.current.size) }
  }
  const isUnknownResult=node=>node?.task?.status==='failed'&&unknownTasks.has(Number(node.task.id))
  // P0-CANVAS-CANCEL-20261120: single-node cancel for pending/preparing/processing canvas tasks.
  // Never writes non-vocabulary statuses, never triggers extra canvas PUT churn, and never harms result_unknown.
  async function cancelNodeTask(nodeId) {
    const owner = workflowRef.current?.id
    const node = docRef.current.nodes.find(item => item.id === nodeId)
    if (!owner || !node || !isCancellableTask(node.task) || isUnknownResult(node)) return
    const taskId = Number(node.task.id)
    if (cancellingTasksRef.current.has(taskId)) return
    const isQueued = node.task.status === 'pending' || node.task.status === 'preparing'
    const inGroupRun = Boolean(groupRun.owningRun(nodeId))
    const baseMessage = isQueued
      ? `任务 #${taskId} 尚在排队，取消后不会发起生成；确认取消？`
      : `取消进行中的任务后，若请求已发往外部服务，可能仍会产生部分费用；确认取消任务 #${taskId}？`
    const confirmed = await askConfirm({
      title: '取消任务',
      message: inGroupRun ? (
        <>
          <p>{baseMessage}</p>
          <p>该节点属于正在运行的节点组：取消当前任务只会阻断其下游节点，组内其他独立分支不受影响（如需停止整组未提交节点，请使用节点组的“取消整组”）。</p>
        </>
      ) : baseMessage,
      confirmLabel: '确认取消任务',
      cancelLabel: '继续运行',
      danger: true,
    })
    if (!confirmed || !mounted.current || workflowRef.current?.id !== owner) return
    const latest = docRef.current.nodes.find(item => item.id === nodeId)
    if (!latest || !isCancellableTask(latest.task) || Number(latest.task.id) !== taskId || isUnknownResult(latest)) {
      notify?.(`任务 #${taskId} 状态已变化，已同步最新状态`, 'info')
      syncRetry.current.delete(taskId)
      pollTasksNowRef.current?.()
      return
    }
    if (cancellingTasksRef.current.has(taskId)) return
    cancellingTasksRef.current.add(taskId)
    setCancellingTasks(new Set(cancellingTasksRef.current))
    try {
      const result = await cancelCanvasTask(taskId)
      if (!mounted.current || workflowRef.current?.id !== owner) return
      if (!result.status) {
        showError(`${INVALID_STATUS_LABEL}：取消任务返回未知状态“${result.invalidStatus || ''}”，正在重新同步`)
        syncRetry.current.delete(taskId)
        pollTasksNowRef.current?.()
        return
      }
      if (result.resultUnknown) setUnknownTasks(current => new Set([...current, taskId]))
      const nextTask = { id: taskId, status: result.status, error: result.error || null }
      edit(current => applyTaskUpdates(current, new Map([[nodeId, { task: nextTask, additions: [] }]])), { history: false, runtime: true, transient: true })
      setError('')
      if (result.status === 'cancelled') {
        notifiedTasks.current.add(taskId)
        notify?.(`已取消任务 #${taskId}${result.providerNotice ? `。${result.providerNotice}` : ''}`, result.providerNotice ? 'info' : 'success')
        syncCanvasTasks(owner, [taskId]).then(synced => {
          if (mounted.current && workflowRef.current?.id === owner && Number.isInteger(synced?.revision) && synced.revision > (workflowRef.current?.revision || 0)) {
            adoptServerRevision(owner, synced.revision)
          }
        }).catch(() => {})
      } else if (result.status === 'cancel_requested') {
        notify?.(`已请求取消任务 #${taskId}，${result.providerNotice || '等待执行器停止'}`, 'info')
      }
      if (inGroupRun || groupRun.owningRun(nodeId)) groupRun.refresh?.()
    } catch (failure) {
      if (!mounted.current || workflowRef.current?.id !== owner) return
      showError(failure)
      syncRetry.current.delete(taskId)
      pollTasksNowRef.current?.()
      if (inGroupRun || groupRun.owningRun(nodeId)) groupRun.refresh?.()
    } finally {
      cancellingTasksRef.current.delete(taskId)
      if (mounted.current) setCancellingTasks(new Set(cancellingTasksRef.current))
    }
  }
  // Regenerating after an unknown result may bill twice: require explicit confirmation.
  function requestGenerate(id){const node=docRef.current.nodes.find(item=>item.id===id);if(isUnknownResult(node)){setGenerateConfirm(id);return}generate(id)}
  function planSelection(){return batchRunPlan(docRef.current,interaction.selectedIds,{videoSeconds:Object.fromEntries(batchVideos.map(video=>[video.url,video.duration])),providerFor:node=>nodeProvider(capabilities,node),isUnknownResult,isLocked:id=>generationLocks.current.has(id)})}
  // Each ready node is submitted as its own task, one after another; a rejected
  // node does not stop the rest and no downstream node is started automatically.
  async function runBatch(ids){let submitted=0,failed=0;const owner=workflowRef.current?.id;for(const id of ids){if(workflowRef.current?.id!==owner||!mounted.current)break;const node=docRef.current.nodes.find(item=>item.id===id);if(!node||isUnknownResult(node)||isBusyTaskStatus(node.task?.status))continue;await generate(id);const after=docRef.current.nodes.find(item=>item.id===id)?.task;if(after?.id&&!isFailureTaskStatus(after.status))submitted++;else failed++}if(mounted.current)notify?.(`已提交 ${submitted} 个节点任务${failed?`，${failed} 个未提交或结果未知，请查看节点状态`:''}`,failed?'error':'success')}
  async function linkTask(nodeId, taskId) {
    const id = Number(taskId), owner = workflowRef.current?.id
    if (!Number.isInteger(id) || id <= 0) { showError('请输入有效的本地任务编号。'); return }
    ioRef.current += 1; setIoCount(ioRef.current)
    try {
      const result = await getCanvasTask(owner, id)
      if (workflowRef.current?.id !== owner) return
      const node = docRef.current.nodes.find(item => item.id === nodeId)
      if (!node) return
      const type = result.type || result.kind || result.assets?.[0]?.kind
      if (!type) throw new Error('暂时无法确认任务类型，请稍后重试关联。')
      if (type !== node.type || result.assets?.some(asset => asset.kind !== node.type)) throw new Error('任务类型与当前节点不一致。')
      if (!isServerTaskStatus(result.status)) throw new Error(`${INVALID_STATUS_LABEL}：任务返回未知状态“${String(result.status).slice(0,40)}”，未关联，请稍后重试。`)
      const assets = result.assets || [], candidates = [...new Map([...(node.candidates || []), ...assets].map(asset => [asset.id, asset])).values()]
      patchNode(nodeId, { task: { id: result.id, status: result.status, error: result.error || null }, candidates, ...(assets.length ? { asset: assets[0], selectedCandidateId: assets[0].id } : {}) },true)
      if(result.resultUnknown)setUnknownTasks(current=>new Set([...current,Number(result.id)]))
      await save(); setError('')
    } catch (failure) { showError(failure) } finally { ioRef.current -= 1; if (mounted.current) setIoCount(ioRef.current) }
  }
  function openNodeMenu(id,event) {
    if(ioRef.current)return
    event.preventDefault();event.stopPropagation();const rect=rootRef.current.getBoundingClientRect()
    const keyboard=event.type==='keydown',nodeRect=event.currentTarget?.getBoundingClientRect();if(!interaction.selectedIds.includes(id))setSelected(id);setContextMenu(null);setNodeMenu({id,x:(keyboard?nodeRect.left+30:event.clientX)-rect.left,y:(keyboard?nodeRect.top+35:event.clientY)-rect.top})
  }
  function assetOwner(id,action="替换素材") {const node=docRef.current.nodes.find(item=>item.id===id);return {workflowId:workflowRef.current?.id,nodeId:id,assetId:node?.asset?.id,kind:node?.asset?.kind,description:`${action}：节点“${node?.title}”`}}
  async function saveAssetVersion(owner,file,origin='canvas_upload') {
    if(!owner.workflowId || workflowRef.current?.id!==owner.workflowId)throw new Error('原画布已切换，未替换当前素材')
    const node=docRef.current.nodes.find(item=>item.id===owner.nodeId)
    if(!node || node.asset?.id!==owner.assetId)throw new Error('原素材节点已改变，请重新操作')
    if(owner.kind==='image' && node.candidates?.length>=100 && !owner.versionPending)throw new Error('图片历史版本已达100个，请创建新素材节点')
    if(file.type.split('/')[0]!==owner.kind)throw new Error('替换素材必须保持原媒体类型')
    ioRef.current++;setIoCount(ioRef.current)
    const fileName=file.name||'素材',fileSize=Number(file?.size)>0?Number(file.size):0
    if(mounted.current)setUploadProgress(computeBatchUploadProgress({totalFiles:1,currentIndex:1,fileName,completedBytes:0,totalBytes:fileSize,fileLoaded:0,fileTotal:fileSize,phase:'uploading'}))
    try {
      const saved=await uploadCanvasLibraryMedia(file,{origin,folderId:uploadFolderRef.current,onProgress:({loaded,total,phase})=>{if(mounted.current)setUploadProgress(computeBatchUploadProgress({totalFiles:1,currentIndex:1,fileName,completedBytes:0,totalBytes:fileSize,fileLoaded:loaded,fileTotal:total||fileSize,phase}))}}),asset=saved.asset
      if(saved.folderFallback)setUploadFolder(null)
      if(workflowRef.current?.id!==owner.workflowId || docRef.current.nodes.find(item=>item.id===owner.nodeId)?.asset?.id!==owner.assetId)throw new Error('原素材节点已改变，文件已保存到素材库，未替换当前素材')
      if(mounted.current)setUploadProgress(computeBatchUploadProgress({totalFiles:1,currentIndex:1,fileName,completedBytes:fileSize,totalBytes:fileSize,phase:'saving'}))
      const result=switchAssetVersion(docRef.current,owner.nodeId,asset,true);edit(()=>result.document,{description:owner.description});owner.assetId=asset.id;owner.versionPending=true;await save();owner.versionPending=false;if(result.warnings.length)showError(result.warnings.join('；'))
    } catch(failure) {throw new Error(messageOf(failure))} finally {ioRef.current--;if(mounted.current){setIoCount(ioRef.current);setUploadProgress(null)}}
  }
  async function rotateNode(id) {
    if(ioRef.current)return
    const owner=assetOwner(id,"旋转图片"),node=docRef.current.nodes.find(item=>item.id===id)
    ioRef.current++;setIoCount(ioRef.current)
    try{const file=await rotateImageFile(node.asset);await saveImageResult(owner,file)}catch(e){showError(e)}finally{ioRef.current--;setIoCount(ioRef.current)}
  }
  function annotateNode(id) {if(ioRef.current)return;const owner=assetOwner(id,"标注图片");annotationOwner.current=owner;setAnnotation({owner,asset:docRef.current.nodes.find(n=>n.id===id).asset});ioRef.current++;setIoCount(ioRef.current)}
  // CANVAS-LAYOUT-2-WIRE-20261118 (user 11-17 Q5): image tools on an image asset node keep their behaviour (new
  // version of that node, the old file stays in the library). On an image generation node the edited / rotated /
  // annotated image is saved as a NEW library asset placed as a new asset node beside it; the result is untouched.
  async function saveImageResult(owner,file){
    const node=docRef.current.nodes.find(item=>item.id===owner.nodeId)
    if(!node||node.type==='asset')return saveAssetVersion(owner,file,'save_as')
    if(!owner.workflowId||workflowRef.current?.id!==owner.workflowId)throw new Error('原画布已切换，未保存编辑结果')
    if(node.asset?.id!==owner.assetId)throw new Error('节点结果已改变，请重新操作')
    if(file.type.split('/')[0]!=='image')throw new Error('编辑结果必须是图片')
    ioRef.current++;setIoCount(ioRef.current)
    try{
      const saved=await uploadCanvasLibraryMedia(file,{origin:'save_as',folderId:uploadFolderRef.current}),asset=saved.asset
      if(saved.folderFallback)setUploadFolder(null)
      if(workflowRef.current?.id!==owner.workflowId)throw new Error('原画布已切换，编辑结果已保存到素材库，未添加到画布')
      const source=docRef.current.nodes.find(item=>item.id===owner.nodeId)||node
      addAssetNodes([asset],null,{x:source.x+nodeGeometry(source).width+60,y:source.y})
      await save();setAssetRefresh(value=>value+1)
      notify?.(`${owner.description.split('：')[0]}结果已另存为新素材“${asset.name||'图片'}”，原生成结果不变`,'success')
    }catch(failure){throw new Error(messageOf(failure))}finally{ioRef.current--;setIoCount(ioRef.current)}
  }
  function editNodeImage(id){if(ioRef.current)return;const owner=assetOwner(id,'编辑图片'),node=docRef.current.nodes.find(n=>n.id===id);if(!node?.asset?.url)return;setImageEditing({owner,asset:node.asset});ioRef.current++;setIoCount(ioRef.current)}
  function openNodeInLayerStudio(node){setNodeMenu(null);const payload=buildLayerSourceRequest(node?.asset,node?.title,{projectId:workflowRef.current?.project_id??projectIdRef.current??null,workflowId:workflowRef.current?.id||null,nodeId:node?.id||null});if(!payload){showError('该节点没有可用的图片素材');return}requestLayerSource(payload)}
  function closeImageEditor(){setImageEditing(current=>{if(current){ioRef.current--;setIoCount(ioRef.current)}return null})}
  function openVideoSplit(nodeId){
    if(ioRef.current)return
    const node=docRef.current.nodes.find(item=>item.id===nodeId)
    if(!node||node.type!=='asset'||node.asset?.kind!=='video'||!node.asset?.url)return
    if(isMediaAsset(node.asset)&&isDeletedMedia(node.asset.id)){showError('该视频素材已在素材库中删除，无法分割');return}
    if(!node.asset.id){showError('该视频素材缺少素材库标识，无法分割');return}
    setNodeMenu(null)
    setVideoSplitting({nodeId:node.id,workflowId:workflowRef.current?.id||null,asset:node.asset,title:node.title||node.asset.name||'视频素材'})
  }
  function closeVideoSplit(){setVideoSplitting(null);requestAnimationFrame(focusSelection)}
  async function confirmVideoSplit(target,payload){
    if(!target?.asset?.id)throw new Error('该视频素材缺少素材库标识，无法分割')
    if(ioRef.current||navigationRef.current)throw new Error('请等待当前操作完成后再分割')
    ioRef.current++;setIoCount(ioRef.current)
    try{
      const result=await splitCanvasLibraryVideo(target.asset.id,payload)
      const rawItems=Array.isArray(result?.items)?result.items:[]
      const assets=rawItems.map(item=>isMediaId(item?.id)?mediaNodeAsset(item):item).filter(item=>item?.id&&item?.url)
      if(!assets.length)throw new Error('分割完成，但未返回新的视频片段')
      setAssetRefresh(value=>value+1);setMediaRefresh(value=>value+1);notifyLibraryChanged({source:'video_split'})
      const totalSegments=Array.isArray(result?.segments)&&result.segments.length?result.segments.length:assets.length
      const dedupedCount=Math.max(0,totalSegments-assets.length)
      const splitSummary=dedupedCount>0?`已分割为 ${totalSegments} 段（其中 ${dedupedCount} 段内容相同已去重，新增 ${assets.length} 个视频素材）`:`已分割为 ${assets.length} 个视频片段`
      if(target.workflowId&&workflowRef.current?.id!==target.workflowId){
        setVideoSplitting(null)
        notify?.(`${splitSummary}并存入素材库（原画布已切换，未添加到当前画布）`,'info')
        return
      }
      const source=docRef.current.nodes.find(item=>item.id===target.nodeId)
      const origin=source?{x:source.x+nodeGeometry(source).width+88,y:source.y}:null
      addAssetNodes(assets,null,origin)
      await save()
      setVideoSplitting(null)
      notify?.(`${splitSummary}并添加到画布`,'success')
    }catch(failure){
      throw new Error(messageOf(failure))
    }finally{
      ioRef.current--;if(mounted.current)setIoCount(ioRef.current)
    }
  }
  // NODE-TOOLBAR-VERSIONS-20261118 root cause of "历史版本 does nothing": for generation nodes this used to only move
  // focus to the panel's 版本 section (programmatic focus shows no ring, the section was usually below the fold), so
  // nothing visible happened. Every node kind now opens the same version popover; focus returns to the opener.
  function openNodeHistory(id,returnTo='toolbar'){
    const node=docRef.current.nodes.find(item=>item.id===id)
    if(!node||(node.candidates?.length||0)<2)return
    historyReturn.current=returnTo;setNodeMenu(null);setSelected(id);setHistoryNode(id)
  }
  function closeHistory(){
    setHistoryNode(null)
    const target=historyReturn.current;historyReturn.current=null
    requestAnimationFrame(()=>{if(target==='toolbar'&&toolbarRef.current){toolbarRef.current.focusAction('history');return}focusSelection()})
  }
  function closeAnnotation(){if(annotationOwner.current){annotationOwner.current=null;ioRef.current--;setIoCount(ioRef.current)}setAnnotation(null)}
  function replaceNodeAsset(id){replacementOwner.current=assetOwner(id);replacementInput.current.accept=`${replacementOwner.current.kind}/*`;replacementInput.current.click();setNodeMenu(null)}
  // LIBRARY-OPS-FIX-20261117 E7: replace a node's media (e.g. an "已删除" placeholder) with one picked from the
  // library; the picked media is referenced as is (no copy, no upload). Local upload stays available.
  function replaceNodeFromLibrary(id){setNodeMenu(null);if(ioRef.current)return;const owner=assetOwner(id,'从素材库替换素材');if(owner.kind)setReplaceOwner({...owner,projectId:projectIdRef.current})}
  async function applyLibraryReplacement(owner,items){
    if(!owner.workflowId||workflowRef.current?.id!==owner.workflowId)throw new Error('原画布已切换，未替换当前素材')
    const node=docRef.current.nodes.find(item=>item.id===owner.nodeId)
    if(!node||node.asset?.id!==owner.assetId)throw new Error('原素材节点已改变，请重新操作')
    if(owner.kind==='image'&&node.candidates?.length>=100)throw new Error('图片历史版本已达100个，请创建新素材节点')
    if(ioRef.current||navigationRef.current)throw new Error('请等待当前操作完成')
    ioRef.current++;setIoCount(ioRef.current)
    try{
      const asset=(await libraryReferences(owner.workflowId,items)).assets?.[0]
      if(!asset)throw new Error('未能读取所选素材')
      if(asset.kind!==owner.kind)throw new Error('替换素材必须保持原媒体类型')
      if(workflowRef.current?.id!==owner.workflowId||docRef.current.nodes.find(item=>item.id===owner.nodeId)?.asset?.id!==owner.assetId)throw new Error('原素材节点已改变，未替换当前素材')
      const result=switchAssetVersion(docRef.current,owner.nodeId,asset,true);edit(()=>result.document,{description:owner.description});await save();setReplaceOwner(null);if(result.warnings.length)showError(result.warnings.join('；'))
    }finally{ioRef.current--;setIoCount(ioRef.current)}
  }
  const ensureVersionSnapshots = useCallback(async (workflowId, mediaIds) => {
    if (!workflowId || !Array.isArray(mediaIds) || !mediaIds.length) return fetchedSnapshotsRef.current
    const toFetch = [], pending = []
    for (const id of mediaIds) {
      if (Object.hasOwn(fetchedSnapshotsRef.current, id)) continue
      const inflight = snapshotInflightRef.current.get(id)
      if (inflight) { pending.push(inflight); continue }
      toFetch.push(id)
    }
    if (toFetch.length) {
      const promise = fetchVersionSnapshots(workflowId, toFetch)
        .then(found => {
          if (!mounted.current || workflowRef.current?.id !== workflowId) return {}
          const next = { ...fetchedSnapshotsRef.current }
          for (const id of toFetch) {
            const snap = found?.[id]
            next[id] = snap && typeof snap === 'object' && !Array.isArray(snap) ? snap : null
          }
          fetchedSnapshotsRef.current = next
          setFetchedVersionSnapshots(next)
          return found || {}
        })
        .catch(() => ({}))
        .finally(() => {
          for (const id of toFetch) {
            if (snapshotInflightRef.current.get(id) === promise) snapshotInflightRef.current.delete(id)
          }
        })
      for (const id of toFetch) snapshotInflightRef.current.set(id, promise)
      pending.push(promise)
    }
    if (pending.length) await Promise.all(pending)
    return fetchedSnapshotsRef.current
  }, [])
  // Asset nodes keep switchAssetVersion (title follows the file, downstream bindings); generation nodes switch
  // asset + selectedCandidateId AND restore the version's prompt + generation params + providerSelection in ONE
  // undoable step (VERSION-SNAPSHOT-20261123). Both save right away.
  async function chooseVersion(id,asset){
    if(ioRef.current||conflictRef.current)return
    try{
      const ownerWorkflowId=workflowRef.current?.id
      const initialNode=docRef.current.nodes.find(item=>item.id===id)
      if(!initialNode)throw new Error('节点不存在')
      if(initialNode.type==='asset'){
        const result=switchAssetVersion(docRef.current,id,asset)
        edit(()=>result.document)
        if(result.warnings.length)showError(result.warnings.join('；'))
        closeHistory();save().catch(showError)
        return
      }
      if(!initialNode.candidates?.some(item=>item.id===asset.id))throw new Error('历史版本不存在')
      if(initialNode.asset?.id===asset.id){closeHistory();return}
      let snapshot=initialNode.versionSnapshots?.[asset.id]||fetchedSnapshotsRef.current[asset.id]||null
      if(!snapshot&&!Object.hasOwn(fetchedSnapshotsRef.current,asset.id)&&ownerWorkflowId&&/^[0-9a-f]{32}$/.test(asset.id)){
        await ensureVersionSnapshots(ownerWorkflowId,[asset.id])
        if(!mounted.current||workflowRef.current?.id!==ownerWorkflowId)return
        snapshot=fetchedSnapshotsRef.current[asset.id]||null
      }
      const node=docRef.current.nodes.find(item=>item.id===id)
      if(!node||!node.candidates?.some(item=>item.id===asset.id))return
      const effectiveSnapshot=node.versionSnapshots?.[asset.id]||snapshot
      const idx=(node.candidates||[]).findIndex(item=>item.id===asset.id)
      const versionLabel=idx>=0?`版本 ${idx+1}`:(asset.name||'所选版本')
      const applied=applyVersionSnapshot(node,asset,effectiveSnapshot,{capabilities})
      const syncSuffix=applied.restoredAny?'（已同步提示词与参数）':''
      edit(current=>({...current,nodes:current.nodes.map(item=>item.id===id?applied.node:item)}),{description:`切换到节点“${node.title}”的${versionLabel}${syncSuffix}`})
      closeHistory();save().catch(showError)
      if(applied.restoredAny){
        const detail=applied.restoredPrompt&&applied.restoredParams?'提示词与生成参数':applied.restoredPrompt?'提示词':applied.restoredParams?'生成参数':'生成接口'
        notify?.(`已切换到${versionLabel}，已同步${detail}（${canvasModifier()}+Z 可撤销）`,'success')
      }
    }catch(e){showError(e)}
  }
  // V24-W2-COMPARE-FINAL-20261121: finalized toggle (undoable) and side-by-side compare modal adoption.
  function toggleNodeFinalized(id,nextValue){
    if(ioRef.current||conflictRef.current)return
    const node=docRef.current.nodes.find(item=>item.id===id)
    if(!node)return
    const target=typeof nextValue==='boolean'?nextValue:node.finalized!==true
    if((node.finalized===true)===target)return
    edit(current=>({...current,nodes:current.nodes.map(item=>{
      if(item.id!==id)return item
      if(target)return {...item,finalized:true}
      const {finalized:_removed,...rest}=item
      return rest
    })}),{description:target?`将节点“${node.title}”标为定稿`:`取消节点“${node.title}”定稿`})
    save().catch(showError)
  }
  function openCompareModal(id){
    const node=docRef.current.nodes.find(item=>item.id===id)
    if(!node)return
    const live=(node.candidates||[]).filter(asset=>asset?.id&&!(isMediaAsset(asset)&&isDeletedMedia(asset.id)))
    if(live.length<2){showError('至少需要 2 个可用版本才能并排对比');return}
    compareReturn.current=historyReturn.current||'node'
    historyReturn.current=null
    setHistoryNode(null)
    setCompareNodeId(id)
  }
  function closeCompareModal(){
    const target=compareReturn.current
    compareReturn.current=null
    setCompareNodeId(null)
    requestAnimationFrame(()=>{if(target==='toolbar'&&toolbarRef.current){toolbarRef.current.focusAction('history');return}focusSelection()})
  }
  async function adoptComparedVersion(id,asset,{finalize=false}={}){
    if(ioRef.current||conflictRef.current)return
    try{
      const ownerWorkflowId=workflowRef.current?.id
      const initialNode=docRef.current.nodes.find(item=>item.id===id)
      if(!initialNode)throw new Error('节点不存在')
      const switching=initialNode.asset?.id!==asset.id
      const markingFinal=finalize&&initialNode.finalized!==true
      if(!switching&&!markingFinal)return
      const idx=(initialNode.candidates||[]).findIndex(item=>item.id===asset.id)
      const versionLabel=idx>=0?`版本 ${idx+1}`:(asset.name||'所选版本')
      if(initialNode.type==='asset'){
        const base=switching?switchAssetVersion(docRef.current,id,asset):{document:docRef.current,warnings:[]}
        const nextDoc=markingFinal?{...base.document,nodes:base.document.nodes.map(item=>item.id===id?{...item,finalized:true}:item)}:base.document
        edit(()=>nextDoc,{description:finalize?`采用节点“${initialNode.title}”的${versionLabel}并标为定稿`:`将节点“${initialNode.title}”设为${versionLabel}`})
        if(base.warnings.length)showError(base.warnings.join('；'))
        save().catch(showError)
        notify?.(finalize?`已采用${versionLabel}并标为定稿`:`已将${versionLabel}设为当前采用版`,'success')
        return
      }
      if(!initialNode.candidates?.some(item=>item.id===asset.id))throw new Error('历史版本不存在')
      let snapshot=switching?(initialNode.versionSnapshots?.[asset.id]||fetchedSnapshotsRef.current[asset.id]||null):null
      if(switching&&!snapshot&&!Object.hasOwn(fetchedSnapshotsRef.current,asset.id)&&ownerWorkflowId&&/^[0-9a-f]{32}$/.test(asset.id)){
        await ensureVersionSnapshots(ownerWorkflowId,[asset.id])
        if(!mounted.current||workflowRef.current?.id!==ownerWorkflowId)return
        snapshot=fetchedSnapshotsRef.current[asset.id]||null
      }
      const node=docRef.current.nodes.find(item=>item.id===id)
      if(!node||!node.candidates?.some(item=>item.id===asset.id))return
      const nowSwitching=node.asset?.id!==asset.id
      const nowFinalizing=finalize&&node.finalized!==true
      if(!nowSwitching&&!nowFinalizing)return
      let nextNode=node,restoredAny=false
      if(nowSwitching){
        const effectiveSnapshot=node.versionSnapshots?.[asset.id]||snapshot
        const applied=applyVersionSnapshot(node,asset,effectiveSnapshot,{capabilities})
        nextNode=applied.node;restoredAny=applied.restoredAny
      }
      if(nowFinalizing)nextNode={...nextNode,finalized:true}
      const syncSuffix=restoredAny?'（已同步提示词与参数）':''
      edit(current=>({...current,nodes:current.nodes.map(item=>item.id===id?nextNode:item)}),{description:finalize?`采用节点“${node.title}”的${versionLabel}并标为定稿${syncSuffix}`:`将节点“${node.title}”设为${versionLabel}${syncSuffix}`})
      save().catch(showError)
      if(restoredAny){
        notify?.(finalize?`已采用${versionLabel}并标为定稿（已同步提示词与生成参数，${canvasModifier()}+Z 可撤销）`:`已采用${versionLabel}（已同步提示词与生成参数，${canvasModifier()}+Z 可撤销）`,'success')
      }else{
        notify?.(finalize?`已采用${versionLabel}并标为定稿`:`已将${versionLabel}设为当前采用版`,'success')
      }
    }catch(e){showError(e)}
  }
  // Local material deletion rewrites affected canvases on the server (revision+1).
  // Flush pending edits first; afterwards reload a clean canvas, or enter the
  // existing conflict flow if newer local edits could not be saved.
  async function flushBeforeLibraryDelete(){if(workflowRef.current&&!conflictRef.current)await save()}
  async function afterLibraryDelete(result){
    setAssetRefresh(value=>value+1)
    // LIBRARY-GLOBAL S5: deleted media become "已删除" placeholders here at once (the server rewrote affected canvases).
    if(Array.isArray(result?.deleted_ids))markDeletedMedia(result.deleted_ids)
    mediaStatus.recheck()
    const current=workflowRef.current
    if(!current||!(result.workflow_ids||[]).includes(current.id))return
    if(version.current!==savedVersion.current||conflictRef.current){enterConflict();return}
    try{const fresh=await getCanvasWorkflow(current.id);if(workflowRef.current?.id===current.id&&version.current===savedVersion.current)installWorkflow(fresh);else enterConflict()}catch(failure){showError(failure)}
  }
  // Library dialog selection → direct references. Old catalog items the library does not know yet
  // (before migration) keep the previous import route; deleted media are refused.
  async function libraryReferences(workflowId,items){
    const found=await resolveLibraryMedia(items)
    if(found.deleted.length)throw new Error(`素材“${found.deleted[0]}”已在素材库中删除，未添加`)
    const legacy=found.legacy.length?(await resolveLibraryItems(workflowId,found.legacy.map(entry=>entry.item.selection))).assets||[]:[]
    const ordered=[...found.assets,...found.legacy.map((entry,index)=>({index:entry.index,asset:legacy[index]}))].filter(entry=>entry.asset).sort((a,b)=>a.index-b.index).map(entry=>entry.asset)
    return {assets:ordered}
  }
  // "已删除" placeholder actions: an asset node can be replaced or removed; a generation node drops
  // the deleted result (and its kept version), keeping any other version.
  function removeDeletedResult(id){
    const node=docRef.current.nodes.find(item=>item.id===id)
    if(!node)return
    if(node.type==='asset'){deleteNode(id);return}
    const candidates=(node.candidates||[]).filter(candidate=>!(isMediaAsset(candidate)&&isDeletedMedia(candidate.id)&&!isTrashedMedia(candidate.id))),asset=candidates.at(-1)||null
    const keepIds=new Set(candidates.map(candidate=>candidate.id))
    const filteredSnapshots=node.versionSnapshots&&typeof node.versionSnapshots==='object'&&!Array.isArray(node.versionSnapshots)?Object.fromEntries(Object.entries(node.versionSnapshots).filter(([key])=>keepIds.has(key))):null
    edit(current=>({...current,nodes:current.nodes.map(item=>{
      if(item.id!==id)return item
      const next={...item,candidates,asset,selectedCandidateId:asset?.id||null}
      if(filteredSnapshots){
        if(Object.keys(filteredSnapshots).length)next.versionSnapshots=filteredSnapshots
        else delete next.versionSnapshots
      }
      return next
    })}),{description:`移除已删除的结果：节点“${node.title}”`})
  }
  async function revealInLibrary(asset){
    setNodeMenu(null)
    try{const media=isMediaAsset(asset)?{id:asset.id}:await resolveAssetMediaId(asset);if(!media)throw new Error('该结果尚未进入素材库（等待迁移）');railRef.current?.open('assets',{focus:false});setRevealMedia({id:media.id,nonce:Date.now()})}catch(e){showError(e)}
  }
  async function resolveAssetMediaId(asset){const item=(await lookupMedia([asset.url])).get(asset.url);return item?.status==='ok'?{id:item.media_id}:null}
  function clearWorkflow(){editHistory.current.clear();pasteCount.current=0;refreshHistory();workflowRef.current=null;docRef.current=fresh();version.current=0;savedVersion.current=0;contentVersion.current=0;savedContentVersion.current=0;setWorkflow(null);setDoc(docRef.current);setSelected(null);setHistoryNode(null);setCompareNodeId(null);setMobileSheetOpen(false);setMobileAddOpen(false);setMobileMoreOpen(false);setMobileTasksOpen(false);setMobileTitleOpen(false);setMobileRefTarget(null);fetchedSnapshotsRef.current={};snapshotInflightRef.current.clear();setFetchedVersionSnapshots({});setSequencePreviewOpen(false);setSaveTemplateState(null);setApplyTemplateAnchor(undefined);setTemplateWarning(null);setTitle('');titleRef.current='';setSaveState('尚未创建');setConflict(false);conflictRef.current=false}
  async function refreshNavigation() {
    const remaining=await listCanvasProjects();setProjects(remaining)
    const next=remaining.find(item=>item.id===projectIdRef.current) || remaining[0]
    projectIdRef.current=next?.id || null;setProjectId(next?.id || null)
    const items=next?await listCanvasWorkflows(next.id):[];setWorkflows(items)
    const current=items.find(item=>item.id===workflowRef.current?.id) || items[0]
    if(current)installWorkflow(await getCanvasWorkflow(current.id));else{clearWorkflow();syncCanvasUrlRoute({projectId:next?.id||null,workflowId:null})}
    setAssetRefresh(value=>value+1)
  }
  async function confirmDeletion(cleanup) {
    const target=deletion;if(!target)return
    ioRef.current++;setIoCount(ioRef.current)
    try {
      if(!target.pending)await save()
      const result=await deleteCanvasObject(target.kind,target.id,target.pending?target.cleanup:cleanup)
      const deletingOtherWorkflow=target.kind==='workflow'&&String(target.id)!==String(workflowRef.current?.id)
      if(!deletingOtherWorkflow)clearWorkflow()
      await refreshNavigation();setDeletion(null)
      notify?.(cleanup?`已删除，清理 ${result.removed_files ?? 0} 个文件，共享引用已保留`:'已删除，素材和生成文件保持保留','success')
    } catch(failure) {
      if(failure?.response?.data?.cleanup_pending){
        // A pending scope is already hidden and read-only. Retain its immutable
        // retry target while preventing autosave from writing the archived graph.
        setDeletion({...target,pending:true,cleanup});clearWorkflow()
        try{await refreshNavigation()}catch(refreshFailure){showError(refreshFailure)}
      }
      throw failure
    } finally {ioRef.current--;setIoCount(ioRef.current)}
  }
  async function handleBulkDeleteProjects(ids, cleanupAssets = false) {
    if (ioRef.current || navigationRef.current || generationLocks.current.size) {
      throw new Error('请等待当前画布操作完成后再删除项目')
    }
    ioRef.current += 1; setIoCount(ioRef.current)
    try {
      const currentId = projectIdRef.current
      if (currentId && ids.includes(currentId) && workflowRef.current && !conflictRef.current) {
        await save().catch(() => {})
      }
      const result = await bulkDeleteProjects(ids, cleanupAssets)
      const removedIds = new Set([
        ...(result.deleted || []).map(item => item.id),
        ...(result.skipped || []).filter(item => item.cleanup_pending).map(item => item.id),
      ])
      if (currentId && removedIds.has(currentId)) {
        clearWorkflow()
        await refreshNavigation()
        setError('')
      } else {
        const remaining = await listCanvasProjects()
        setProjects(remaining)
        if (currentId && !remaining.some(item => item.id === currentId)) {
          clearWorkflow()
          await refreshNavigation()
          setError('')
        } else {
          setAssetRefresh(value => value + 1)
        }
      }
      return result
    } finally {
      ioRef.current -= 1
      if (mounted.current) setIoCount(ioRef.current)
    }
  }
  function downloadLocal() {
    const blob = new Blob([JSON.stringify({ title: titleRef.current, document: docRef.current }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = 'canvas-local-recovery.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const view = doc.viewport
  // UI-MOTION-20261223: what is added to an open canvas pops in; opening a canvas fades it in as a whole.
  const motionScope = loading ? null : workflow?.id ?? null
  const nodeIds = useMemo(() => doc.nodes.map(node => node.id), [doc.nodes])
  const nodeElement = id => rootRef.current?.querySelector(`.cv-world > [data-node-id="${CSS.escape(id)}"]`)
  useArrivals(motionScope, nodeIds, (id, index) => play(nodeElement(id), arrival('out'),
    { duration: 360, delay: Math.min(index, 8) * 30 }))
  useLayoutEffect(() => { if (motionScope) play(rootRef.current?.querySelector('.cv-world'), [{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: 'ease-out' }) }, [motionScope])
  const isOverview = isDesktop && view.zoom < OVERVIEW_ZOOM
  const selectedNode = doc.nodes.find(node => node.id === selected)
  // FIX-B2-20261114 #3: when the selected node grows (the status footer appears once a task exists), re-reveal
  // it so the editor panel below never covers the node or its status line. Only on growth, never on pan.
  // CARD-PROMPT-RESIZE-20261118: a manual resize is not "growth" (the view never pans/zooms under the resize grip).
  const selectedHeight = selectedNode ? nodeGeometry(selectedNode).height : 0, selectedScale = selectedNode?.size?.scale ?? 1, grownRef = useRef(null)
  useEffect(() => {
    const previous = grownRef.current; grownRef.current = { id: selected, height: selectedHeight, scale: selectedScale }
    if (!selected || previous?.id !== selected || previous.height >= selectedHeight || previous.scale !== selectedScale || resizeRef.current || viewAnimation.current || drag.current) return
    interaction.reveal(selected)
  }, [selected, selectedHeight, selectedScale])
  // Position-only gestures do not change reference inputs. Keep their derivation stable while
  // preserving every other node field (including future fields) as an invalidation dependency.
  const inputNodesRef = useRef(doc.nodes)
  const previousInputNodes = inputNodesRef.current
  if (previousInputNodes.length !== doc.nodes.length || doc.nodes.some((node,index) => {
    const previous = previousInputNodes[index]
    const keys = new Set([...Object.keys(node), ...Object.keys(previous || {})])
    return [...keys].some(key => key !== 'x' && key !== 'y' && node[key] !== previous?.[key])
  })) inputNodesRef.current = doc.nodes
  const inputNodes = inputNodesRef.current
  // Deletion status lives outside the document; delayed lookup results must invalidate inputs too.
  const numberByNode = useMemo(() => shotNumbers(doc.shots), [doc.shots])
  const inputMap = useMemo(() => new Map(inputNodes.map(node => [node.id, resolveNodeInputs(node,inputNodes,doc.edges)])), [inputNodes, doc.edges, mediaStatus.deletedKey])
  // CANVAS-PORTS-UI-20261118: dynamic reference ports, derived only from resolveNodeInputs (never written back).
  const dragSourceId = portDrag?.source || connection, dragSource = dragSourceId && doc.nodes.find(node => node.id === dragSourceId)
  const dragKind = dragSource ? mediaKind(dragSource) : null
  const portGap = isTablet ? tabletPortGap(view.zoom) : undefined
  const portMap = useMemo(() => new Map(inputNodes.filter(node => ['image','video','audio'].includes(node.type)).map(node => {
    const derived = deriveNodePorts(node,doc.nodes,doc.edges,{provider:nodeProvider(capabilities,node),inputs:inputMap.get(node.id)})
    const other = !!dragSource && dragSource.id !== node.id, reason = other ? connectionRefusal(dragSource.id,node.id,doc) : null
    const candidate = other && !reason && PORT_KINDS.includes(dragKind)
    const expanded = interaction.selectedIds.includes(node.id) || portHover === node.id || portDrag?.target === node.id || candidate
    return [node.id, {derived, layout: portLayout(derived,nodeGeometry(node),{expanded,gap:portGap}), warnings: overLimitMessages(derived), block: overLimitBlock(derived), dragReason: other ? reason || null : null, dragKind: other && PORT_KINDS.includes(dragKind) ? dragKind : null}]
  })), [inputNodes, doc.edges, inputMap, capabilities, mediaSizeRevision, dragSource, dragKind, interaction.selectedIds, portHover, portDrag?.target, portGap])
  const portBlock = node => portMap.get(node?.id)?.block || ''
  const dropAnnouncement = portDrag?.target ? (portMap.get(portDrag.target)?.dragReason || portDropAnnouncement(portMap.get(portDrag.target)?.derived, dragKind)) : ''
  const contextNode=doc.nodes.find(node=>node.id===nodeMenu?.id),contextDeleted=isMediaAsset(contextNode?.asset)&&isDeletedMedia(contextNode.asset.id),contextLiveVersions=(contextNode?.candidates||[]).filter(asset=>asset?.id&&!(isMediaAsset(asset)&&isDeletedMedia(asset.id)))
  const historyNodeData=historyNode?doc.nodes.find(node=>node.id===historyNode)||null:null
  const compareNodeData=compareNodeId?doc.nodes.find(node=>node.id===compareNodeId)||null:null
  const snapshotTargetNode=historyNodeData||compareNodeData
  const snapshotMissingKey=useMemo(()=>{
    if(!snapshotTargetNode)return ''
    return missingSnapshotIds(snapshotTargetNode).filter(id=>!Object.hasOwn(fetchedVersionSnapshots,id)).join(',')
  },[snapshotTargetNode,fetchedVersionSnapshots])
  useEffect(()=>{
    const wfId=workflow?.id
    if(!wfId||!snapshotMissingKey)return
    ensureVersionSnapshots(wfId,snapshotMissingKey.split(','))
  },[workflow?.id,snapshotMissingKey,ensureVersionSnapshots])
  const mergedNodeSnapshots=useCallback(node=>{
    if(!node||!GENERATION_TYPES.has(node.type))return {}
    const merged={}
    for(const candidate of node.candidates||[]){
      const id=candidate?.id
      if(!id)continue
      const fetched=fetchedVersionSnapshots[id]
      if(fetched&&typeof fetched==='object')merged[id]=fetched
    }
    if(node.versionSnapshots&&typeof node.versionSnapshots==='object'&&!Array.isArray(node.versionSnapshots)){
      for(const [id,snap] of Object.entries(node.versionSnapshots)){
        if(snap&&typeof snap==='object')merged[id]=snap
      }
    }
    return merged
  },[fetchedVersionSnapshots])
  // Phones show the numbers but do not edit shots (light editing only), so the menu entries are desktop / tablet.
  function shotMenuActions(){
    if(isMobile||!nodeMenu)return {}
    const ids=(interaction.selectedIds.includes(nodeMenu.id)?interaction.selectedIds:[nodeMenu.id]).filter(id=>canJoinShot(doc.nodes.find(node=>node.id===id)))
    if(!ids.length)return {}
    const run=fn=>()=>{setNodeMenu(null);fn(ids)},own=ids.map(id=>shotOfNode(doc,id)),numbered=own.some(Boolean)
    const sameShot=numbered&&own.every(shot=>shot===own[0])
    return {shotNodeCount:ids.length,
      // Already exactly one shot: making it again would only move it to the end.
      ...(sameShot&&own[0].nodeIds.length===ids.length?{}:{onCreateShot:run(makeShot)}),
      ...(doc.shots?.some(shot=>!sameShot||shot!==own[0])?{onMoveToShot:run(setShotPick)}:{}),
      ...(numbered?{onLeaveShot:run(leaveShot)}:{})}
  }
  // Right-clicking inside a multi-selection deletes the whole selection, like Delete does; busy nodes stay and are reported.
  const contextDeleteIds=nodeMenu&&interaction.selectedIds.length>1&&interaction.selectedIds.includes(nodeMenu.id)?interaction.selectedIds:nodeMenu?[nodeMenu.id]:[]
  const contextDeleteBlocked=contextDeleteIds.length>0&&contextDeleteIds.every(id=>generationLocks.current.has(id)||isBusyTaskStatus(doc.nodes.find(node=>node.id===id)?.task?.status))
  const undoDescription=editHistory.current.past.at(-1)?.description,redoDescription=editHistory.current.future.at(-1)?.description
  // CANVAS-LAYOUT-1-20261117: editing state of the single selected node, shared by its card prompt and the panel.
  const selectedInputs=selectedNode?inputMap.get(selectedNode.id):null,selectedAssets=selectedInputs?.assets||[]
  const selectedNodeProvider=selectedNode?nodeProvider(capabilities,selectedNode):null
  const nodePatch=(id,patch)=>{patchNode(id,patch);if(patch.providerSelection){const node=docRef.current.nodes.find(n=>n.id===id);if(node)rememberProvider(node.type,patch.providerSelection)}}
  const promptEditor=useNodeCharacters({node:selectedNode,inputAssets:selectedAssets,inputIssues:selectedInputs?.issues||[],provider:selectedNodeProvider,workflowId:workflow?.id,onPatch:nodePatch})
  const selectedGen=useNodeGeneration({node:selectedNode,provider:selectedNodeProvider,inputAssets:selectedAssets,workflowId:workflow?.id,blockedReason:selectedNode&&groupRun.owningRun(selectedNode.id)?groupRunBlock:portBlock(selectedNode),resultUnknown:selectedNode?isUnknownResult(selectedNode):false,mentionIssues:promptEditor.mentionIssues,onPatch:nodePatch})
  const selectedEstimate=useCanvasEstimate({node:selectedNode,provider:selectedNodeProvider,references:selectedGen.estimateReferences,imageIssue:selectedGen.imageIssue})
  panelToggle.current=()=>{if(isMobile){if(selectedNode||selectionNodes.length||panelGroup)setMobileSheetOpen(open=>!open);return}if(isTablet){setTabletPropsOpen(open=>!open);return}panelPrefs.setCollapsed(!panelPrefs.collapsed)}
  const dialogNode=doc.nodes.find(node=>node.id===promptDialog)
  // Selected card prompt: Enter edits it, Shift+Enter jumps to the panel. CARD-PROMPT-READABLE-20261118 (user 11-18):
  // a click / Enter edits in the card at every zoom; only the 展开编辑 button (or the panel button) opens the dialog.
  function activatePrompt(id){
    if(ioRef.current)return
    setFocusedGroup(null);setSelectedEdge(null);if(!(interaction.selectedIds.length===1&&interaction.selectedIds[0]===id))interaction.selectSingle(id)
    if(isMobile){setMobileSheetOpen(true);return}
    setPromptFocus(current=>({id,n:current.n+1}))
  }
  function focusPanel(){if(isMobile){setMobileSheetOpen(true);return}if(isTablet){setTabletPropsOpen(true);requestAnimationFrame(()=>document.querySelector('.cv-tablet-props-drawer .cv-properties-body :is(input,select,textarea,button):not(:disabled), .cv-tablet-props-drawer .cv-properties-head input')?.focus());return}if(panelPrefs.collapsed)panelPrefs.setCollapsed(false);requestAnimationFrame(()=>document.querySelector('.cv-properties .cv-properties-body :is(input,select,textarea,button):not(:disabled), .cv-properties .cv-properties-head input')?.focus())}
  function focusSelection(){const id=interaction.selectedIds[0];const element=id&&rootRef.current?.querySelector(`.cv-node[data-node-id="${CSS.escape(id)}"]`);(element||rootRef.current)?.focus({preventScroll:true})}
  function openMovingAssets(assets,origin){movingOpener.current=origin||null;setMovingAssets(assets)}
  function closeMovingAssets(){const origin=movingOpener.current;movingOpener.current=null;setMovingAssets(null);requestAnimationFrame(()=>{if(origin?.element?.isConnected&&!origin.element.disabled){origin.element.focus({preventScroll:true});return}const nodeEl=origin?.nodeId&&rootRef.current?.querySelector(`.cv-node[data-node-id="${CSS.escape(origin.nodeId)}"]`);(nodeEl||rootRef.current)?.focus({preventScroll:true})})}
  const cardPrompt=node=>{
    if(!['image','video','audio','text'].includes(node.type))return null
    const single=selected===node.id&&interaction.selectedIds.length===1,editable=single&&!ioCount
    // CANVAS-LAYOUT-1-20261117 (user 11-17, as ImagineArt): every generation card has the small 生成 button. On an
    // unselected card (or within a multi-selection) the click selects that node only, then runs the same flow as the
    // panel button once its checks are ready (same disabled reasons, result-unknown confirmation, estimate).
    const label={image:'图片',video:'视频',audio:'音频'}[node.type],nodeBlock=node.type==='text'?'':quickGenerationBlock(node,nodeProvider(capabilities,node),groupRun.owningRun(node.id)?groupRunBlock:portBlock(node))
    const generate=node.type==='text'?null:single?{nodeId:node.id,label,disabledReason:selectedGen.disabledReason,estimate:selectedEstimate,onGenerate:()=>requestGenerate(node.id)}:{nodeId:node.id,label,disabledReason:nodeBlock,provider:nodeProvider(capabilities,node),references:inputMap.get(node.id)?.assets||[],onGenerate:()=>{if(ioRef.current)return;setFocusedGroup(null);setSelectedEdge(null);interaction.selectSingle(node.id);setCardGenerate(node.id)}}
    return <CanvasNodePrompt node={node} previewOnly={isMobile && node.type!=='text'} editable={editable} inputAssets={single?selectedAssets:(inputMap.get(node.id)?.assets||[])} editor={single?promptEditor:null} onText={text=>patchNode(node.id,{text})} onActivate={()=>activatePrompt(node.id)} onExpand={node.type==='text'?undefined:()=>{if(ioRef.current)return;setFocusedGroup(null);setSelectedEdge(null);if(!single)interaction.selectSingle(node.id);setPromptDialog(node.id)}} focusRequest={promptFocus.id===node.id?promptFocus.n:0} generate={generate}/>
  }
  // Card 生成 on a node that was not the single selection: decide once that node is selected and its checks are ready.
  useEffect(()=>{
    if(!cardGenerate)return
    if(selected!==cardGenerate){setCardGenerate(null);return}
    if(!selectedGen.ready)return
    setCardGenerate(null)
    if(selectedGen.disabledReason)showError(`无法生成：${selectedGen.disabledReason}`);else requestGenerate(cardGenerate)
  },[cardGenerate,selected,selectedGen.ready,selectedGen.disabledReason])
  const panelGroup=doc.groups?.find(group=>group.id===focusedGroup)
  const selectionNodes=interaction.selectedIds.map(id=>doc.nodes.find(node=>node.id===id)).filter(Boolean)
  const selectedAudioResultId=interaction.selectedIds.length===1&&!panelGroup&&selectedNode?.type==='audio'&&selectedNode.asset?.id&&!(isMediaAsset(selectedNode.asset)&&isDeletedMedia(selectedNode.asset.id))?selectedNode.asset.id:null
  useEffect(()=>{
    const mediaId=selectedAudioResultId
    if(!mediaId)return undefined
    if(Object.hasOwn(audioSubtitleCacheRef.current,mediaId))return undefined
    if(audioSubtitleInflightRef.current.has(mediaId))return undefined
    const promise=getCanvasMediaSubtitleMeta(mediaId)
      .then(meta=>{
        const normalized=meta?.has_subtitle
          ?{has_subtitle:true,subtitle_format:meta.subtitle_format||null,download_url:meta.download_url||`/api/canvas/media/${encodeURIComponent(mediaId)}/subtitle?download=1`}
          :{has_subtitle:false,subtitle_format:null,download_url:null}
        audioSubtitleCacheRef.current={...audioSubtitleCacheRef.current,[mediaId]:normalized}
        if(mounted.current)setAudioSubtitleCache(audioSubtitleCacheRef.current)
      })
      .finally(()=>{
        if(audioSubtitleInflightRef.current.get(mediaId)===promise)audioSubtitleInflightRef.current.delete(mediaId)
      })
    audioSubtitleInflightRef.current.set(mediaId,promise)
    return undefined
  },[selectedAudioResultId])
  const selectedAudioSubtitleMeta=selectedAudioResultId?audioSubtitleCache[selectedAudioResultId]||null:null
  const selectedHasAudioSubtitle=Boolean(selectedAudioSubtitleMeta?.has_subtitle&&selectedAudioSubtitleMeta?.download_url)
  function downloadAudioSubtitle(meta=selectedAudioSubtitleMeta){
    if(!meta?.has_subtitle||!meta?.download_url)return
    const link=document.createElement('a')
    link.href=meta.download_url
    link.download=''
    link.rel='noopener'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }
  function applyBatchParams(change) {
    const ids = interaction.selectedIds
    const targets = ids.map(id => docRef.current.nodes.find(node => node.id === id)).filter(Boolean)
    const kind = homogeneousGenerationType(targets)
    if (!kind) return
    const kindLabel = { image: '画面', video: '视频', audio: '音频' }[kind] || kind
    const fieldLabel = change.providerOption ? '接口' : (BATCH_FIELD_LABELS[change.field] || '参数')
    edit(current => applyBatchParamPatch(current, ids, change, capabilities), { description: `批量修改 ${targets.length} 个${kindLabel}节点的${fieldLabel}` })
    if (change.providerOption) rememberProvider(kind, toSelection(change.providerOption))
  }
  const panelContent=panelGroup?groupContent({group:panelGroup,nodes:doc.nodes,run:groupRun.runFor(panelGroup.id),titleOf:id=>doc.nodes.find(node=>node.id===id)?.title||id,disabled:busy||ioCount>0,onRename:renameGroup,onUngroup:ungroup,onColor:(group,color,label)=>edit(current=>({...current,groups:current.groups.map(item=>item.id===group.id?{...item,color}:item)}),{description:`节点组底色改为${label}`}),onRun:group=>groupRun.start(group),onCancelRun:groupRun.requestCancel,readOnly:isMobile})
    :selectionNodes.length>1?multiContent({nodes:selectionNodes,plan:selectionNodes.some(node=>['image','video','audio'].includes(node.type))?planSelection():null,capabilities,onBatchChange:applyBatchParams,onDelete:()=>deleteNodes(interaction.selectedIds),onLocate:locateNode,onMakeGroup:makeGroup,onRun:()=>setBatchPlan(planSelection()),groupDisabled:busy||ioCount>0,runDisabledReason:busy||ioCount>0?'请等待当前操作完成':conflict?'画布版本冲突，请先处理冲突提示':'',readOnly:isMobile})
    :!selectedNode?canvasContent({nodes:doc.nodes,shotNumbers:numberByNode,workflowId:workflow?.id||null,isUnknownResult,onLocate:locateNode})
    :selectedNode.type==='text'?textContent({node:selectedNode,usedBy:doc.edges.filter(edge=>edge.source===selectedNode.id).length,onChange:patch=>nodePatch(selectedNode.id,patch),onEditPrompt:()=>setPromptDialog(selectedNode.id)})
    :selectedNode.type==='asset'?(()=>{const asset=selectedNode.asset,deleted=isMediaAsset(asset)&&isDeletedMedia(asset?.id),usable=asset?.id&&['image','video','audio'].includes(asset?.kind)&&!deleted;return assetContent({node:selectedNode,dimensions:mediaSize(asset?.id),deleted,onChange:patch=>nodePatch(selectedNode.id,patch),onCopy:()=>copyNode(selectedNode),onRevealInLibrary:usable?()=>revealInLibrary(asset):null,onMoveToFolder:usable?()=>openMovingAssets([asset],{nodeId:selectedNode.id,element:document.activeElement}):null,onAddToCharacter:usable&&asset.kind==='image'&&asset.url&&workflow?.id?()=>setCharacterTarget({workflowId:workflow.id,asset}):null,onReplace:!ioCount?()=>replaceNodeAsset(selectedNode.id):null,onReplaceFromLibrary:!ioCount?()=>replaceNodeFromLibrary(selectedNode.id):null,onRemove:()=>removeDeletedResult(selectedNode.id)})})()
    :generationContent({node:selectedNode,provider:selectedNodeProvider,providerOptions:capabilities[selectedNode.type]||[],gen:selectedGen,editor:promptEditor,estimate:selectedEstimate,inputAssets:selectedAssets,errorMessage:error,resultUnknown:isUnknownResult(selectedNode),mentionNotice:mentionNotice?.nodeId===selectedNode.id&&mentionNotice.key===JSON.stringify(selectedNode.referenceMentions||{})?mentionNotice.text:'',subtitleMeta:selectedHasAudioSubtitle?selectedAudioSubtitleMeta:null,onDownloadSubtitle:selectedHasAudioSubtitle?()=>downloadAudioSubtitle(selectedAudioSubtitleMeta):null,
      onChange:patch=>nodePatch(selectedNode.id,patch),onGenerate:()=>requestGenerate(selectedNode.id),onCancelTask:cancelNodeTask,cancellingTaskIds:cancellingTasks,groupRunActive:Boolean(groupRun.owningRun(selectedNode.id)),onCopy:()=>copyNode(selectedNode),onOrganizeGroup:selectedNode.type==='video'&&selectedNode.params?.video_mode==='keyframe'&&!doc.groups?.some(group=>group.keyframeNodeId===selectedNode.id)?()=>organizeKeyframes(selectedNode.id):null,
      onClearReferences:()=>clearReferences(selectedNode.id),onRemoveReference:asset=>removeReference(selectedNode.id,asset),onPreviewReference:openReferencePreview,portWarnings:portMap.get(selectedNode.id)?.warnings||[],overLimitCount:portMap.get(selectedNode.id)?.derived.overLimitCount||0,onRemoveOverLimit:()=>removeOverLimit(selectedNode.id),onReorderReferences:order=>{try{const before=docRef.current.nodes.find(n=>n.id===selectedNode.id)?.text;edit(current=>reorderNodeReferences(current,selectedNode.id,order),{description:'调整参考素材顺序并同步提及'});if(docRef.current.nodes.find(n=>n.id===selectedNode.id)?.text!==before)notify?.(`已同步更新提示词中的引用（${canvasModifier()}+Z 可撤销）`,'success')}catch(error){showError(error)}},
      onUpload:()=>pickFile(selectedNode.id),onLibrary:()=>openLibrary(selectedNode.id),onLinkTask:taskId=>linkTask(selectedNode.id,taskId),onOpenTask:task=>openTaskCenter(task,selectedNode.type),onDismissStale:()=>edit(current=>clearStale(current,selectedNode.id),{description:'清除“上游已更新”标记'}),onRevealInLibrary:revealInLibrary,onNotice:text=>{notify?.(text,'success');setAssetRefresh(value=>value+1)},onEditPrompt:()=>setPromptDialog(selectedNode.id)})
  // CANVAS-LAYOUT-2-WIRE-20261118: chrome wiring (rail panels, node toolbar, F6 regions, bottom tool position).
  const promptTarget=interaction.selectedIds.length===1&&['image','video','audio'].includes(selectedNode?.type)?selectedNode:null
  applyPngInfoRef.current=async metadata=>{
    if(loading){queueCanvasPngInfo(metadata);return}
    const existing=interaction.selectedIds.length===1&&selectedNode?.type==='image'&&!isBusyTaskStatus(selectedNode.task?.status)&&!generationLocks.current.has(selectedNode.id)?selectedNode:null
    const target=existing||await addNode('image')
    if(!target)return
    const {text,paramsPatch,skipped}=buildCanvasPngInfoPatch(metadata,nodeProvider(capabilities,target))
    const nextParams={...(target.params||{}),...paramsPatch}
    patchNode(target.id,{...(text!=null?{text}:{}),params:nextParams})
    setSelected(target.id);setSelectedEdge(null)
    notify?.(skipped.length?`PNG Info 已载入画布图像节点，已忽略不兼容的${skipped.join('、')}`:'PNG Info 已载入画布图像节点','success')
  }
  locateCanvasTargetRef.current=async target=>{
    if(!target?.workflowId)return
    if(loading){queueCanvasLocateNode(target);return}
    if(navigationRef.current||ioRef.current||generationLocks.current.size){notify?.('请等待当前画布操作完成后再定位节点','info');return}
    const targetWorkflowId=String(target.workflowId)
    if(String(workflowRef.current?.id||'')!==targetWorkflowId){
      navigationRef.current=true;setBusy(true)
      try{
        await save()
        const next=await getCanvasWorkflow(targetWorkflowId)
        const nextProjectId=next.project_id??target.projectId??projectIdRef.current
        if(nextProjectId!=null){
          let nextWorkflows=workflows
          try{nextWorkflows=await listCanvasWorkflows(nextProjectId)}catch{/* keep existing list */}
          projectIdRef.current=nextProjectId;setProjectId(nextProjectId)
          setWorkflows(nextWorkflows.some(item=>String(item.id)===String(next.id))?nextWorkflows:[next,...nextWorkflows])
          if(!projects.some(p=>String(p.id)===String(nextProjectId))){
            try{const freshProjects=await listCanvasProjects();setProjects(freshProjects)}catch{/* optional */}
          }
        }
        installWorkflow(next);setError('')
      }catch(failure){
        const status=failure?.response?.status||failure?.status
        const msg=status===404||status===410?'原画布已删除或不存在，无法定位节点':`无法打开原画布：${messageOf(failure)}`
        notify?.(msg,'warning')
        return
      }finally{setBusy(false);navigationRef.current=false}
    }
    const nodeId=target.nodeId
    const found=nodeId&&docRef.current.nodes.find(node=>node.id===nodeId)
    if(!found){
      notify?.('原节点已从画布中删除，已为您打开所在画布','info')
      return
    }
    setFocusedGroup(null);setSelectedEdge(null)
    if(highlightTimerRef.current)clearTimeout(highlightTimerRef.current)
    setHighlightedNodeId(found.id)
    highlightTimerRef.current=setTimeout(()=>{if(mounted.current)setHighlightedNodeId(null)},2400)
    requestAnimationFrame(()=>{
      if(!mounted.current)return
      interaction.locate(found.id)
    })
  }
  applyLayerReturnRef.current=async payload=>{
    const rawAsset=payload?.asset
    if(!rawAsset||typeof rawAsset!=='object')return
    if(loadingRef.current){pendingLayerReturnRef.current=payload;return}
    if(navigationRef.current||ioRef.current||generationLocks.current.size){notify?.('请等待当前画布操作完成后再接收图层素材','info');return}
    const assetId=rawAsset.id||rawAsset.media_id||null
    const assetUrl=rawAsset.url||(assetId?`/api/canvas/media/${assetId}`:'')
    if(!assetId&&!assetUrl)return
    const asset={...rawAsset,id:assetId||assetUrl,url:assetUrl,kind:rawAsset.kind||'image',mime_type:rawAsset.mime_type||'image/png',name:rawAsset.name||'图层合成图'}
    const targetWorkflowId=payload.workflowId!=null?String(payload.workflowId):''
    if(targetWorkflowId&&String(workflowRef.current?.id||'')!==targetWorkflowId){
      navigationRef.current=true;setBusy(true)
      try{
        await save()
        const next=await getCanvasWorkflow(targetWorkflowId)
        const nextProjectId=next.project_id??payload.projectId??projectIdRef.current
        if(nextProjectId!=null){
          let nextWorkflows=workflows
          try{nextWorkflows=await listCanvasWorkflows(nextProjectId)}catch{/* keep existing list */}
          projectIdRef.current=nextProjectId;setProjectId(nextProjectId)
          setWorkflows(nextWorkflows.some(item=>String(item.id)===String(next.id))?nextWorkflows:[next,...nextWorkflows])
          if(!projects.some(p=>String(p.id)===String(nextProjectId))){
            try{const freshProjects=await listCanvasProjects();setProjects(freshProjects)}catch{/* optional */}
          }
        }
        installWorkflow(next);setError('')
      }catch(failure){
        const status=failure?.response?.status||failure?.status
        notify?.(status===404||status===410?'原画布已删除或不存在，无法回填图层素材':`无法打开原画布：${messageOf(failure)}`,'warning')
        return
      }finally{setBusy(false);navigationRef.current=false}
    }else if(!workflowRef.current&&!await newWorkflow()){
      return
    }
    if(!mounted.current)return
    ioRef.current+=1;setIoCount(ioRef.current)
    try{
      await Promise.race([preloadMediaSizes([asset]),new Promise(resolve=>setTimeout(resolve,1000))])
      if(!mounted.current||(targetWorkflowId&&String(workflowRef.current?.id||'')!==targetWorkflowId))return
      const source=payload.sourceNodeId?docRef.current.nodes.find(item=>item.id===payload.sourceNodeId):null
      const point=source?{x:source.x+nodeGeometry(source).width+88,y:source.y}:null
      const beforeIds=new Set(docRef.current.nodes.map(item=>item.id))
      addAssetNodes([asset],null,point)
      const addedNode=docRef.current.nodes.find(item=>!beforeIds.has(item.id))||docRef.current.nodes.find(item=>item.type==='asset'&&item.asset?.id===asset.id)
      await save();setAssetRefresh(value=>value+1)
      if(addedNode)requestAnimationFrame(()=>{if(mounted.current)interaction.reveal(addedNode.id)})
      notify?.(`已将图层素材“${asset.name}”添加到画布`,'success')
    }catch(failure){showError(failure)}finally{ioRef.current-=1;if(mounted.current)setIoCount(ioRef.current)}
  }
  handlePopStateRouteRef.current=async route=>{
    if(!route||navigationRef.current||ioRef.current||generationLocks.current.size)return
    const sameProject=!route.projectId||String(projectIdRef.current||'')===String(route.projectId)
    const sameWorkflow=!route.workflowId||String(workflowRef.current?.id||'')===String(route.workflowId)
    if(sameProject&&sameWorkflow)return
    navigationRef.current=true;setBusy(true)
    try{
      await save()
      const currentProjects=projects.length?projects:await listCanvasProjects()
      if(!mounted.current)return
      if(currentProjects!==projects)setProjects(currentProjects)
      const found=await resolveCanvasRouteLocation({projects:currentProjects,urlRoute:route,remembered:readRememberedLocation(),listWorkflows:listCanvasWorkflows,getWorkflow:getCanvasWorkflow})
      if(!mounted.current||!found)return
      projectIdRef.current=found.projectId;setProjectId(found.projectId);setWorkflows(found.workflows)
      if(found.workflow)installWorkflow(found.workflow)
      else{clearWorkflow();syncCanvasUrlRoute({projectId:found.projectId,workflowId:null})}
      setError('')
      if(found.missed)notify?.(URL_MISSED_LOCATION_MESSAGE,'info')
    }catch(failure){if(mounted.current)showError(failure)}finally{if(mounted.current)setBusy(false);navigationRef.current=false}
  }
  function insertLibraryPrompt(text){
    const node=promptTarget;if(!node)return
    const textarea=mobilePromptHostRef.current?.querySelector('textarea.cv-mobile-prompt-textarea')||rootRef.current?.querySelector(`.cv-world .cv-node[data-node-id="${CSS.escape(node.id)}"] textarea.cv-card-prompt`)
    insertPromptText(textarea,text,{value:docRef.current.nodes.find(item=>item.id===node.id)?.text||'',onFallback:next=>{promptEditor?.setMentionError?.('');patchNode(node.id,{text:next})}})
  }
  useEffect(()=>{if(mobileSheetOpen&&!selectedNode&&selectionNodes.length===0&&!panelGroup)setMobileSheetOpen(false)},[mobileSheetOpen,selectedNode,selectionNodes.length,panelGroup])
  const taskBadge=summarizeCanvasTasks(doc.nodes).active.length
  const toolbarShown=!isMobile&&nodeToolbarVisible({node:selectedNode,selectedCount:interaction.selectedIds.length,dragging:(drag.current?.type==='nodes'&&!!drag.current.moved)||interaction.isTouchDraggingNodes(),connecting:!!portDrag||!!connection,annotating:!!annotation||!!imageEditing||!!videoSplitting,deleted:!!selectedNode?.asset&&isMediaAsset(selectedNode.asset)&&isDeletedMedia(selectedNode.asset.id)})
  const toolbarAvoidRects=toolbarShown&&(doc.groups||[]).length?(doc.groups||[]).map(group=>{
    const bounds=groupBounds(group,doc.nodes)
    if(!bounds)return null
    const headerEl=rootRef.current?.querySelector(`.cv-node-group[data-group-id="${CSS.escape(group.id)}"] > header`)
    return groupHeaderScreenRect(bounds,view,{headerWidth:headerEl?.offsetWidth||320})
  }).filter(Boolean):[]
  const hasClipboard=Boolean((clipboard.current||sessionClipboard)?.nodes?.length)
  function cycleRegion(back){
    const order=['rail',...(rail.panel?['panel']:[]),'canvas','properties'],active=document.activeElement,studio=rootRef.current?.closest('.canvas-studio')
    const current=active?.closest?.('.cv-rail')?'rail':active?.closest?.('.cv-rail-panel')?'panel':active?.closest?.('.cv-properties')?'properties':'canvas'
    const next=order[(order.indexOf(current)+(back?-1:1)+order.length)%order.length]
    const focusable=':is(button,input,select,textarea,[tabindex]):not([disabled]):not([tabindex="-1"])'
    const target=next==='rail'?studio?.querySelector('.cv-rail button[tabindex="0"]'):next==='panel'?(studio?.querySelector(`.cv-rail-panel .cv-rail-panel-body ${focusable}`)||studio?.querySelector('.cv-rail-panel-head button')):next==='properties'?studio?.querySelector(`.cv-properties ${focusable}`):null
    if(next==='canvas'||!target)focusSelection();else target.focus({preventScroll:true})
  }
  chromeKeys.current={cycle:cycleRegion,toolbar:()=>{if(!toolbarRef.current)return false;toolbarRef.current.focus();return true},
    // UI-W1 #2: same as Enter on a focused node card (CanvasNode onPromptKey), for a single mouse-selected node.
    promptKey:shift=>{const node=interaction.selectedIds.length===1&&selectedNode?.id===interaction.selectedIds[0]?selectedNode:null;if(!node||!['image','video','audio','text'].includes(node.type)||ioRef.current)return false;if(shift)focusPanel();else{if(panelPrefs.collapsed)panelPrefs.setCollapsed(false);activatePrompt(node.id)}return true}}
  const effectiveRailPinned = !isTablet && rail.pinned && pinFits
  // MOB-M3-TABLET-CANVAS-20261203: tablet floating panel is opened from the topbar button (last panel remembered
  // for this session); closing it returns focus to that button instead of a (hidden) rail icon.
  if (rail.panel) lastTabletPanel.current = rail.panel
  const closeTabletPanel = ({returnFocus=false}={}) => { rail.close(); if (returnFocus) requestAnimationFrame(() => tabletPanelsBtnRef.current?.focus({preventScroll:true})) }
  const toggleTabletPanel = () => { if (rail.panel) rail.close(); else rail.open(lastTabletPanel.current || 'project') }
  const pinnedLeftWidth = !isMobile && rail.panel && effectiveRailPinned ? (railPanelPx || railPanelDefaultWidth(panelPrefs.viewportWidth)) : 0
  const rightPanelMaxWidth = Math.max(260, Math.min(PANEL_MAX, panelPrefs.viewportWidth - RAIL_WIDTH - (pinnedLeftWidth > 0 ? pinnedLeftWidth + PIN_GAPS + PIN_MIN_CANVAS : 32 + 540)))
  const modalOverlayOpen = Boolean(
    libraryTarget || replaceOwner || characterTarget || movingAssets || promptDialog || preview ||
    compareNodeData || shotProposal || shotPick || sequencePreviewOpen || exportPackOpen || ledgerOpen || imageEditing ||
    videoSplitting || annotation || deletion || pendingDeletions || generateConfirm || batchPlan ||
    saveTemplateState || applyTemplateAnchor !== undefined || templateWarning || renameOpen ||
    sidebarRename || groupDraft || (isMobile && (historyNodeData || nodeMenu))
  )
  const selectedKind = selectedNode ? mediaKind(selectedNode) : null
  const selectedDeleted = Boolean(selectedNode?.asset && isMediaAsset(selectedNode.asset) && isDeletedMedia(selectedNode.asset.id))
  const selectedHasLiveMedia = Boolean(selectedNode?.asset?.url && !selectedDeleted && ['image', 'video', 'audio'].includes(selectedKind))
  const selectedGenerationNode = Boolean(selectedNode && ['image', 'video', 'audio'].includes(selectedNode.type) && !panelGroup && selectionNodes.length === 1)
  const selectedVersionCount = selectedNode?.candidates?.length || 0
  const selectedTaskBusy = Boolean(selectedNode?.task && isGeneratingTaskStatus(selectedNode.task.status))
  const selectedStatusSummary = (() => {
    if (!selectedNode) return ''
    const kindText = selectedNode.type === 'asset'
      ? `${{ image: '图片', video: '视频', audio: '音频' }[selectedKind] || '媒体'}素材`
      : labels[selectedNode.type] || '节点'
    const parts = [kindText]
    if (selectedDeleted) parts.push('已删除')
    else if (selectedNode.task) {
      parts.push(selectedNode.task.status === 'failed' && isUnknownResult(selectedNode) ? '结果未知' : taskStatusLabel(selectedNode.task.status))
    } else if (selectedNode.type !== 'asset' && selectedNode.type !== 'text') {
      parts.push(selectedHasLiveMedia ? '已完成' : '待生成')
    }
    if (selectedVersionCount > 1) parts.push(`${selectedVersionCount} 版`)
    if (selectedNode.finalized === true) parts.push('已定稿')
    return parts.join(' · ')
  })()
  // MOB-M4-CANVAS-20261203: measure how much of the surface the bottom edit card / selected bar covers, so the FABs
  // sit above it and the selected node is panned clear of it (display only: transient, no history, no save).
  const mobileBottomRef = useCallback(element => {
    mobileCardObserver.current?.disconnect()
    mobileCardObserver.current = null
    if (!element) { setMobileCardHeight(0); return }
    const measure = () => {
      // The keyboard editor is temporary and covers the canvas. Keep its zoom unchanged.
      if (element.dataset.keyboard === 'open') return
      const surfaceBottom = rootRef.current?.getBoundingClientRect().bottom ?? window.innerHeight
      setMobileCardHeight(Math.max(0, Math.round(surfaceBottom - element.getBoundingClientRect().top)))
    }
    measure()
    if (typeof ResizeObserver !== 'undefined') { const observer = new ResizeObserver(measure); observer.observe(element); mobileCardObserver.current = observer }
  }, [])
  const mobileAvoidId = isMobile && mobileView === 'canvas' && !mobileSheetOpen && mobileCardHeight > 0 && selectionNodes.length === 1 && !panelGroup ? selectedNode?.id : null
  useEffect(() => {
    if (!mobileAvoidId) return undefined
    const frame = requestAnimationFrame(() => {
      const root = rootRef.current, node = docRef.current.nodes.find(item => item.id === mobileAvoidId)
      const studio = root?.closest('.canvas-studio')
      if (!root || !studio || !node || studio.querySelector('.cv-mobile-edit-card[data-keyboard="open"]')) return
      // Include the labels left of the card in its world bounds. Keep the floating
      // controls on the right clear without changing the saved node geometry.
      const rect = root.getBoundingClientRect()
      const fabs = studio.querySelector('.cv-mobile-fabs')?.getBoundingClientRect()
      const width = fabs?.width ? fabs.left - rect.left : rect.width
      const geometry = nodeGeometry(node)
      const card = root.querySelector('.cv-world .cv-node.is-selected')
      const box = card?.getBoundingClientRect()
      let leading = 0
      if (box?.width) {
        for (const label of card.querySelectorAll('.cv-port-name')) {
          const bounds = label.getBoundingClientRect()
          if (bounds.width) leading = Math.max(leading, (box.left - bounds.left) * geometry.width / box.width)
        }
      }
      const area = { x: node.x - leading, y: node.y, width: geometry.width + leading, height: geometry.height }
      const next = viewportAvoidingCard(docRef.current.viewport, area, { width, height: rect.height }, mobileCardHeight)
      if (!sameViewport(docRef.current.viewport, next)) edit(current => ({ ...current, viewport: next }), { history: false, transient: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [mobileAvoidId, mobileCardHeight, surfaceSize.width, edit])
  const mobileChainSource = isMobile && interaction.selectedIds.length === 1 && nodeHasResult(selectedNode) ? selectedNode : null
  const mobileRefNode = mobileRefTarget ? doc.nodes.find(node => node.id === mobileRefTarget) : null
  const mobileRefCandidates = mobileRefNode ? referenceCandidates(doc.nodes, doc.edges, mobileRefNode.id, { hasResult: nodeHasResult, refusalOf: sourceId => connectionRefusal(sourceId, mobileRefNode.id), kindOf: mediaKind }) : []
  const isMobileCharactersOnly = mention =>
    mobileCharacterAtRef.current != null && mention.start === mobileCharacterAtRef.current
  const mobileCharacterFilter = (items, mention) =>
    isMobileCharactersOnly(mention)
      ? items.filter(item => item.type === 'character')
      : items
  const triggerMobileMentionCharacter = event => {
    event.stopPropagation()
    const field = mobilePromptHostRef.current?.querySelector('textarea.cv-mobile-prompt-textarea')
    if (!field || !selectedNode) return
    const currentText = selectedNode.text || ''
    mobileCharacterAtRef.current = field.selectionStart ?? currentText.length
    insertPromptText(field, '@', {
      value: currentText,
      onFallback: next => { promptEditor?.setMentionError?.(''); patchNode(selectedNode.id, { text: next }) },
    })
  }
  const canUndoCanvas = Boolean(editHistory.current.past.length && !ioCount && !busy && !conflict)
  const canRedoCanvas = Boolean(editHistory.current.future.length && !ioCount && !busy && !conflict)
  const selectedResolvedPrompt = selectedNode ? (inputMap.get(selectedNode.id)?.prompt || String(selectedNode.text || '').trim()) : ''
  const mobileGenerateDisabledReason = selectedGen.disabledReason || (selectedGenerationNode && !selectedResolvedPrompt ? '请先输入提示词' : '')
  const selectedMobileMentionRebind = selectedNode
    ? (mentionNotice?.nodeId === selectedNode.id && mentionNotice.key === JSON.stringify(selectedNode.referenceMentions || {})
      ? mentionNotice.text
      : positionalMentionRebinds(selectedNode, selectedAssets).map(item => `${item.token} 已改为指向 ${item.name}`).join('；'))
    : ''
  const selectedMobilePromptIssue = promptEditor?.mentionError || promptEditor?.mentionIssues?.join('；') || ''
  const activeProjectTitle = projects.find(item => String(item.id) === String(projectId))?.title || ''
  const openMobileSheet = (sectionKey = '') => {
    setMobileFocusSection(typeof sectionKey === 'string' ? sectionKey : '')
    setMobileSheetOpen(true)
  }
  const closeMobileSheet = () => {
    setMobileSheetOpen(false)
    setMobileFocusSection('')
  }
  const mobileHeaderControls = isMobile ? (
    <>
      <button type="button" className="cv-mobile-top-btn cv-mobile-projects-btn" data-testid="mobile-canvas-projects-btn" aria-label="项目与画布" onClick={()=>setMobileProjectsOpen(true)}>
        <FolderKanban size={15} aria-hidden="true"/>
        <span>项目</span>
      </button>
      <button type="button" className="cv-mobile-title-btn" data-testid="mobile-canvas-title-btn" aria-label={`画布名称：${title||'未命名画布'}，${saveState}，点击查看或改名`} title={title||'未命名画布'} onClick={()=>{setMobileTitleDraft(title||'');setMobileTitleOpen(true)}}>
        <span className="cv-mobile-title-text">{title||'未命名画布'}</span>
        <span className={`cv-mobile-title-caption ${saveState==='保存失败'?'is-error':''}`} data-testid="mobile-canvas-save-state">
          {(saveState==='未保存'||saveState==='保存中…'||saveState==='保存失败')&&<span className={`cv-mobile-save-dot ${saveState==='保存失败'?'is-error':''}`} aria-hidden="true"/>}
          {activeProjectTitle&&<span className="cv-mobile-title-caption-text">{activeProjectTitle} ·</span>}
          <span className="cv-mobile-title-caption-state">{saveState}</span>
        </span>
      </button>
      <div className="cv-mobile-view-seg" data-testid="mobile-canvas-view-toggle" role="group" aria-label="画布视图">
        <button type="button" aria-pressed={mobileView==='canvas'} onClick={()=>setMobileView('canvas')}>画布</button>
        <button type="button" aria-pressed={mobileView==='list'} onClick={()=>setMobileView('list')}>列表</button>
      </div>
      <button type="button" className="cv-mobile-top-btn is-icon" data-testid="mobile-canvas-undo-btn" aria-label={undoDescription?`撤销：${undoDescription}`:'撤销画布编辑'} title={undoDescription?`撤销：${undoDescription}`:'撤销'} disabled={!canUndoCanvas} onClick={()=>travelHistory()}>
        <Undo2 size={16} aria-hidden="true"/>
      </button>
      <button type="button" className="cv-mobile-top-btn is-icon" data-testid="mobile-canvas-more-btn" aria-label="更多画布操作" onClick={()=>setMobileMoreOpen(true)}>
        <MoreHorizontal size={16} aria-hidden="true"/>
        {taskBadge>0&&<span className="cv-mobile-top-badge" aria-label={`${taskBadge} 个进行中任务`}>{taskBadge>99?'99+':taskBadge}</span>}
      </button>
    </>
  ) : null
  const commitMobileTitle = () => {
    const trimmed = mobileTitleDraft.trim() || '未命名画布'
    if (trimmed !== titleRef.current) {
      titleRef.current = trimmed
      setTitle(trimmed)
      version.current += 1
      contentVersion.current += 1
      setSaveState('未保存')
      save().catch(showError)
    }
    setMobileTitleOpen(false)
  }
  return <section className={`canvas-studio ${isMobile ? `is-mobile-layout${hasMobileHeaderSlot ? ' has-header-slot' : ''}` : isTablet ? 'is-tablet-layout' : ''}`} aria-label="创作画布">
    <div className="cv-layout">
    {/* MOB-M3-TABLET-CANVAS-20261203: on tablets the shell rail owns the left edge — the canvas rail moves into the
        floating panel as a tab strip, opened from the topbar 「项目与画布」 button (no double side rail). */}
    {isDesktop && <CanvasRail active={rail.panel} iconRefs={rail.iconRefs} onToggle={rail.toggle} onCharacters={()=>openLibrary('__browse__','characters')} badges={{tasks:taskBadge}}/>}
     {!isMobile && rail.panel && <CanvasRailPanel id={rail.panel} pinned={effectiveRailPinned} maxWidth={effectiveRailPinned?pinnedPanelMax(pinLayout):undefined} autoFocus={rail.autoFocus} onFocused={rail.consumeFocus} onClose={isTablet?closeTabletPanel:rail.close} onTogglePin={togglePin} pinDisabledReason={isTablet?'平板视图下弹出面板以浮层显示':pinRefusal} onWidth={setRailPanelPx} hidePin={isTablet} tabs={isTablet?<CanvasRail orientation="horizontal" active={rail.panel} onToggle={id=>rail.open(id)} onCharacters={()=>{rail.close();openLibrary('__browse__','characters')}} badges={{tasks:taskBadge}}/>:null}>{rail.panel==='shots'?<CanvasShotPanel document={doc} selectedIds={interaction.selectedIds} disabled={loading||busy||ioCount>0||!workflow} isGone={asset=>isMediaAsset(asset)&&isDeletedMedia(asset.id)} onPropose={setShotProposal} onCreate={makeShot} onReorder={(id,index)=>editShots(current=>reorderShots(current,id,index),'调整镜头顺序')} onRename={(id,name)=>editShots(current=>renameShot(current,id,name),'重命名镜头')} onDissolve={shot=>editShots(current=>dissolveShot(current,shot.id),`取消镜头“${shotLabel(shot,new Map(doc.nodes.map(node=>[node.id,node])))}”`)} onLocate={locateShot} onUndo={()=>{travelHistory();focusIfLost('.cv-panel-shots .cv-shot-footer button:not(:disabled)')}} onRedo={()=>{travelHistory(true);focusIfLost('.cv-panel-shots .cv-shot-main')}}/>:rail.panel==='project'?<CanvasProjectPanel shots={doc.shots} edges={doc.edges} groups={doc.groups||[]} onLocateGroup={locateGroup} onRenameGroup={renameGroup} onUngroup={ungroup} navigationError={error} projects={projects} projectId={projectId} workflows={workflows} workflow={workflow} nodes={doc.nodes} selected={selected} selectedIds={interaction.selectedIds} disabled={loading||busy||ioCount>0||generationCount>0} onProject={chooseProject} onWorkflow={chooseWorkflow} onNewProject={requestNewProject} onNewWorkflow={()=>newWorkflow({focusTitle:true})} onDuplicateWorkflow={duplicateWorkflow} onRenameProject={()=>{setError('');setRenameMode('rename');setRenameDraft(projects.find(item=>String(item.id)===String(projectId))?.title || '')}} onRenameProjectDirect={renameSidebarProject} onRenameWorkflow={renameSidebarWorkflow} onLibrary={()=>openLibrary('__browse__')} onCharacters={()=>openLibrary('__browse__','characters')} onLocate={locateNode} onSelect={locateNode} onCopy={copyNode} onDelete={deleteNode} onRating={(id,rating)=>patchNode(id,{rating})} onToggleFinalized={toggleNodeFinalized} onAddAssets={addProjectAssets} ioBusy={ioCount>0} onRenameNode={node=>{setSelected(node.id);setSidebarRename({id:node.id,title:node.title})}} onDeleteProject={()=>setDeletion({kind:'project',id:projectId,title:projects.find(p=>p.id===projectId)?.title || '当前项目'})} onBulkDeleteProjects={handleBulkDeleteProjects} onDeleteWorkflow={(target=workflow)=>target&&setDeletion({kind:'workflow',id:target.id,title:String(target.id)===String(workflow?.id)?title:target.title})} onPendingDeletions={()=>save().then(()=>setPendingDeletions(true)).catch(showError)} assetRefresh={assetRefresh} mediaRefresh={mediaRefresh} referenceTarget={interaction.selectedIds.length===1&&['image','video','audio'].includes(selectedNode?.type)?{id:selectedNode.id,title:selectedNode.title}:null} onAddReference={(assets,kinds)=>{const target=interaction.selectedIds.length===1?interaction.selectedIds[0]:null;if(!target)throw new Error('请先选择一个生成节点');return addProjectReferences(assets,kinds,target)}} revealMedia={revealMedia} uploadFolder={uploadFolder} onUploadFolder={setUploadFolder}/>:rail.panel==='assets'?<CanvasAssetPanel edges={doc.edges} groups={doc.groups||[]} onLocateGroup={locateGroup} onRenameGroup={renameGroup} onUngroup={ungroup} navigationError={error} projects={projects} projectId={projectId} workflows={workflows} workflow={workflow} nodes={doc.nodes} selected={selected} selectedIds={interaction.selectedIds} disabled={loading||busy||ioCount>0||generationCount>0} onProject={chooseProject} onWorkflow={chooseWorkflow} onNewProject={requestNewProject} onNewWorkflow={()=>newWorkflow({focusTitle:true})} onRenameProject={()=>{setError('');setRenameMode('rename');setRenameDraft(projects.find(item=>String(item.id)===String(projectId))?.title || '')}} onRenameProjectDirect={renameSidebarProject} onRenameWorkflow={renameSidebarWorkflow} onLibrary={()=>openLibrary('__browse__')} onCharacters={()=>openLibrary('__browse__','characters')} onLocate={locateNode} onSelect={locateNode} onCopy={copyNode} onDelete={deleteNode} onRating={(id,rating)=>patchNode(id,{rating})} onAddAssets={addProjectAssets} ioBusy={ioCount>0} onRenameNode={node=>{setSelected(node.id);setSidebarRename({id:node.id,title:node.title})}} onDeleteProject={()=>setDeletion({kind:'project',id:projectId,title:projects.find(p=>p.id===projectId)?.title || '当前项目'})} onBulkDeleteProjects={handleBulkDeleteProjects} onDeleteWorkflow={(target=workflow)=>target&&setDeletion({kind:'workflow',id:target.id,title:String(target.id)===String(workflow?.id)?title:target.title})} onPendingDeletions={()=>save().then(()=>setPendingDeletions(true)).catch(showError)} assetRefresh={assetRefresh} mediaRefresh={mediaRefresh} referenceTarget={interaction.selectedIds.length===1&&['image','video','audio'].includes(selectedNode?.type)?{id:selectedNode.id,title:selectedNode.title}:null} onAddReference={(assets,kinds)=>{const target=interaction.selectedIds.length===1?interaction.selectedIds[0]:null;if(!target)throw new Error('请先选择一个生成节点');return addProjectReferences(assets,kinds,target)}} revealMedia={revealMedia} uploadFolder={uploadFolder} onUploadFolder={setUploadFolder} onBeforeDelete={flushBeforeLibraryDelete} onDeleted={afterLibraryDelete}/>:rail.panel==='prompts'?<CanvasPromptPanel onInsert={insertLibraryPrompt} insertDisabledReason={promptTarget?'':'请先选中一个生成节点'} targetLabel={promptTarget?.title||''} selectedPromptText={promptTarget?.text||''}/>:<CanvasTaskPanel nodes={doc.nodes} onLocate={id=>locateNode(id)} onCancelTask={cancelNodeTask} cancellingTaskIds={cancellingTasks} onUnhandled={message=>notify?.(message,'info')}/>}</CanvasRailPanel>}
     <div className={isTablet && tabletPropsOpen ? 'cv-main is-tablet-props-open' : 'cv-main'} style={isMobile?{'--cv-mobile-cover':`${mobileCardHeight}px`}:rail.panel&&!effectiveRailPinned?{'--cv-float-panel':`${Math.round(railPanelPx||railPanelDefaultWidth(panelPrefs.viewportWidth))}px`}:undefined}>
    {isMobile ? (
      hasMobileHeaderSlot ? (
        <MobileHeaderSlot active={isMobile}>
          <div className="cv-mobile-header-actions" data-testid="mobile-canvas-header-actions">
            {mobileHeaderControls}
          </div>
        </MobileHeaderSlot>
      ) : (
        <header className="cv-topbar cv-mobile-topbar">
          {mobileHeaderControls}
        </header>
      )
    ) : (
      <header className="cv-topbar">{isTablet && <button ref={tabletPanelsBtnRef} type="button" className={`cv-tablet-panels-btn ${rail.panel?'is-active':''}`} data-canvas-rail-toggle="" data-testid="tablet-canvas-panels-btn" aria-label={rail.panel?'收起项目与画布面板':'展开项目与画布面板'} title="项目、画布、素材、提示词与任务" aria-expanded={!!rail.panel} onClick={toggleTabletPanel}><FolderKanban size={18} aria-hidden="true"/></button>}{workflow && <input ref={titleInputRef} className="cv-project-name" aria-label="画布名称" title={title} value={title} onChange={e => { titleRef.current = e.target.value; setTitle(e.target.value); version.current += 1; contentVersion.current += 1; setSaveState('未保存') }} />}<span className="cv-spacer" /><div className="cv-topbar-actions" role="group" aria-label="画布快捷工具"><button type="button" className="cv-topbar-btn" data-testid="topbar-sequence-preview" aria-label="连播预览" title="纯浏览器只读镜头序列连播预览" disabled={loading} onClick={() => setSequencePreviewOpen(true)}><Clapperboard size={14} aria-hidden="true" /><span>连播预览</span></button><button type="button" className="cv-topbar-btn" data-testid="topbar-export-pack" aria-label="导出素材包" title="按镜头顺序导出本场定稿或选中素材包 (ZIP + 镜头表)" disabled={loading || !workflow?.id} onClick={() => save().then(() => setExportPackOpen(true)).catch(showError)}><Package size={14} aria-hidden="true" /><span>导出素材包</span></button><button type="button" className="cv-topbar-btn" data-testid="topbar-cost-ledger" aria-label="费用账本" title="查看本项目费用账本（估算）" disabled={loading} onClick={() => setLedgerOpen(true)}><Receipt size={14} aria-hidden="true" /><span>费用账本</span></button></div>
      {isTablet && <button type="button" className={`cv-tablet-props-btn ${selectedNode||selectionNodes.length>1||panelGroup?'has-selection':''}`} data-testid="tablet-canvas-props-btn" aria-label={tabletPropsOpen?'收起属性面板':'展开属性面板'} aria-expanded={tabletPropsOpen} onClick={()=>setTabletPropsOpen(open=>!open)}><PanelRightOpen size={14} aria-hidden="true"/><span>属性</span></button>}
      <div className="cv-edit-tools" role="group" aria-label="画布编辑">
      <button ref={moreTrigger} className="btn btn-icon" aria-label="更多画布操作" title="更多画布操作（复制／粘贴选区）" aria-haspopup="menu" aria-expanded={!!moreMenu} onClick={event=>setMoreMenu(moreMenu?null:menuPosition(event))}><MoreHorizontal size={16}/></button></div>
      {ioCount > 0 && <span className="cv-save-state" role="status">正在处理素材…</span>}<span className={`cv-save-state ${saveState === '保存失败' ? 'error' : ''}`} role="status" title={`自动保存 · ${canvasModifier()}+S 立即保存`}>{saveState}</span>{workflow && (saveState === '保存失败' || conflict) && <button className="cv-retry-save" onClick={() => {save().catch(showError);rootRef.current?.focus({preventScroll:true})}} disabled={conflict} title={conflict?'画布版本冲突，请先处理冲突提示':'重新尝试保存画布'}><RotateCw size={14} />重试保存</button>}</header>
    )}
    {!isMobile && moreMenu && <SidebarMenu label="更多画布操作" position={moreMenu} onClose={()=>setMoreMenu(null)} className="cv-more-menu"><button role="menuitem" aria-label="复制画布选区" title={`复制画布选区 (${canvasModifier()}+C)`} disabled={!interaction.selectedIds.length||ioCount>0||busy} onClick={()=>{copySelection();setMoreMenu(null);rootRef.current?.focus()}}><Copy size={14}/>复制选区<kbd>{canvasModifier()}+C</kbd></button><button role="menuitem" aria-label="粘贴画布选区" title={`粘贴画布选区 (${canvasModifier()}+V)`} disabled={!hasClipboard||ioCount>0||busy||conflict} onClick={()=>{pasteSelection();setMoreMenu(null);rootRef.current?.focus()}}><ClipboardPaste size={14}/>粘贴<kbd>{canvasModifier()}+V</kbd></button><button role="menuitemcheckbox" aria-checked={systemOn} disabled={permission==='unsupported'} title={permission==='unsupported'?'当前浏览器不支持系统通知':permission==='denied'?'浏览器已阻止本站通知，需在浏览器网站设置中允许':'页面在后台时用系统通知提醒任务完成'} onClick={()=>{setMoreMenu(null);if(systemOn)chooseSystem('off');else enableSystem()}}><Bell size={14}/>系统完成通知<kbd>{systemOn?'开':'关'}</kbd></button><button role="menuitem" onClick={()=>{setMoreMenu(null);setShortcutsOpen(true)}}><Keyboard size={14}/>快捷键帮助<kbd>?</kbd></button></SidebarMenu>}
    <div ref={rootRef} className={`cv-surface ${tool === 'pan' ? 'is-pan' : ''} ${fileDragging ? 'is-file-dragging' : ''} ${isMobile && mobileView === 'list' ? 'is-covered-by-list' : ''}`} aria-hidden={isMobile && mobileView === 'list' ? true : undefined} tabIndex={0} aria-label="无限画布工作区" style={{ backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`, backgroundPosition: `${view.x}px ${view.y}px` }} onContextMenu={e=>e.preventDefault()} onKeyDown={e=>{if(e.target===e.currentTarget && (e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')))openContextMenu(e)}} onPointerDownCapture={captureSurfacePointer} onPointerDown={startSurface} onPointerMove={event=>{lastPointer.current={x:event.clientX,y:event.clientY};movePointer(event)}} onPointerLeave={()=>{lastPointer.current=null}} onPointerUp={event=>{interaction.end(event);setGestureTick(value=>value+1)}} onPointerCancel={event=>interaction.cancel(event)} onDragEnter={e => { if (isExternalFileDrag(e.dataTransfer)) { e.preventDefault(); fileDragDepth.current += 1; if (fileDragDepth.current === 1) setFileDragging(true) } }} onDragOver={e => { e.preventDefault(); if (isExternalFileDrag(e.dataTransfer)) { e.dataTransfer.dropEffect = 'copy'; if (fileDragDepth.current === 0) fileDragDepth.current = 1; if (!fileDragging) setFileDragging(true) } }} onDragLeave={e => { if (fileDragDepth.current <= 0) return; fileDragDepth.current -= 1; if (fileDragDepth.current <= 0 || (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))) { fileDragDepth.current = 0; setFileDragging(false) } }} onDrop={e => { e.preventDefault(); fileDragDepth.current = 0; setFileDragging(false); if ([...e.dataTransfer.types].includes(PROJECT_ASSET_DRAG)) { dropProjectAssets(e); return } const type = e.dataTransfer.getData('application/x-ink-node'); if (['image','video','audio'].includes(type)) addNode(type, worldPoint(e.clientX, e.clientY)); else importFiles(e.dataTransfer.files, worldPoint(e.clientX, e.clientY)) }}>
      <style>{`#${CSS.escape(worldId)} :is(.cv-node-title, .cv-port, .cv-edge-hit, .cv-node-group header, .cv-node-run-mark, .cv-node-prompt-tools, .cv-mobile-prompt-preview) { --cv-zoom: ${Number(view.zoom)}; }${isTablet ? ` #${CSS.escape(worldId)} :is(.cv-port-out, .cv-port-in)::before { --cv-zoom: ${Number(view.zoom)}; }` : ''}${isOverview ? ` #${CSS.escape(worldId)} :is(.cv-node, .cv-node-head, .cv-node-body, .cv-media-state svg, .ila-waiting-glyph) { --cv-zoom: ${Number(view.zoom)}; }` : ''}`}</style>
      <div id={worldId} className={`cv-world ${view.zoom < LOD_ZOOM ? 'is-lod-low' : ''} ${view.zoom < COMPACT_ZOOM ? 'is-zoom-compact' : ''} ${isOverview ? 'is-overview' : ''} ${shouldHideTaskEcho(view.zoom) ? 'is-echo-hidden' : ''}`} style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.zoom})`, '--cv-zoom': view.zoom }}>
        <CanvasGroups groups={doc.groups} nodes={doc.nodes} edges={doc.edges} onLocateSource={locateNode} onUpload={id=>{keyframeSlot.current=id;pickFile(id)}} onLibrary={id=>{keyframeSlot.current=id;setSelected(id);openLibrary(id)}} disabled={busy||ioCount>0} onLocate={locateGroup} onRename={renameGroup} onColor={(group,color,label)=>edit(current=>({...current,groups:current.groups.map(item=>item.id===group.id?{...item,color}:item)}),{description:`节点组底色改为${label}`})} onUngroup={ungroup} onCopy={copyGroup} onSaveTemplate={openSaveTemplate} runFor={groupRun.runFor} onRun={isMobile?undefined:group=>groupRun.start(group)} onCancelRun={groupRun.requestCancel} onDismissRun={groupRun.dismiss} onDrag={(event,group)=>{if(isMobileRef.current){event.stopPropagation();setFocusedGroup(group.id);setSelectedEdge(null);interaction.choose(group.nodeIds);return}if(event.button===0){setFocusedGroup(group.id);interaction.choose(group.nodeIds);}const node=docRef.current.nodes.find(n=>group.nodeIds.includes(n.id));if(node)interaction.startNode(event,node)}}/><CanvasEdges scope={loading?null:workflow?.id??null} nodes={doc.nodes} edges={doc.edges} portMap={portMap} selectedEdge={selectedEdge} selectedIds={interaction.selectedIds} portDrag={portDrag} onEdgePointerDown={(event,id)=>{if(event.button===2){interaction.startSurface(event);return}event.stopPropagation();setSelectedEdge(id);setSelected(null)}}/>
        {doc.nodes.map(node => <CanvasNodeBoundary key={node.id} shotNumber={numberByNode.get(node.id)||null} mediaStatusKey={mediaStatus.deletedKey} mediaSizeRevision={mediaSizeRevision} node={node} provider={nodeProvider(capabilities,node)} references={inputMap.get(node.id)?.assets || []} frames={inputMap.get(node.id)?.frames} selected={interaction.selectedIds.includes(node.id)} highlighted={highlightedNodeId===node.id} pendingConnection={connection} onSelect={event => { if(!ioRef.current)setSelected(node.id,event?.shiftKey); setSelectedEdge(null) }} resultUnknown={isUnknownResult(node)} statusAnomaly={statusAnomalies?.workflowId===workflow?.id?statusAnomalies.nodes.get(node.id):undefined} onSelectComplete={()=>{if(workflowRef.current?.id===workflow?.id&&!isMobile)interaction.reveal(node.id)}} onDrag={(e,options) => startDrag(e, node,options)} onChange={patch => patchNode(node.id, patch)} onPort={(kind,target) => port(node.id, kind, target)} ports={portMap.get(node.id)?.derived} portLayout={portMap.get(node.id)?.layout} portWarnings={portMap.get(node.id)?.warnings} dragKind={portMap.get(node.id)?.dragKind||null} dragReason={portMap.get(node.id)?.dragReason} onPortsHover={portMap.get(node.id)?.layout.overflow?hovering=>setPortHover(current=>hovering?node.id:current===node.id?null:current):undefined} onExpandPorts={()=>{if(connection&&connection!==node.id){port(node.id,'input');return}setFocusedGroup(null);setSelectedEdge(null);interaction.selectSingle(node.id)}} onPortDrag={event => startPortDrag(event, node.id)} dropTarget={portDrag?.target === node.id} onRightDrag={event=>{stopViewAnimation();interaction.startSurface(event,node.id)}} onFocusZoom={()=>{if(isMobile){setFocusedGroup(null);setSelectedEdge(null);interaction.selectSingle(node.id);setMobileSheetOpen(true);return}focusZoom(node.id)}} onMenu={event=>openNodeMenu(node.id,event)} onPreview={()=>openPreview(node.id)} onHistory={()=>openNodeHistory(node.id,'node')} onAddReference={()=>{if(!ioRef.current)openLibrary(node.id)}} onLocate={()=>locateNode(node.id)} onOpenTask={task=>openTaskCenter(task,node.type)} runMark={groupRun.marks.get(node.id)} assetDeleted={isMediaAsset(node.asset)&&isDeletedMedia(node.asset.id)} onMediaError={()=>{if(isMediaAsset(node.asset))mediaStatus.recheck([node.asset.id])}} onReplaceDeleted={node.type==='asset'&&!ioCount?()=>replaceNodeAsset(node.id):null} onReplaceDeletedFromLibrary={node.type==='asset'&&!ioCount?()=>replaceNodeFromLibrary(node.id):null} onRemoveDeleted={()=>removeDeletedResult(node.id)} onResize={(scale,phase)=>resizeNode(node.id,scale,phase)} onToggleFinalized={()=>toggleNodeFinalized(node.id)} prompt={cardPrompt(node)} onPromptKey={shift=>{if(shift)focusPanel();else{if(panelPrefs.collapsed)panelPrefs.setCollapsed(false);activatePrompt(node.id)}}} />)}
      </div>
      {groupRun.element}
      {interaction.marquee && <div className="cv-selection-box" style={interaction.marquee}/>}
      {toolbarShown && (nodeToolbarKind(selectedNode)==='video'
        ?<CanvasNodeToolbar ref={toolbarRef} node={selectedNode} rect={nodeScreenRect(selectedNode,view)} surface={surfaceSize} avoid={toolbarAvoidRects} busy={ioCount>0} label="视频操作" historyOpen={historyNode===selectedNode.id} captureNote={currentFrameNote(selectedNode.id)} onHistory={()=>openNodeHistory(selectedNode.id)} {...(canFollowUpVideoNode(selectedNode)?{onExtendVideo:()=>createVideoFollowUp(selectedNode.id,'extend'),onEditVideo:()=>createVideoFollowUp(selectedNode.id,'edit')}:{})} onCaptureCurrent={()=>captureFrame(selectedNode.id,false)} onCaptureTail={()=>captureFrame(selectedNode.id,true)} onPreview={()=>openPreview(selectedNode.id)} onDownload={()=>downloadAsset(selectedNode.asset).catch(showError)} onMore={event=>openNodeMenu(selectedNode.id,event)} onEscape={focusSelection}/>
        :nodeToolbarKind(selectedNode)==='videoAsset'
        ?<CanvasNodeToolbar ref={toolbarRef} node={selectedNode} rect={nodeScreenRect(selectedNode,view)} surface={surfaceSize} avoid={toolbarAvoidRects} busy={ioCount>0} label="视频素材操作" historyOpen={historyNode===selectedNode.id} onSplitVideo={()=>openVideoSplit(selectedNode.id)} onDownload={()=>downloadAsset(selectedNode.asset).catch(showError)} onPreview={()=>openPreview(selectedNode.id)} onHistory={()=>openNodeHistory(selectedNode.id)} onMore={event=>openNodeMenu(selectedNode.id,event)} onEscape={focusSelection}/>
        :nodeToolbarKind(selectedNode)==='audio'
        ?<CanvasNodeToolbar ref={toolbarRef} node={selectedNode} rect={nodeScreenRect(selectedNode,view)} surface={surfaceSize} avoid={toolbarAvoidRects} busy={ioCount>0} label="音频操作" historyOpen={historyNode===selectedNode.id} subtitleFormat={selectedHasAudioSubtitle?selectedAudioSubtitleMeta.subtitle_format:null} onPreview={()=>openPreview(selectedNode.id)} onDownload={()=>downloadAsset(selectedNode.asset).catch(showError)} {...(selectedHasAudioSubtitle?{onDownloadSubtitle:()=>downloadAudioSubtitle(selectedAudioSubtitleMeta)}:{})} {...((selectedNode.candidates?.length||0)>1?{onHistory:()=>openNodeHistory(selectedNode.id)}:{})} onMore={event=>openNodeMenu(selectedNode.id,event)} onEscape={focusSelection}/>
        :<CanvasNodeToolbar ref={toolbarRef} node={selectedNode} rect={nodeScreenRect(selectedNode,view)} surface={surfaceSize} avoid={toolbarAvoidRects} busy={ioCount>0} label="图片操作" historyOpen={historyNode===selectedNode.id} onEdit={()=>editNodeImage(selectedNode.id)} onRotate={()=>rotateNode(selectedNode.id)} onAnnotate={()=>annotateNode(selectedNode.id)} onDecomposeLayer={()=>openNodeInLayerStudio(selectedNode)} onDownload={()=>downloadAsset(selectedNode.asset).catch(showError)} onPreview={()=>openPreview(selectedNode.id)} onHistory={()=>openNodeHistory(selectedNode.id)} onMore={event=>openNodeMenu(selectedNode.id,event)} onEscape={focusSelection}/>)}
      {nodeMenu && <CanvasNodeMenu asSheet={isMobile} nodeTitle={contextNode?.title||''} onPreview={contextNode?.asset?.url&&!contextDeleted&&['image','video','audio'].includes(mediaKind(contextNode))?()=>{const id=nodeMenu.id;setNodeMenu(null);openPreview(id)}:null} previewReason={contextNode?.type==='text'?'文本节点没有媒体内容':contextDeleted?'素材已在素材库中删除':'节点还没有生成或选择结果，暂无可预览内容'} isAsset={contextNode?.type==='asset'} deleteDisabled={contextDeleteBlocked} position={nodeMenu} bounds={surfaceSize} busy={ioCount>0} onClose={()=>setNodeMenu(null)} onCopyToClipboard={()=>{const ids=interaction.selectedIds.includes(nodeMenu.id)?interaction.selectedIds:[nodeMenu.id];copySelection(ids);setNodeMenu(null)}} onCopy={()=>{const node=docRef.current.nodes.find(n=>n.id===nodeMenu.id);if(node)copyNode(node);setNodeMenu(null)}} deleteCount={contextDeleteIds.length} onDelete={()=>{if(contextDeleteIds.length>1)deleteNodes(contextDeleteIds);else deleteNode(nodeMenu.id);setNodeMenu(null)}} onReplace={()=>replaceNodeAsset(nodeMenu.id)} onReplaceFromLibrary={()=>replaceNodeFromLibrary(nodeMenu.id)} {...(contextNode?.type==='asset'&&contextNode.asset?.kind==='video'&&contextNode.asset?.url&&contextNode.asset?.id&&!contextDeleted?{onSplitVideo:()=>openVideoSplit(contextNode.id)}:{})} {...(canFollowUpVideoNode(contextNode)?{onExtendVideo:()=>createVideoFollowUp(contextNode.id,'extend'),onEditVideo:()=>createVideoFollowUp(contextNode.id,'edit')}:{})} {...(contextNode?.asset?.url&&!contextDeleted&&mediaKind(contextNode)==='image'?{onDecomposeLayer:()=>openNodeInLayerStudio(contextNode)}:{})} {...(contextNode?.asset?.url&&!contextDeleted&&contextNode.asset.id&&mediaKind(contextNode)==='image'&&workflow?.id?{onAddToCharacter:()=>{setCharacterTarget({workflowId:workflow.id,asset:contextNode.asset});setNodeMenu(null)}}:{})} {...(contextNode?.asset?.id&&['image','video','audio'].includes(mediaKind(contextNode))&&!(isMediaAsset(contextNode.asset)&&isDeletedMedia(contextNode.asset.id))?{onRevealInLibrary:()=>revealInLibrary(contextNode.asset),onMoveToFolder:()=>{openMovingAssets([contextNode.asset],{nodeId:contextNode.id});setNodeMenu(null)}}:{})} {...((contextNode?.candidates?.length||0)>1?{onHistory:()=>openNodeHistory(nodeMenu.id,'node'),versionCount:contextNode.candidates.length}:{})} {...(contextLiveVersions.length>1?{onMoveAllVersions:()=>{openMovingAssets(contextLiveVersions,{nodeId:contextNode.id});setNodeMenu(null)},liveVersionCount:contextLiveVersions.length}:{})} {...(contextNode?.asset?.url&&!contextDeleted&&mediaKind(contextNode)==='video'?{onCaptureTail:()=>captureFrame(nodeMenu.id,true),onCaptureCurrent:()=>captureFrame(nodeMenu.id,false),captureCurrentNote:currentFrameNote(nodeMenu.id)}:{})} {...(nodeHasResult(contextNode)&&!ioCount?{downstream:['image','video','audio'].filter(type=>canConnect(contextNode,{id:'__new__',type})).map(type=>({type,label:DOWNSTREAM_LABEL[type]})),onAddDownstream:type=>{const id=nodeMenu.id;setNodeMenu(null);addDownstreamNode(id,type)}}:{})} {...shotMenuActions()}/>}
      {historyNodeData && <CanvasVersionPopover asSheet={isMobile} node={historyNodeData} snapshots={mergedNodeSnapshots(historyNodeData)} rect={nodeScreenRect(historyNodeData,view)} surface={surfaceSize} busy={ioCount>0} isGone={asset=>isMediaAsset(asset)&&isDeletedMedia(asset.id)} onChoose={asset=>chooseVersion(historyNodeData.id,asset)} onCompare={openCompareModal} onToggleFinalized={toggleNodeFinalized} onClose={closeHistory}/>}
      {imageEditing && createPortal(<React.Suspense fallback={<div className="cv-studio-overlay" role="status"><div>正在加载编辑器…</div></div>}><ImageAssetEditor asset={imageEditing.asset} onSave={file=>saveImageResult(imageEditing.owner,file)} onClose={closeImageEditor}/></React.Suspense>,document.body)}
      {videoSplitting && createPortal(<CanvasVideoSplitDialog asset={videoSplitting.asset} title={videoSplitting.title} onConfirm={payload=>confirmVideoSplit(videoSplitting,payload)} onClose={closeVideoSplit}/>,document.body)}
      {annotation && <React.Suspense fallback={<div className="cv-studio-overlay" role="status">正在加载标注工具…</div>}><CanvasImageAnnotator key={annotation.asset.id} asset={annotation.asset} style={{zIndex:50}} onSave={file=>saveImageResult(annotation.owner,file)} onClose={closeAnnotation}/></React.Suspense>}
      {downstreamMenu && <CanvasDownstreamMenu position={downstreamMenu.position} bounds={surfaceSize} sourceTitle={downstreamMenu.sourceTitle} options={downstreamMenu.options} onDismiss={()=>setDownstreamMenu(null)} onClose={()=>{const id=downstreamMenu.sourceId;setDownstreamMenu(null);(rootRef.current?.querySelector(`.cv-world [data-node-id="${CSS.escape(id)}"]`)||rootRef.current)?.focus({preventScroll:true})}} onCreate={type=>{const {sourceId,point}=downstreamMenu;setDownstreamMenu(null);addDownstreamNode(sourceId,type,{x:point.x,y:point.y-40});rootRef.current?.focus({preventScroll:true})}}/>}
      {contextMenu && <CanvasContextMenu position={contextMenu} bounds={surfaceSize} onClose={closeContextMenu} onDismiss={()=>setContextMenu(null)} onUpload={()=>{const point=contextMenu.point;closeContextMenu();pickFile(null,point)}} onCreate={type=>{const point=contextMenu.point;closeContextMenu();addNode(type,point)}} templatesDisabled={busy||ioCount>0||!!conflict} onOpenTemplates={()=>{const point=contextMenu.point;closeContextMenu();openApplyTemplates(point)}} canPaste={hasClipboard&&!ioCount&&!busy&&!conflict} onPaste={()=>{const point=contextMenu.point;closeContextMenu();pasteSelection(point)}} organizeDisabled={!doc.nodes.length||busy||ioCount>0||generationCount>0||!!conflict} onOrganize={()=>{closeContextMenu();organize()}} fitDisabled={!doc.nodes.length} onFit={()=>{closeContextMenu();fit()}}/>}
      {loading ? (showCanvasLoading ? <div className="cv-empty">正在载入画布…</div> : null) : !doc.nodes.length && <div className="cv-empty">
        <EmptyCanvasFlowArt />
        {isMobile&&<div className="cv-mobile-empty-intro">
          <h2>添加第一个节点</h2>
          <p>选择生成类型，填写提示词或添加参考素材。</p>
        </div>}
        <div className="cv-empty-actions" onPointerDown={e => e.stopPropagation()}><button className="btn btn-primary" onClick={() => addNode('image')}><Image size={16} />图像生成</button><button onClick={() => addNode('video')}><Film size={16} />视频生成</button><button onClick={() => addNode('audio')}><Music size={16} />音频生成</button></div></div>}
      {fileDragging && <CanvasFileDropOverlay />}
      {uploadProgress && (
        <div
          className="cv-upload-progress"
          role="status"
          aria-live="polite"
          data-testid="canvas-upload-progress"
          data-phase={uploadProgress.phase}
        >
          <div className="cv-upload-progress-head">
            <Upload size={14} className="cv-upload-progress-icon" aria-hidden="true" />
            <span className="cv-upload-progress-text" title={uploadProgress.fileName}>
              {uploadProgress.phase === 'saving'
                ? '正在写入画布…'
                : uploadProgress.phase === 'processing'
                  ? `正在处理${uploadProgress.totalFiles > 1 ? ` (${uploadProgress.currentIndex}/${uploadProgress.totalFiles})` : ''} ${uploadProgress.fileName}…`
                  : `正在上传${uploadProgress.totalFiles > 1 ? ` (${uploadProgress.currentIndex}/${uploadProgress.totalFiles})` : ''} ${uploadProgress.fileName}`}
            </span>
            <span className="cv-upload-progress-pct" data-testid="canvas-upload-progress-pct">
              {uploadProgress.phase === 'saving'
                ? '100%'
                : uploadProgress.overallPercent !== null
                  ? `${uploadProgress.overallPercent}%`
                  : '上传中'}
            </span>
          </div>
          <div className="cv-upload-progress-track" aria-hidden="true">
            <div
              className={`cv-upload-progress-bar ${uploadProgress.phase !== 'uploading' ? 'is-processing' : ''}`}
              style={{ width: `${uploadProgress.overallPercent ?? 100}%` }}
            />
          </div>
          {uploadProgress.totalBytes > 0 && uploadProgress.phase === 'uploading' && (
            <div className="cv-upload-progress-meta">
              {formatUploadBytes(uploadProgress.loadedBytes)} / {formatUploadBytes(uploadProgress.totalBytes)}
            </div>
          )}
        </div>
      )}
      {portDrag && <div className="cv-connection-note" role="status">{dropAnnouncement ? `${dropAnnouncement} · ` : ''}松开到目标节点上建立连接 · 松在空白处或按 Esc 取消</div>}{connection && !portDrag && <div className="cv-connection-note" onPointerDown={e => e.stopPropagation()}>点击目标节点建立连接<button onClick={() => setConnection(null)}>取消</button></div>}
      {selectedEdge && <div className="cv-connection-note" onPointerDown={e => e.stopPropagation()}><button onClick={() => deleteEdge(selectedEdge)}><Trash2 size={13} />移除连接</button></div>}
      {isTablet && <CanvasTabletDock tool={tool} onTool={setTool} onAdd={type=>addNodeFromBar(type)} zoom={view.zoom} canUndo={canUndoCanvas} canRedo={canRedoCanvas} undoDescription={undoDescription} redoDescription={redoDescription} onUndo={()=>{travelHistory();rootRef.current?.focus()}} onRedo={()=>{travelHistory(true);rootRef.current?.focus()}} onFit={fit} fitDisabled={!doc.nodes.length} onZoomIn={()=>stepZoom(1.2)} onZoomOut={()=>stepZoom(1/1.2)} onOrganize={organize} organizeDisabled={!doc.nodes.length||busy||ioCount>0||generationCount>0||!!conflict} minimapOpen={minimapOpen} onToggleMinimap={value=>{setMinimapOpen(value);writeMinimapPreference(value)}} onTemplates={()=>openApplyTemplates(null)} templatesDisabled={busy||ioCount>0||!!conflict} onImport={()=>pickFile()} onShortcuts={()=>setShortcutsOpen(true)} minimap={<CanvasMinimap nodes={doc.nodes} groups={doc.groups||[]} view={view} surface={surfaceSize} selectedIds={interaction.selectedIds} onViewChange={next=>{stopViewAnimation();edit(current=>({...current,viewport:{...current.viewport,x:next.x,y:next.y}}),{history:false})}} onFit={fit}/>}/>}
      {isDesktop && <div className="cv-bottom-dock">
        <CanvasViewportTools zoom={view.zoom} onZoomIn={()=>stepZoom(1.2)} onZoomOut={()=>stepZoom(1/1.2)} onZoomTo={zoomTo} onFit={fit} onFitSelection={fitSelection} hasSelection={interaction.selectedIds.length>0} onOrganize={organize} organizeDisabled={!doc.nodes.length||busy||ioCount>0||generationCount>0||!!conflict} canUndo={canUndoCanvas} canRedo={canRedoCanvas} undoDescription={undoDescription} redoDescription={redoDescription} onUndo={()=>{travelHistory();rootRef.current?.focus()}} onRedo={()=>{travelHistory(true);rootRef.current?.focus()}} onShortcuts={()=>setShortcutsOpen(true)} minimapOpen={minimapOpen} onToggleMinimap={value=>{setMinimapOpen(value);writeMinimapPreference(value)}}><CanvasMinimap nodes={doc.nodes} groups={doc.groups||[]} view={view} surface={surfaceSize} selectedIds={interaction.selectedIds} onViewChange={next=>{stopViewAnimation();edit(current=>({...current,viewport:{...current.viewport,x:next.x,y:next.y}}),{history:false})}} onFit={fit}/></CanvasViewportTools>
        <div className="cv-tools" onPointerDown={e => e.stopPropagation()}><button title="选择节点" aria-label="选择工具" aria-pressed={tool === 'select'} onClick={() => setTool('select')}><MousePointer2 size={18} /></button><button title="平移画布（空格拖动）" aria-label="平移工具" aria-pressed={tool === 'pan'} onClick={() => setTool('pan')}><Hand size={18} /></button><hr />{[['image',Image],['video',Film],['audio',Music]].map(([type, Icon]) => <button key={type} draggable onDragStart={event => { event.dataTransfer.setData("application/x-ink-node", type); event.dataTransfer.effectAllowed = "copy" }} title={`添加${labels[type]}节点（可拖入画布；选中一个有结果的节点时放在其右侧并接为参考 1，不自动生成）`} aria-label={`添加${labels[type]}节点`} onClick={() => addNodeFromBar(type)}><Icon size={18} /></button>)}<hr /><button title="从模板添加节点组" aria-label="从模板添加" disabled={busy||ioCount>0||!!conflict} onClick={() => openApplyTemplates(null)}><Layers size={18} /></button><button title="导入素材" aria-label="导入素材" onClick={() => pickFile()}><Upload size={18} /></button></div>
      </div>}
      {isDesktop && <span className="cv-hint">空格 + 拖动平移 · 滚轮缩放 · 连线不会自动生成</span>}
      <TaskDoneNotices notices={doneNotices.filter(notice=>notice.workflowId===workflow?.id)} ask={askSystem&&shouldAskSystem({setting:systemSetting,permission})} onLocate={locateNotice} onDismiss={key=>setDoneNotices(current=>current.filter(item=>item.key!==key))} onEnable={enableSystem} onDecline={declineSystem}/>
      {!error&&alertDismissed!==`${pollWarning?.count||0}|${statusAnomalies?.nodes?.size||0}`&&((pollWarning&&pollWarning.workflowId===workflow?.id)||(statusAnomalies&&statusAnomalies.workflowId===workflow?.id))&&<div className="cv-alert cv-alert-stack" role="status" onPointerDown={e=>e.stopPropagation()}>{pollWarning&&pollWarning.workflowId===workflow?.id&&<span>{pollWarning.count} 个任务暂时无法更新，正在重试；其他任务继续更新。</span>}{statusAnomalies&&statusAnomalies.workflowId===workflow?.id&&<span data-testid="task-status-anomaly">{INVALID_STATUS_LABEL}：{statusAnomalies.nodes.size} 个任务返回未知状态（{[...new Set(statusAnomalies.nodes.values())].join('、').slice(0,60)}），已保留原状态，其他任务照常更新。</span>}<button aria-label="关闭提示" title="关闭提示" onClick={()=>{setAlertDismissed(`${pollWarning?.count||0}|${statusAnomalies?.nodes?.size||0}`);requestAnimationFrame(focusSelection)}}><X size={13} /></button></div>}
    {!error&&overlapCount>0&&<div className="cv-overlap-notice" role="status" data-testid="overlap-notice" onPointerDown={e=>e.stopPropagation()}><span>{overlapCount} 个节点因按画面比例显示而相互重叠，可使用「整理画布」（可撤销）；不会自动移动节点。</span><span><button className="btn" onClick={organize} disabled={busy||ioCount>0||generationCount>0||!!conflict}>整理画布</button><button aria-label="关闭提示" title="关闭提示" onClick={()=>{setOverlapCount(0);requestAnimationFrame(focusSelection)}}><X size={13} /></button></span></div>}
    {error && <div className="cv-alert" role="alert" onPointerDown={e => e.stopPropagation()}><span>{error}</span><button aria-label="关闭提示" title="关闭提示" onClick={() => { setError(''); requestAnimationFrame(focusSelection) }}><X size={13} /></button></div>}
    </div>
    {isMobile && mobileView === 'canvas' && !mobileSheetOpen && !selectedGenerationNode && (selectedNode || selectionNodes.length > 1 || panelGroup) && (
      <div ref={mobileBottomRef} className="cv-mobile-selected-bar" data-testid="mobile-canvas-selected-bar" role="region" aria-label="当前选中节点操作" onPointerDown={e => e.stopPropagation()}>
        <div className="cv-mobile-selected-head">
          {selectedNode && !panelGroup && selectionNodes.length === 1 && (
            <span className="cv-mobile-selected-thumb" aria-hidden="true">
              {selectedHasLiveMedia && selectedKind === 'image' ? (
                <img src={selectedNode.asset.url} alt="" draggable={false} />
              ) : selectedHasLiveMedia && selectedKind === 'video' ? (
                <video src={selectedNode.asset.url} muted preload="metadata" playsInline />
              ) : selectedKind === 'video' ? (
                <Film size={16} />
              ) : selectedKind === 'audio' ? (
                <Music size={16} />
              ) : selectedKind === 'text' ? (
                <FileText size={16} />
              ) : (
                <Image size={16} />
              )}
            </span>
          )}
          <div className="cv-mobile-selected-meta" onClick={() => setMobileSheetOpen(true)}>
            <span className="cv-mobile-selected-title">
              {panelGroup ? panelGroup.title : selectionNodes.length > 1 ? `已选 ${selectionNodes.length} 个节点` : (selectedNode?.title || '节点')}
            </span>
            <span className="cv-mobile-selected-sub">
              {panelGroup ? `节点组 · ${panelGroup.nodeIds.length} 个成员 · 手机上只读` : selectionNodes.length > 1 ? '多选在手机上只读，运行所选请到平板或电脑' : selectedStatusSummary}
            </span>
          </div>
        </div>
        <div className="cv-mobile-selected-actions">
          {selectedNode && !panelGroup && selectionNodes.length === 1 ? (
            <>
              <button type="button" className="btn btn-secondary btn-sm" data-testid="mobile-selected-preview-btn" disabled={!selectedHasLiveMedia} onClick={() => openPreview(selectedNode.id)}>
                <Eye size={14} aria-hidden="true" />
                预览
              </button>
              <button type="button" className="btn btn-secondary btn-sm" data-testid="mobile-selected-edit-btn" onClick={() => setMobileSheetOpen(true)}>
                <SlidersHorizontal size={14} aria-hidden="true" />
                {selectedNode.type === 'asset' ? '素材详情' : '编辑'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm cv-mobile-selected-more" aria-label="更多节点操作" onClick={event => openNodeMenu(selectedNode.id, event)}>
                <MoreHorizontal size={16} aria-hidden="true" />
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-secondary btn-sm" data-testid="mobile-selected-edit-btn" onClick={() => setMobileSheetOpen(true)}>
              <Eye size={14} aria-hidden="true" />
              查看详情
            </button>
          )}
        </div>
      </div>
    )}
    {isMobile && mobileView === 'canvas' && !mobileSheetOpen && selectedGenerationNode && (
      <CanvasMobileEditCard
        ref={mobileBottomRef}
        node={selectedNode}
        statusText={selectedStatusSummary}
        referenceText={selectedAssets.length ? `${selectedAssets.length} 个参考` : '无参考'}
        chips={mobileEditChips(selectedNode, { gen: selectedGen, provider: selectedNodeProvider })}
        estimate={selectedEstimate}
        disabledReason={mobileGenerateDisabledReason}
        taskBusy={selectedTaskBusy}
        hasMedia={selectedHasLiveMedia}
        addReferenceDisabled={ioCount > 0 || busy}
        onGenerate={() => requestGenerate(selectedNode.id)}
        onAddReference={() => setMobileRefTarget(selectedNode.id)}
        onAllParams={openMobileSheet}
        onMore={event => openNodeMenu(selectedNode.id, event)}
        onPreview={() => openPreview(selectedNode.id)}
        onClose={() => { setSelectedEdge(null); setSelected(null) }}
      >
        <div ref={mobilePromptHostRef} className="cv-mobile-edit-prompt-host">
          <PromptMentionTextarea
            wrapperClassName="cv-prompt-mention"
            menuClassName="cv-mention-menu"
            className="cv-mobile-prompt-textarea cv-mobile-edit-textarea"
            data-testid="mobile-edit-prompt"
            aria-label={`${selectedNode.title}的提示词`}
            value={selectedNode.text || ''}
            mentionItems={promptEditor.mentionItems}
            referenceTokenState={referenceTokenState(selectedNode, selectedAssets)}
            placeholder={promptPlaceholder(selectedNode.type)}
            filterMentionItems={mobileCharacterFilter}
            isCharactersOnlyMention={isMobileCharactersOnly}
            onBlur={() => { mobileCharacterAtRef.current = null }}
            onKeyDown={event => { if (event.key === '@') mobileCharacterAtRef.current = null }}
            onValueChange={text => { promptEditor?.setMentionError?.(''); patchNode(selectedNode.id, { text }) }}
            onMentionSelect={promptEditor.onMentionSelect}
          />
        </div>
      </CanvasMobileEditCard>
    )}
    {isMobile && (
      <div className="cv-mobile-fabs" data-testid="mobile-canvas-fabs" style={{ bottom: `calc(${mobileView === 'canvas' && !mobileSheetOpen && (selectedNode || selectionNodes.length > 1 || panelGroup) ? mobileCardHeight : 0}px + 12px + var(--safe-bottom, 0px))` }} onPointerDown={e => e.stopPropagation()}>
        {mobileView === 'canvas' && doc.nodes.length > 0 && (
          <div className="cv-mobile-fab-cluster">
            <span className="cv-mobile-zoom-tag" data-testid="mobile-canvas-zoom" aria-live="off">{Math.round((view.zoom || 1) * 100)}%</span>
            <button type="button" className="cv-mobile-fab" data-testid="mobile-canvas-fit-btn" aria-label="适应画面" title="适应画面：显示全部节点" onClick={fit}>
              <Maximize2 size={17} aria-hidden="true" />
            </button>
          </div>
        )}
        <button type="button" className="cv-mobile-fab is-primary" data-testid="mobile-canvas-add-btn" aria-label="添加节点或素材" disabled={loading || busy} onClick={() => setMobileAddOpen(true)}>
          <Plus size={22} aria-hidden="true" />
        </button>
      </div>
    )}
    {isMobile && mobileView === 'list' && (
      <CanvasMobileNodeList
        nodes={doc.nodes}
        shotNumbers={numberByNode}
        selectedIds={interaction.selectedIds}
        isUnknownResult={isUnknownResult}
        isDeleted={asset => isMediaAsset(asset) && isDeletedMedia(asset.id)}
        isTrashed={asset => isMediaAsset(asset) && isTrashedMedia(asset.id)}
        disabled={loading || busy || ioCount > 0}
        onOpenNode={id => {
          setFocusedGroup(null)
          setSelectedEdge(null)
          interaction.selectSingle(id)
          setMobileSheetOpen(true)
        }}
        onLocateNode={id => {
          setMobileSheetOpen(false)
          setMobileView('canvas')
          requestAnimationFrame(() => locateNode(id))
        }}
        onPreviewNode={id => openPreview(id)}
        onAddNode={async type => {
          const created = await addNodeFromBar(type)
          if (created) setMobileSheetOpen(true)
        }}
      />
    )}
    </div>
    {isDesktop && <CanvasPropertiesPanel prefs={panelPrefs} maxWidth={rightPanelMaxWidth} content={panelContent} onFocusCanvas={focusSelection}/>}
    {isTablet && tabletPropsOpen && (
      <div className="cv-tablet-props-drawer" data-testid="tablet-canvas-props-drawer" onPointerDown={e => e.stopPropagation()}>
        <CanvasPropertiesPanel
          prefs={{ ...panelPrefs, collapsed: false, width: 320, setCollapsed: () => setTabletPropsOpen(false) }}
          maxWidth={320}
          content={panelContent}
          onFocusCanvas={() => { setTabletPropsOpen(false); focusSelection() }}
        />
      </div>
    )}
    </div>
    {isMobile && (
      <BottomSheet
        open={mobileSheetOpen && !modalOverlayOpen}
        onClose={closeMobileSheet}
        title={panelGroup ? panelGroup.title : selectionNodes.length > 1 ? `已选 ${selectionNodes.length} 个节点` : (selectedNode?.title || panelContent.label || '节点编辑')}
        subtitle={selectedNode && !panelGroup && selectionNodes.length === 1 ? selectedStatusSummary : ''}
        height="tall"
        testId="mobile-canvas-sheet"
        className="canvas-studio cv-mobile-sheet"
        headerExtra={selectedNode && !panelGroup && selectionNodes.length === 1 ? (
          <>
            {mobileView === 'list' && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { closeMobileSheet(); setMobileView('canvas'); requestAnimationFrame(() => locateNode(selectedNode.id)) }}>
                <Crosshair size={14} aria-hidden="true" />
                定位
              </button>
            )}
            {selectedHasLiveMedia && (
              <button type="button" className="btn btn-ghost btn-sm" aria-label="预览结果" onClick={() => openPreview(selectedNode.id)}>
                <Eye size={14} aria-hidden="true" />
                预览
              </button>
            )}
          </>
        ) : null}
        footer={selectedGenerationNode ? (
          <div className="cv-properties-footer cv-mobile-sheet-footer-inner">
            <MobileCanvasGenerateFooter
              node={selectedNode}
              estimate={selectedEstimate}
              disabledReason={mobileGenerateDisabledReason}
              onGenerate={() => requestGenerate(selectedNode.id)}
            />
          </div>
        ) : panelContent.footer ? (
          <div className="cv-properties-footer cv-mobile-sheet-footer-inner">{panelContent.footer}</div>
        ) : null}
      >
        <div className="cv-mobile-props-scope cv-properties" data-panel-node-id={panelContent.nodeId || undefined} data-panel-kind={panelContent.kind}>
          {selectedGenerationNode && (
            <div ref={mobilePromptHostRef} className="cv-mobile-prompt-section" data-testid="mobile-prompt-section">
              {(selectedHasLiveMedia || selectedVersionCount > 1) && (
                <div className="cv-mobile-review-strip">
                  {selectedHasLiveMedia && (
                    <button type="button" className="cv-mobile-review-thumb" aria-label={`预览 ${selectedNode.title}`} onClick={() => openPreview(selectedNode.id)}>
                      {selectedKind === 'image' ? (
                        <img src={selectedNode.asset.url} alt="" draggable={false} />
                      ) : selectedKind === 'video' ? (
                        <video src={selectedNode.asset.url} muted preload="metadata" playsInline />
                      ) : (
                        <Music size={20} aria-hidden="true" />
                      )}
                    </button>
                  )}
                  <div className="cv-mobile-review-actions">
                    <button
                      type="button"
                      className={`btn btn-sm ${selectedNode.finalized === true ? 'is-finalized' : 'btn-secondary'}`}
                      aria-pressed={selectedNode.finalized === true}
                      onClick={() => toggleNodeFinalized(selectedNode.id)}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      {selectedNode.finalized === true ? '已定稿' : '标为定稿'}
                    </button>
                    {selectedVersionCount > 1 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        data-testid="mobile-sheet-versions-btn"
                        onClick={() => openNodeHistory(selectedNode.id, 'node')}
                      >
                        <History size={14} aria-hidden="true" />
                        历史版本 ({selectedVersionCount})
                      </button>
                    )}
                  </div>
                </div>
              )}
              <label className="cv-mobile-field-row">
                <span className="cv-mobile-field-label">节点名称</span>
                <input
                  type="text"
                  className="cv-mobile-title-input"
                  aria-label="节点名称"
                  value={selectedNode.title || ''}
                  onChange={event => nodePatch(selectedNode.id, { title: event.target.value })}
                />
              </label>
              <div className="cv-mobile-field-row">
                <span className="cv-mobile-field-label">
                  <span>提示词</span>
                  <span>{selectedAssets.length ? `已接入 ${selectedAssets.length} 个参考` : '支持 @ 引用素材与角色卡'}</span>
                </span>
                <PromptMentionTextarea
                  wrapperClassName="cv-prompt-mention"
                  menuClassName="cv-mention-menu"
                  className="cv-mobile-prompt-textarea"
                  data-testid="mobile-prompt-textarea"
                  aria-label={`${selectedNode.title}的提示词`}
                  value={selectedNode.text || ''}
                  mentionItems={promptEditor.mentionItems}
                  referenceTokenState={referenceTokenState(selectedNode, selectedAssets)}
                  placeholder={promptPlaceholder(selectedNode.type)}
                  filterMentionItems={mobileCharacterFilter}
                  isCharactersOnlyMention={isMobileCharactersOnly}
                  onBlur={() => { mobileCharacterAtRef.current = null }}
                  onKeyDown={event => { if (event.key === '@') mobileCharacterAtRef.current = null }}
                  onValueChange={text => { promptEditor?.setMentionError?.(''); patchNode(selectedNode.id, { text }) }}
                  onMentionSelect={promptEditor.onMentionSelect}
                />
              </div>
              <div className="cv-mobile-prompt-quickbar">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  data-testid="mobile-prompt-add-ref-btn"
                  disabled={ioCount > 0}
                  onClick={() => { closeMobileSheet(); setMobileRefTarget(selectedNode.id) }}
                >
                  <ImagePlus size={14} aria-hidden="true" />
                  添加参考
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={ioCount > 0}
                  onClick={() => pickFile(selectedNode.id)}
                >
                  <Upload size={14} aria-hidden="true" />
                  上传参考
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  data-testid="mobile-prompt-character-btn"
                  disabled={!!promptEditor.characterBusy}
                  onMouseDown={event => event.preventDefault()}
                  onClick={triggerMobileMentionCharacter}
                >
                  <AtSign size={14} aria-hidden="true" />
                  角色卡
                </button>
              </div>
              {promptEditor?.characterBusy && (
                <div className="cv-reference-note" role="status" data-testid="character-busy">
                  正在导入角色卡“{promptEditor.characterBusy}”的参考素材…
                </div>
              )}
              {promptEditor?.notices?.map(notice => (
                <div key={notice.id} className="cv-stale-notice" role="status" data-testid="character-notice" data-status={notice.status}>
                  <span>{notice.text}</span>
                  {notice.status === 'updated' ? (
                    <button type="button" disabled={!!promptEditor.characterBusy} onClick={() => promptEditor.syncCharacter(notice.id)}>同步角色卡</button>
                  ) : (
                    <button type="button" onClick={() => promptEditor.dismissCharacter(notice.id)}>不再提示</button>
                  )}
                </div>
              ))}
              {promptEditor?.libraryUnknown && (
                <div className="cv-reference-note" role="status">无法读取角色卡库，暂不能检查角色卡是否已更新</div>
              )}
              {selectedMobilePromptIssue && (
                <div id={`cv-prompt-issue-${selectedNode.id}`} className="cv-reference-warning" role="alert">{selectedMobilePromptIssue}</div>
              )}
              {selectedMobileMentionRebind && (
                <div className="cv-reference-note" role="status" data-testid="mention-rebind-note">{selectedMobileMentionRebind}（按参考顺序解释，可撤销或重新 @ 选择）</div>
              )}
            </div>
          )}
          {selectedNode && selectedNode.type === 'asset' && !panelGroup && selectionNodes.length === 1 && (
            <div className="cv-mobile-prompt-section">
              {(selectedHasLiveMedia || selectedVersionCount > 1) && (
                <div className="cv-mobile-review-strip">
                  {selectedHasLiveMedia && (
                    <button type="button" className="cv-mobile-review-thumb" aria-label={`预览 ${selectedNode.title}`} onClick={() => openPreview(selectedNode.id)}>
                      {selectedKind === 'image' ? (
                        <img src={selectedNode.asset.url} alt="" draggable={false} />
                      ) : selectedKind === 'video' ? (
                        <video src={selectedNode.asset.url} muted preload="metadata" playsInline />
                      ) : (
                        <Music size={20} aria-hidden="true" />
                      )}
                    </button>
                  )}
                  <div className="cv-mobile-review-actions">
                    <button
                      type="button"
                      className={`btn btn-sm ${selectedNode.finalized === true ? 'is-finalized' : 'btn-secondary'}`}
                      aria-pressed={selectedNode.finalized === true}
                      onClick={() => toggleNodeFinalized(selectedNode.id)}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      {selectedNode.finalized === true ? '已定稿' : '标为定稿'}
                    </button>
                    {selectedVersionCount > 1 && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openNodeHistory(selectedNode.id, 'node')}>
                        <History size={14} aria-hidden="true" />
                        历史版本 ({selectedVersionCount})
                      </button>
                    )}
                  </div>
                </div>
              )}
              <label className="cv-mobile-field-row">
                <span className="cv-mobile-field-label">素材名称</span>
                <input
                  type="text"
                  className="cv-mobile-title-input"
                  aria-label="素材名称"
                  value={selectedNode.title || ''}
                  onChange={event => nodePatch(selectedNode.id, { title: event.target.value })}
                />
              </label>
            </div>
          )}
          {selectedNode && selectedNode.type === 'text' && !panelGroup && selectionNodes.length === 1 && (
            <div className="cv-mobile-prompt-section">
              <label className="cv-mobile-field-row">
                <span className="cv-mobile-field-label">文本内容</span>
                <textarea
                  className="cv-mobile-prompt-textarea"
                  aria-label={`${selectedNode.title}的文本`}
                  value={selectedNode.text || ''}
                  placeholder={promptPlaceholder('text')}
                  onChange={event => patchNode(selectedNode.id, { text: event.target.value })}
                />
              </label>
            </div>
          )}
          {selectedGenerationNode ? (
            <MobileCanvasGenerationBody
              node={selectedNode}
              provider={selectedNodeProvider}
              providerOptions={capabilities[selectedNode.type] || []}
              gen={selectedGen}
              inputAssets={selectedAssets}
              resultUnknown={isUnknownResult(selectedNode)}
              errorMessage={error}
              subtitleMeta={selectedHasAudioSubtitle ? selectedAudioSubtitleMeta : null}
              onDownloadSubtitle={selectedHasAudioSubtitle ? () => downloadAudioSubtitle(selectedAudioSubtitleMeta) : null}
              onChange={patch => nodePatch(selectedNode.id, patch)}
              onGenerate={() => requestGenerate(selectedNode.id)}
              onCancelTask={cancelNodeTask}
              cancellingTaskIds={cancellingTasks}
              groupRunActive={Boolean(groupRun.owningRun(selectedNode.id))}
              onOrganizeGroup={selectedNode.type === 'video' && selectedNode.params?.video_mode === 'keyframe' && !doc.groups?.some(group => group.keyframeNodeId === selectedNode.id) ? () => organizeKeyframes(selectedNode.id) : null}
              onClearReferences={() => clearReferences(selectedNode.id)}
              onRemoveReference={asset => removeReference(selectedNode.id, asset)}
              onPreviewReference={openReferencePreview}
              portWarnings={portMap.get(selectedNode.id)?.warnings || []}
              overLimitCount={portMap.get(selectedNode.id)?.derived.overLimitCount || 0}
              onRemoveOverLimit={() => removeOverLimit(selectedNode.id)}
              onReorderReferences={order => {
                try {
                  const before = docRef.current.nodes.find(n => n.id === selectedNode.id)?.text
                  edit(current => reorderNodeReferences(current, selectedNode.id, order), { description: '调整参考素材顺序并同步提及' })
                  if (docRef.current.nodes.find(n => n.id === selectedNode.id)?.text !== before) {
                    notify?.(`已同步更新提示词中的引用（${canvasModifier()}+Z 可撤销）`, 'success')
                  }
                } catch (err) {
                  showError(err)
                }
              }}
              onAddReference={() => { closeMobileSheet(); setMobileRefTarget(selectedNode.id) }}
              onUpload={() => pickFile(selectedNode.id)}
              onLinkTask={taskId => linkTask(selectedNode.id, taskId)}
              onOpenTask={task => openTaskCenter(task, selectedNode.type)}
              onDismissStale={() => edit(current => clearStale(current, selectedNode.id), { description: '清除“上游已更新”标记' })}
              focusSection={mobileFocusSection}
            />
          ) : (
            <div className="cv-properties-body">{panelContent.body}</div>
          )}
        </div>
      </BottomSheet>
    )}
    {isMobile && (
      <BottomSheet
        open={mobileProjectsOpen && !modalOverlayOpen}
        onClose={() => setMobileProjectsOpen(false)}
        title="项目与画布"
        subtitle={projects.find(item => String(item.id) === String(projectId))?.title || ''}
        height="tall"
        testId="mobile-canvas-projects-sheet"
        className="canvas-studio cv-mobile-sheet"
        bodyClassName="cv-mobile-panel-body"
      >
        <CanvasProjectPanel
          shots={doc.shots}
          edges={doc.edges}
          groups={doc.groups || []}
          onLocateGroup={group => { setMobileProjectsOpen(false); setMobileView('canvas'); requestAnimationFrame(() => locateGroup(group)) }}
          onRenameGroup={renameGroup}
          onUngroup={ungroup}
          navigationError={error}
          projects={projects}
          projectId={projectId}
          workflows={workflows}
          workflow={workflow}
          nodes={doc.nodes}
          selected={selected}
          selectedIds={interaction.selectedIds}
          disabled={loading || busy || ioCount > 0 || generationCount > 0}
          onProject={chooseProject}
          onWorkflow={async id => { const ok = await chooseWorkflow(id); if (ok) setMobileProjectsOpen(false) }}
          onNewProject={requestNewProject}
          onNewWorkflow={async () => { setMobileProjectsOpen(false); await newWorkflow({ focusTitle: false }) }}
          onDuplicateWorkflow={duplicateWorkflow}
          onRenameProject={() => { setError(''); setRenameMode('rename'); setRenameDraft(projects.find(item => String(item.id) === String(projectId))?.title || '') }}
          onRenameProjectDirect={renameSidebarProject}
          onRenameWorkflow={renameSidebarWorkflow}
          onLibrary={() => { setMobileProjectsOpen(false); openLibrary('__browse__') }}
          onCharacters={() => { setMobileProjectsOpen(false); openLibrary('__browse__', 'characters') }}
          onLocate={id => { setMobileProjectsOpen(false); setMobileView('canvas'); requestAnimationFrame(() => locateNode(id)) }}
          onSelect={id => { setMobileProjectsOpen(false); setMobileView('canvas'); requestAnimationFrame(() => locateNode(id)) }}
          onCopy={copyNode}
          onDelete={deleteNode}
          onRating={(id, rating) => patchNode(id, { rating })}
          onToggleFinalized={toggleNodeFinalized}
          onAddAssets={addProjectAssets}
          ioBusy={ioCount > 0}
          onRenameNode={node => { setSelected(node.id); setSidebarRename({ id: node.id, title: node.title }) }}
          onDeleteProject={() => setDeletion({ kind: 'project', id: projectId, title: projects.find(p => p.id === projectId)?.title || '当前项目' })}
          onBulkDeleteProjects={handleBulkDeleteProjects}
          onDeleteWorkflow={(target = workflow) => target && setDeletion({ kind: 'workflow', id: target.id, title: String(target.id) === String(workflow?.id) ? title : target.title })}
          onPendingDeletions={() => save().then(() => setPendingDeletions(true)).catch(showError)}
          assetRefresh={assetRefresh}
          mediaRefresh={mediaRefresh}
          referenceTarget={interaction.selectedIds.length === 1 && ['image', 'video', 'audio'].includes(selectedNode?.type) ? { id: selectedNode.id, title: selectedNode.title } : null}
          onAddReference={(assets, kinds) => { const target = interaction.selectedIds.length === 1 ? interaction.selectedIds[0] : null; if (!target) throw new Error('请先选择一个生成节点'); return addProjectReferences(assets, kinds, target) }}
          revealMedia={revealMedia}
          uploadFolder={uploadFolder}
          onUploadFolder={setUploadFolder}
        />
      </BottomSheet>
    )}
    {isMobile && (
      <BottomSheet
        open={mobileAddOpen && !modalOverlayOpen}
        onClose={() => setMobileAddOpen(false)}
        title="添加节点或素材"
        height="auto"
        testId="mobile-canvas-add-sheet"
        className="canvas-studio cv-mobile-sheet"
      >
        {mobileChainSource && (
          <p className="cv-mobile-ref-note" data-testid="mobile-add-chain-note">已选中「{mobileChainSource.title}」：新生成节点放在它右侧并自动连到参考 1，不会自动运行。</p>
        )}
        <div className="cv-mobile-action-grid">
          <button type="button" className="cv-mobile-action-tile is-kind-image" disabled={busy || ioCount > 0} onClick={async () => { setMobileAddOpen(false); const created = await addNodeFromBar('image'); if (created && mobileView === 'list') setMobileSheetOpen(true) }}>
            <span className="cv-mobile-action-tile-icon" aria-hidden="true"><Image size={18} /></span>
            <strong>图像生成</strong>
            <small>文生图 / 图生图</small>
          </button>
          <button type="button" className="cv-mobile-action-tile is-kind-video" disabled={busy || ioCount > 0} onClick={async () => { setMobileAddOpen(false); const created = await addNodeFromBar('video'); if (created && mobileView === 'list') setMobileSheetOpen(true) }}>
            <span className="cv-mobile-action-tile-icon" aria-hidden="true"><Film size={18} /></span>
            <strong>视频生成</strong>
            <small>全能参考 / 首尾帧</small>
          </button>
          <button type="button" className="cv-mobile-action-tile is-kind-audio" disabled={busy || ioCount > 0} onClick={async () => { setMobileAddOpen(false); const created = await addNodeFromBar('audio'); if (created && mobileView === 'list') setMobileSheetOpen(true) }}>
            <span className="cv-mobile-action-tile-icon" aria-hidden="true"><Music size={18} /></span>
            <strong>音频生成</strong>
            <small>语音 / 音效配乐</small>
          </button>
          <button type="button" className="cv-mobile-action-tile" disabled={busy || ioCount > 0} onClick={() => { setMobileAddOpen(false); pickFile() }}>
            <span className="cv-mobile-action-tile-icon" aria-hidden="true"><Upload size={18} /></span>
            <strong>导入本地/相册</strong>
            <small>图片、视频或音频</small>
          </button>
        </div>
        <hr className="cv-mobile-action-sep" />
        <div className="cv-mobile-action-list">
          <button type="button" className="cv-mobile-action-row" disabled={busy || ioCount > 0} onClick={() => { setMobileAddOpen(false); openLibrary('__browse__') }}>
            <Images size={16} aria-hidden="true" />
            <span>从本地素材库添加</span>
          </button>
          <button type="button" className="cv-mobile-action-row" disabled={busy || ioCount > 0 || !!conflict} onClick={() => { setMobileAddOpen(false); openApplyTemplates(null) }}>
            <Layers size={16} aria-hidden="true" />
            <span>从结构模板添加节点组</span>
          </button>
          <button type="button" className="cv-mobile-action-row" disabled={busy || ioCount > 0} onClick={() => { setMobileAddOpen(false); openLibrary('__browse__', 'characters') }}>
            <Users size={16} aria-hidden="true" />
            <span>打开角色卡库</span>
          </button>
        </div>
      </BottomSheet>
    )}
    {isMobile && (
      <CanvasMobileReferenceSheet
        open={!!mobileRefNode && !modalOverlayOpen}
        target={mobileRefNode}
        candidates={mobileRefCandidates}
        referenceCount={mobileRefNode ? (inputMap.get(mobileRefNode.id)?.assets || []).length : 0}
        keyframe={mobileRefNode?.type === 'video' && mobileRefNode.params?.video_mode === 'keyframe'}
        disabled={ioCount > 0 || busy || !!conflict}
        onClose={() => setMobileRefTarget(null)}
        onPickNode={sourceId => {
          const targetId = mobileRefNode?.id, source = docRef.current.nodes.find(node => node.id === sourceId)
          if (!targetId || !source) return
          if (!connectNodes(sourceId, targetId)) return
          setMobileRefTarget(null)
          const order = resolveNodeInputs(docRef.current.nodes.find(node => node.id === targetId), docRef.current.nodes, docRef.current.edges).assets.findIndex(asset => asset.id === source.asset?.id) + 1
          notify?.(`已接入「${source.title}」为参考${order > 0 ? ` ${order}` : ''}（不会自动生成）`, 'success')
        }}
        onLibrary={() => { const id = mobileRefNode?.id; setMobileRefTarget(null); if (id && !ioRef.current) openLibrary(id) }}
        onUpload={() => { const id = mobileRefNode?.id; setMobileRefTarget(null); if (id) pickFile(id) }}
      />
    )}
    {isMobile && (
      <BottomSheet
        open={mobileMoreOpen && !modalOverlayOpen}
        onClose={() => setMobileMoreOpen(false)}
        title="画布工具与操作"
        subtitle={saveState}
        height="auto"
        testId="mobile-canvas-more-sheet"
        className="canvas-studio cv-mobile-sheet"
      >
        <div className="cv-mobile-action-list">
          <button type="button" className="cv-mobile-action-row" disabled={loading} onClick={() => { setMobileMoreOpen(false); setSequencePreviewOpen(true) }}>
            <Clapperboard size={16} aria-hidden="true" />
            <span>连播预览</span>
          </button>
          <button type="button" className="cv-mobile-action-row" disabled={loading} onClick={() => { setMobileMoreOpen(false); setLedgerOpen(true) }}>
            <Receipt size={16} aria-hidden="true" />
            <span>费用账本</span>
          </button>
          <button type="button" className="cv-mobile-action-row" disabled={loading || !workflow?.id} onClick={() => { setMobileMoreOpen(false); save().then(() => setExportPackOpen(true)).catch(showError) }}>
            <Package size={16} aria-hidden="true" />
            <span>导出素材包</span>
          </button>
          <button type="button" className="cv-mobile-action-row" onClick={() => { setMobileMoreOpen(false); setMobileTasksOpen(true) }}>
            <ListChecks size={16} aria-hidden="true" />
            <span>本画布任务</span>
            {taskBadge > 0 && <span className="cv-mobile-action-row-badge">{taskBadge > 99 ? '99+' : taskBadge}</span>}
          </button>
          <hr className="cv-mobile-action-sep" />
          <button type="button" className="cv-mobile-action-row" disabled={!doc.nodes.length || busy || ioCount > 0 || generationCount > 0 || !!conflict} onClick={() => { setMobileMoreOpen(false); setMobileView('canvas'); requestAnimationFrame(organize) }}>
            <LayoutGrid size={16} aria-hidden="true" />
            <span>整理画布</span>
          </button>
          <button type="button" className="cv-mobile-action-row" disabled={!doc.nodes.length} onClick={() => { setMobileMoreOpen(false); setMobileView('canvas'); requestAnimationFrame(fit) }}>
            <Maximize2 size={16} aria-hidden="true" />
            <span>适应画面</span>
          </button>
          <hr className="cv-mobile-action-sep" />
          <button type="button" className="cv-mobile-action-row" disabled={!canUndoCanvas} onClick={() => { setMobileMoreOpen(false); travelHistory() }}>
            <Undo2 size={16} aria-hidden="true" />
            <span>撤销</span>
            {undoDescription && <span className="cv-mobile-action-row-meta">{undoDescription}</span>}
          </button>
          <button type="button" className="cv-mobile-action-row" disabled={!canRedoCanvas} onClick={() => { setMobileMoreOpen(false); travelHistory(true) }}>
            <Redo2 size={16} aria-hidden="true" />
            <span>重做</span>
            {redoDescription && <span className="cv-mobile-action-row-meta">{redoDescription}</span>}
          </button>
          {workflow && (
            <button type="button" className="cv-mobile-action-row" disabled={conflict} onClick={() => { setMobileMoreOpen(false); save().catch(showError) }}>
              <RotateCw size={16} aria-hidden="true" />
              <span>{saveState === '保存失败' ? '重试保存画布' : '立即保存画布'}</span>
              <span className="cv-mobile-action-row-meta">{saveState}</span>
            </button>
          )}
        </div>
      </BottomSheet>
    )}
    {isMobile && (
      <BottomSheet
        open={mobileTasksOpen && !modalOverlayOpen}
        onClose={() => setMobileTasksOpen(false)}
        title="本画布任务"
        subtitle={taskBadge > 0 ? `${taskBadge} 个进行中` : ''}
        height="tall"
        testId="mobile-canvas-tasks-sheet"
        className="canvas-studio cv-mobile-sheet"
        bodyClassName="cv-mobile-panel-body"
      >
        <CanvasTaskPanel
          nodes={doc.nodes}
          onLocate={id => { setMobileTasksOpen(false); setMobileView('canvas'); requestAnimationFrame(() => locateNode(id)) }}
          onCancelTask={cancelNodeTask}
          cancellingTaskIds={cancellingTasks}
          onUnhandled={message => notify?.(message, 'info')}
        />
      </BottomSheet>
    )}
    {isMobile && (
      <BottomSheet
        open={mobileTitleOpen && !modalOverlayOpen}
        onClose={() => setMobileTitleOpen(false)}
        title="画布名称"
        height="auto"
        testId="mobile-canvas-title-sheet"
        className="canvas-studio cv-mobile-sheet"
      >
        <div className="cv-mobile-title-sheet-form">
          <input
            type="text"
            className="cv-mobile-title-input"
            aria-label="画布名称"
            maxLength={100}
            value={mobileTitleDraft}
            disabled={!workflow}
            onChange={event => setMobileTitleDraft(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commitMobileTitle() } }}
          />
          <div className="cv-mobile-title-sheet-status">
            <span>保存状态：{saveState}</span>
            {workflow && (saveState === '保存失败' || conflict) && (
              <button type="button" className="btn btn-secondary btn-sm" disabled={conflict} onClick={() => save().catch(showError)}>
                <RotateCw size={13} aria-hidden="true" />
                重试保存
              </button>
            )}
          </div>
          <div className="cv-mobile-title-sheet-actions">
            <button type="button" className="btn btn-ghost" onClick={() => { setMobileTitleOpen(false); setMobileProjectsOpen(true) }}>切换项目/画布</button>
            <button type="button" className="btn btn-secondary" onClick={() => setMobileTitleOpen(false)}>取消</button>
            <button type="button" className="btn btn-primary" disabled={!workflow || !mobileTitleDraft.trim()} onClick={commitMobileTitle}>保存名称</button>
          </div>
        </div>
      </BottomSheet>
    )}
    {dialogNode && <CanvasPromptDialog key={dialogNode.id} node={dialogNode} inputAssets={dialogNode.id===selected?selectedAssets:inputMap.get(dialogNode.id)?.assets||[]} editor={dialogNode.id===selected?promptEditor:null} onText={text=>patchNode(dialogNode.id,{text})} onClose={()=>setPromptDialog(null)}/>}
    <input ref={fileRef} aria-label="导入画布素材文件" type="file" accept="image/*,video/*,audio/*" onChange={e => { importFiles([...e.target.files], uploadPoint.current, uploadTarget.current); e.target.value = '' }} />
    <input ref={replacementInput} aria-label="替换节点素材文件" type="file" onChange={e=>{const file=e.target.files[0],owner=replacementOwner.current;e.target.value='';if(file&&owner)saveAssetVersion(owner,file).catch(showError)}}/>
    {shortcutsOpen && <CanvasShortcutHelp onClose={()=>{setShortcutsOpen(false);rootRef.current?.focus()}} onClear={()=>{editHistory.current.clear();refreshHistory();setShortcutsOpen(false);rootRef.current?.focus()}}/>}
    {preview && <MediaPreview key={preview.id} asset={preview} onClose={closePreview}/>}
    {sequencePreviewOpen && <CanvasSequencePreviewModal shots={doc.shots} nodes={doc.nodes} isGone={asset=>isMediaAsset(asset)&&isDeletedMedia(asset.id)} onClose={()=>setSequencePreviewOpen(false)}/>}
    {shotProposal && <ShotProposalDialog document={doc} proposal={shotProposal} onConfirm={()=>numberProposal(shotProposal)} onClose={()=>setShotProposal(null)}/>}
    {shotPick && <ShotPickDialog document={doc} nodeIds={shotPick} onPick={id=>moveToShot(shotPick,id)} onClose={()=>setShotPick(null)}/>}
    {exportPackOpen && workflow?.id && <CanvasExportPackDialog open workflowId={workflow.id} workflowTitle={title||workflow?.title||''} selectedNodeIds={interaction.selectedIds} onClose={()=>setExportPackOpen(false)} notify={notify}/>}
    {ledgerOpen && <CostLedgerPanel projectId={projectId} projectTitle={projects.find(item=>String(item.id)===String(projectId))?.title} workflowId={workflow?.id} workflowTitle={title||workflow?.title} onClose={()=>setLedgerOpen(false)}/>}
    {saveTemplateState && <SaveGroupTemplateDialog open defaultName={saveTemplateState.defaultName} nodeCount={saveTemplateState.nodeCount} edgeCount={saveTemplateState.edgeCount} skippedAssetCount={saveTemplateState.skippedAssetCount} busy={saveTemplateBusy} error={saveTemplateError} onSubmit={submitSaveTemplate} onClose={()=>{if(!saveTemplateBusy){setSaveTemplateState(null);setSaveTemplateError('')}}}/>}
    {applyTemplateAnchor !== undefined && <ApplyGroupTemplateDialog open templates={templatesList} loading={templatesLoading} busyId={templateBusyId} error={templateError} onApply={applyGroupTemplate} onDelete={handleDeleteTemplate} onClose={()=>{if(!templateBusyId)setApplyTemplateAnchor(undefined)}}/>}
    {templateWarning && createPortal(<div className="cv-studio-overlay" style={{zIndex:3200}} onPointerDown={e=>{e.stopPropagation();if(e.target===e.currentTarget)setTemplateWarning(null)}}><div className="cv-template-warning-dialog" role="alertdialog" aria-modal="true" aria-labelledby="cv-tpl-warn-title" data-testid="template-unavailable-dialog" tabIndex={-1} onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();setTemplateWarning(null)}}}><h3 id="cv-tpl-warn-title">部分模板节点接口不可用</h3><p>结构模板“{templateWarning.templateName}”已套用到画布，但以下节点原绑定的接口已停用或已删除。系统已保留原绑定，<strong>不会自动切换其他账号</strong>，请点击对应节点重新选择接口：</p><ul>{templateWarning.items.map(item=><li key={item.nodeId}><strong>{item.nodeTitle}</strong>（原接口：{item.providerSelection?.provider||'未知'}）</li>)}</ul><div className="cv-template-warning-actions"><button type="button" className="btn btn-primary" autoFocus onClick={()=>setTemplateWarning(null)}>我知道了</button></div></div></div>,document.body)}
    {compareNodeData && <CanvasVersionCompareModal key={compareNodeData.id} readOnly={isMobile} node={compareNodeData} snapshots={mergedNodeSnapshots(compareNodeData)} busy={ioCount>0} isGone={asset=>isMediaAsset(asset)&&isDeletedMedia(asset.id)} onChoose={(asset,options)=>adoptComparedVersion(compareNodeData.id,asset,options)} onToggleFinalized={next=>toggleNodeFinalized(compareNodeData.id,next)} onClose={closeCompareModal}/>}
    {pendingDeletions && <PendingDeletions onClose={()=>setPendingDeletions(false)} onChanged={refreshNavigation}/>}
    {deletion && <DeleteCanvasDialog target={deletion} onClose={()=>setDeletion(null)} onConfirm={confirmDeletion}/>}
    {groupDraft && <SidebarNameDialog kind="节点组" draft={groupDraft} onChange={setGroupDraft} onClose={()=>setGroupDraft(null)} onSave={()=>{const title=cutText(groupDraft.title.trim(),100);if(title)edit(current=>({...current,groups:current.groups.map(group=>group.id===groupDraft.id?{...group,title}:group)}),{description:'重命名节点组'});setGroupDraft(null)}}/>}
    {sidebarRename && <SidebarNameDialog draft={sidebarRename} onChange={setSidebarRename} onClose={()=>setSidebarRename(null)} onSave={()=>{patchNode(sidebarRename.id,{title:sidebarRename.title.trim()});setSidebarRename(null)}}/>}
    {renameDraft !== null && (() => {
      const creating = renameMode === 'create', close = () => setRenameDraft(null)
      const commit = async () => {
        const name = renameDraft.trim()
        if (!name || busy) return
        if (creating) { if (await newProject(name)) close(); return }
        setBusy(true)
        try { const renamed = await renameCanvasProject(projectIdRef.current, name); setProjects(items => items.map(item => item.id === renamed.id ? renamed : item)); close() } catch (failure) { showError(failure) } finally { setBusy(false) }
      }
      return <div className="cv-studio-overlay"><div role="dialog" aria-modal="true" aria-label={creating ? '新建项目' : '命名项目'} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() } }}><h3>{creating ? '新建项目' : '项目名称'}</h3><input ref={renameInputRef} autoFocus aria-label="项目名称" value={renameDraft} maxLength={100} onChange={event => setRenameDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commit() } }} />{error && <p role="alert">{error}</p>}<p /><button onClick={close}>取消</button><button className="btn btn-primary" disabled={!renameDraft.trim() || busy} onClick={commit}>{creating ? '创建项目' : '保存名称'}</button></div></div>
    })()}
    {busy && <div className="cv-studio-overlay" role="status"><div>正在打开画布…</div></div>}
    {movingAssets && <CanvasMoveToFolder assets={movingAssets} onClose={closeMovingAssets} onDone={text=>{closeMovingAssets();notify?.(text,'success');setAssetRefresh(value=>value+1)}}/>}
    {characterTarget && <AddToCharacterDialog workflowId={characterTarget.workflowId} asset={characterTarget.asset} onClose={()=>setCharacterTarget(null)}/>}
    {libraryTarget && <CanvasLibrary initialSource={libraryOwner.current?.initialSource||'local'} projectId={libraryOwner.current?.projectId} onBeforeDelete={flushBeforeLibraryDelete} onDeleted={afterLibraryDelete} onClose={() => {setLibraryTarget(null);setAssetRefresh(value=>value+1)}} browseOnly={libraryTarget === '__browse__'} canAddToCanvas={!!libraryOwner.current?.workflowId} allowedKinds={(()=>{const targetNode=doc.nodes.find(n=>n.id===libraryTarget);if(targetNode?.type==='image')return ['image'];if(targetNode?.type==='audio')return (referenceLimits(targetNode,nodeProvider(capabilities,targetNode))?.video||0)>0?['image','video','audio']:['image','audio'];return ['image','video','audio']})()} validateSelection={items=>{const node=docRef.current.nodes.find(n=>n.id===libraryTarget);if(node?.type==='video'&&node.params?.video_mode==='keyframe'){return items.some(item=>item.asset.kind!=='image')?'首尾帧仅支持图片':items.length>2?'首尾帧一次最多选择两张图片':null}return null}} onApply={async items => {
      const owner=libraryOwner.current
      if(!owner)return
      const target=owner.targetId==='__browse__'?null:owner.targetId
      if(workflowRef.current?.id!==owner.workflowId||target&&!docRef.current.nodes.some(n=>n.id===target))throw new Error('原画布或节点已切换，请重新打开素材库')
      if(ioRef.current||navigationRef.current)throw new Error('请等待当前操作完成')
      ioRef.current++;setIoCount(ioRef.current)
      try{const resolved=await libraryReferences(owner.workflowId,items);if(workflowRef.current?.id!==owner.workflowId||projectIdRef.current!==owner.projectId||target&&!docRef.current.nodes.some(n=>n.id===target))throw new Error('原画布已切换，未添加到其他画布');const currentNode=docRef.current.nodes.find(n=>n.id===target);if(currentNode?.type==='video'&&currentNode.params?.video_mode==='keyframe'){const current=resolveNodeInputs(currentNode,docRef.current.nodes,docRef.current.edges).assets,merged=[...new Map([...current,...resolved.assets].map(asset=>[asset.id,asset])).values()];if(merged.some(asset=>asset.kind!=='image')||merged.length>2)throw new Error('首尾帧最多两个图片参考，请先移除已有参考；本次未添加节点或连线')}addAssetNodes(resolved.assets||[],target);await save();setLibraryTarget(null);setAssetRefresh(value=>value+1)}finally{ioRef.current--;setIoCount(ioRef.current)}
    }} />}
    {replaceOwner && <CanvasLibrary key="replace-from-library" remote={false} projectId={replaceOwner.projectId} title="从素材库选择替换素材" applyLabel="替换节点素材" selectionLimit={1} allowedKinds={[replaceOwner.kind]} onBeforeDelete={flushBeforeLibraryDelete} onDeleted={afterLibraryDelete} onClose={()=>{setReplaceOwner(null);setAssetRefresh(value=>value+1)}} onApply={items=>applyLibraryReplacement(replaceOwner,items)} />}
    {batchPlan && <ConfirmDialog className="canvas-studio-confirm" title={batchPlan.ready.length?`运行 ${batchPlan.ready.length} 个所选节点？`:'没有可运行的节点'} confirmLabel={batchPlan.ready.length?`提交 ${batchPlan.ready.length} 个任务`:'关闭'} onClose={()=>setBatchPlan(null)} onConfirm={async()=>{const ids=batchPlan.ready.map(item=>item.node.id);setBatchPlan(null);if(ids.length)await runBatch(ids)}}><div data-testid="batch-run-summary"><p>将提交 <strong>{batchPlan.ready.length}</strong> 个节点，每个节点创建一个独立任务；不会自动运行下游节点。</p><p>合计预估：<strong>{batchPlan.ready.length?batchPlan.total.text:'—'}</strong>（按现有费率估算，非实际扣费）</p>{batchPlan.ready.length>0&&<ul>{batchPlan.ready.map(({node,cost})=><li key={node.id}>{node.title}：{cost.known?formatCostRange(cost.min,cost.max):`费用待估（${cost.reason}）`}</li>)}</ul>}{batchPlan.skipped.length>0&&<><p>以下 {batchPlan.skipped.length} 个节点不会提交：</p><ul>{batchPlan.skipped.map(({node,reason})=><li key={node.id}>{node.title}：{reason}</li>)}</ul></>}</div></ConfirmDialog>}
    {generateConfirm && <ConfirmDialog className="canvas-studio-confirm" title="上次结果未知，仍要重新生成？" danger confirmLabel="确认重新生成（可能重复计费）" onClose={()=>setGenerateConfirm(null)} onConfirm={async()=>{const id=generateConfirm;setGenerateConfirm(null);await generate(id)}}><p>该节点上一次任务的请求已发出但未确认结果，<strong>供应商可能已经计费</strong>。</p><p>重新生成会提交新的任务，<strong>可能重复计费</strong>。建议先到任务中心或供应商控制台核查原任务。</p></ConfirmDialog>}
    {draftOffer && !conflict && <div className="cv-studio-overlay"><div className="cv-save-dialog" role="alertdialog" aria-modal="true" aria-labelledby="cv-draft-title" data-testid="canvas-draft-offer"><h3 id="cv-draft-title">有未保存的本地修改</h3><p>本机在 {new Date(draftOffer.draft.savedAt).toLocaleString()} 备份的修改没有确认保存到服务器。{draftOffer.newer ? '服务器上已有之后保存的版本（可能来自其他窗口，也可能是上次没收到确认的保存）；恢复会用本地修改替换当前内容（任务状态与生成结果保留服务器版本）。' : '恢复后会自动保存。'}</p><button onClick={discardDraft}>丢弃本地修改</button><button className="btn btn-primary" onClick={restoreDraft}>恢复本地修改</button></div></div>}
    {conflict && <div className="cv-studio-overlay"><div className="cv-save-dialog" role="alertdialog" aria-modal="true" aria-labelledby="cv-conflict-title" data-testid="canvas-conflict"><h3 id="cv-conflict-title">服务器上的画布已有更新</h3><p>可能是其他窗口改过，也可能是上次保存已经成功，但没有收到确认。自动保存已暂停。</p><p>{conflict === 'backed' ? '你的修改已在本机备份。重新载入后，如果和服务器版本不同，会询问是否恢复你的修改。' : '你的修改没能在本机备份（内容过大或浏览器存储不可用）。请先下载本地记录，重新载入会丢弃这些修改。'}</p><button className={conflict === 'backed' ? undefined : 'btn btn-primary'} onClick={downloadLocal}>下载本地记录</button><button className={conflict === 'backed' ? 'btn btn-primary' : undefined} onClick={async () => { try { installWorkflow(await getCanvasWorkflow(workflowRef.current.id)); setError('') } catch (failure) { showError(failure) } }}>重新载入</button></div></div>}
  </section>
}
