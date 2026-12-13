import { videoRatioLabel, videoResolutionLabel, VIDEO_AUTO_DURATION } from '../../lib/videoGenerationRules.js'
import { AUDIO_OUTPUT_FORMATS, AUDIO_SPEAKERS, SEEDANCE_25, SEEDANCE_25_MODERATED, SEED_AUDIO_15, audioModelLabel, videoModelLabel } from '../../lib/generationSettings.js'
import { CLIENT_IN_FLIGHT_TASK_STATUSES } from '../../lib/taskStatus.js'

const IN_FLIGHT_SET = new Set(CLIENT_IN_FLIGHT_TASK_STATUSES)

// Use the same names in creation, the result stream and canvas summaries.
// Unknown and user-configured names are preserved verbatim.
export function mobileModelName(value) {
  const model = String(value || '')
  if (model === 'seedream-5.0-pro' || model === 'seedream-5-0-pro') return 'Seedream 5.0 Pro'
  if (model === 'dola-seedream-5-5-261028') return 'Seedream 5.5'
  if (model.startsWith('seedance-')) return videoModelLabel(model)
  if (model.startsWith('seed-audio-')) return audioModelLabel(model)
  return model
}

export const MOBILE_NAV_ITEMS = [
  { value: 'canvas', label: '画布', testId: 'mobile-nav-canvas' },
  { value: 'image', label: '图片', testId: 'mobile-nav-image' },
  { value: 'video', label: '视频', testId: 'mobile-nav-video' },
  { value: 'audio', label: '音频', testId: 'mobile-nav-audio' },
  { value: 'tasks', label: '任务', testId: 'mobile-nav-tasks' },
]

export const MOBILE_PAGE_TITLES = {
  canvas: '创作画布',
  image: '图片生成',
  video: '视频生成',
  audio: '音频生成',
  layer: '图层工作台',
  tasks: '任务中心',
}

export const VIDEO_TASK_TYPE_LABELS = {
  auto: '自动',
  reference: '参考生成',
  edit: '视频编辑',
  extend: '视频延长',
}

export const VIDEO_TASK_TYPE_SHORT_LABELS = {
  auto: '自动',
  reference: '参考',
  edit: '编辑',
  extend: '延长',
}

export function getMobilePageTitle(appMode) {
  return MOBILE_PAGE_TITLES[appMode] || 'Ink Traces'
}

export function isStandaloneToolMode(appMode) {
  return appMode === 'image' || appMode === 'video' || appMode === 'audio'
}

export function normalizeMobileToolTab(tab) {
  return tab === 'results' ? 'results' : 'create'
}

// MOB-M2-STREAM-20261203: results and the input dock share one screen, so a submit never switches
// views; the new in-flight card appears on top of the stream instead.
export function resolveMobileToolTabAfterSubmit() {
  return null
}

export function resolveMobileToolTabAfterReuse(isMobile) {
  return isMobile ? 'create' : null
}

export function getMobileMoreMenuItems(appMode) {
  return [
    {
      id: 'layer',
      label: '图层工作台',
      hint: '查看与导出图层项目',
      testId: 'mobile-menu-layer',
      active: appMode === 'layer',
      danger: false,
    },
    {
      id: 'providers',
      label: '接口管理',
      hint: '管理模型端点与密钥配置',
      testId: 'mobile-menu-providers',
      active: false,
      danger: false,
    },
    {
      id: 'pngInfo',
      label: 'PNG Info',
      hint: '读取图片元数据并复用参数',
      testId: 'mobile-menu-png-info',
      active: false,
      danger: false,
    },
    {
      id: 'prompts',
      label: '提示词库',
      hint: '浏览、编辑或快速填入提示词',
      testId: 'mobile-menu-prompts',
      active: false,
      danger: false,
    },
    {
      id: 'logout',
      label: '退出登录',
      hint: '',
      testId: 'mobile-menu-logout',
      active: false,
      danger: true,
    },
  ]
}

// UI-W1-MOBILE-20261203: mobile generate button wording per tool ("生成图片/生成视频/生成音频").
export const MOBILE_GENERATE_LABELS = { image: '生成图片', video: '生成视频', audio: '生成音频' }

export function getMobileGenerateLabel(kind) {
  return MOBILE_GENERATE_LABELS[kind] || '开始生成'
}

export function buildImageMobileSummary({ providerName = '', modelLabel = '', sizeSummary = '', refCount = 0 } = {}) {
  const chips = []
  const primary = modelLabel || providerName || '图片模型'
  chips.push(primary)
  if (sizeSummary) chips.push(sizeSummary)
  if (refCount > 0) chips.push(`参考 ${refCount} 张`)
  return {
    kind: 'image',
    primary,
    chips,
    fullText: chips.join(' · '),
  }
}

export function formatVideoModelShortName(model) {
  if (model === SEEDANCE_25_MODERATED) return 'Seedance 2.5·审'
  if (model === SEEDANCE_25) return 'Seedance 2.5'
  return 'Seedance 2.0'
}

export function buildVideoMobileSummary({
  providerName = '',
  model = '',
  mode = 'keyframe',
  ratio = 'adaptive',
  resolution = '720p',
  duration = 5,
  taskType = 'auto',
  isCupsy = false,
  refCount = 0,
} = {}) {
  const modelLabel = model ? formatVideoModelShortName(model) : (providerName || '视频模型')
  const modeLabel = mode === 'keyframe' ? '首尾帧' : '全能'
  const effectiveRatio = ratio || 'adaptive'
  const ratioText = effectiveRatio === 'adaptive' ? '自动' : videoRatioLabel(effectiveRatio)
  const durationText = duration === VIDEO_AUTO_DURATION ? 'Auto' : `${duration}s`
  const specChip = [ratioText, durationText, videoResolutionLabel(resolution)].filter(Boolean).join('·')
  const chips = [modelLabel, modeLabel]
  if (specChip) chips.push(specChip)
  if (isCupsy && mode === 'reference' && taskType && taskType !== 'auto' && VIDEO_TASK_TYPE_LABELS[taskType]) {
    chips.push(VIDEO_TASK_TYPE_LABELS[taskType])
  }
  if (refCount > 0) chips.push(`参考 ${refCount}`)
  return {
    kind: 'video',
    primary: modelLabel,
    chips,
    fullText: chips.join(' · '),
  }
}

export function buildAudioMobileSummary({
  providerName = '',
  model = '',
  modelLabel = '',
  outputFormat = 'mp3',
  sampleRate = 44100,
  speaker = '',
  referenceMode = 'none',
  refCount = 0,
  videoRefCount = 0,
  enableSubtitle = false,
  subtitleFormat = '',
} = {}) {
  const fmt = AUDIO_OUTPUT_FORMATS.find(item => item.value === outputFormat)?.label || String(outputFormat || 'mp3').toUpperCase()
  const safeRate = Number(sampleRate) || 44100
  const rateLabel = `${(safeRate / 1000).toFixed(safeRate % 1000 ? 1 : 0)} kHz`
  const primary = modelLabel || (model ? audioModelLabel(model) : '') || providerName || 'Seed Audio 1.0'
  const chips = [primary, fmt, rateLabel]
  if (enableSubtitle && subtitleFormat && model === SEED_AUDIO_15) {
    chips.push(String(subtitleFormat).toUpperCase())
  }
  if (speaker) chips.push('预设声线')
  if (referenceMode === 'image' && refCount > 0) {
    chips.push('图参考')
  } else if (referenceMode !== 'none') {
    const audioOnlyCount = Math.max(0, refCount - videoRefCount)
    if (audioOnlyCount > 0) chips.push(`音频 ${audioOnlyCount}`)
    if (videoRefCount > 0) chips.push('视频对轨')
  }
  return {
    kind: 'audio',
    primary,
    chips,
    fullText: chips.join(' · '),
  }
}

export function getLayerProjectStatusLabel(project) {
  const status = project?.current_task?.status
  if (status && IN_FLIGHT_SET.has(status)) return '分解中'
  if (status === 'failed') return '失败'
  if (project?.current_task) return '已分解'
  return '未分解'
}

export function formatAudioSpeakerLabel(speaker = '') {
  if (!speaker) return '自动声线'
  const match = AUDIO_SPEAKERS.find(item => item.value === speaker)
  return match ? match.label : String(speaker)
}

export function formatAudioSampleRateShort(sampleRate = 44100) {
  const numeric = Number(sampleRate) || 44100
  return `${(numeric / 1000).toFixed(numeric % 1000 ? 1 : 0)}kHz`
}

export function nextImageResolution(current, resolutions = []) {
  if (!Array.isArray(resolutions) || resolutions.length === 0) return current || '1K'
  const index = resolutions.indexOf(current)
  if (index === -1) return resolutions[0]
  return resolutions[(index + 1) % resolutions.length]
}

export function getRatioGlyphDimensions(ratio, maxBox = 18) {
  const value = String(ratio || '')
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(value)
  if (!match) {
    return {
      width: Math.round(maxBox * 0.78),
      height: Math.round(maxBox * 0.78),
      kind: value === 'custom' ? 'custom' : 'auto',
    }
  }
  const a = Number(match[1])
  const b = Number(match[2])
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
    return { width: Math.round(maxBox * 0.78), height: Math.round(maxBox * 0.78), kind: 'auto' }
  }
  if (a >= b) {
    return {
      width: maxBox,
      height: Math.max(6, Math.round((maxBox * b) / a)),
      kind: 'fixed',
    }
  }
  return {
    width: Math.max(6, Math.round((maxBox * a) / b)),
    height: maxBox,
    kind: 'fixed',
  }
}

export function formatRatioShortLabel(ratio) {
  if (ratio === 'auto' || ratio === 'adaptive') return '自动'
  if (ratio === 'custom') return '自定义'
  return String(ratio || '1:1')
}

export function cleanProviderDisplayName(rawName = '', isDefaultFlag = false) {
  const text = String(rawName || '').trim()
  const hasDefaultSuffix = /\s*·\s*默认$/.test(text)
  const strippedDefault = text.replace(/\s*·\s*默认$/, '').trim()
  const hasLegacySuffix = /（原配置）$/.test(strippedDefault)
  const label = strippedDefault.replace(/（原配置）$/, '').trim() || text || '未命名接口'
  return {
    label,
    isDefault: Boolean(isDefaultFlag || hasDefaultSuffix),
    isLegacy: hasLegacySuffix,
  }
}
