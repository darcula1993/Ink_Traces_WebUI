import {VIDEO_MODEL_CAPABILITIES,SEEDANCE_25,SEEDANCE_25_MODERATED,SEEDANCE_26,KLING_45} from './generationSettings.js'

export const VIDEO_RATIOS = ['adaptive','16:9','4:3','1:1','3:4','9:16','21:9']
export const VIDEO_AUTO_DURATION = -1
export const VIDEO_OMNI_TASK_TYPES = ['auto', 'reference', 'edit', 'extend']
export const normalizeVideoTaskType = value => VIDEO_OMNI_TASK_TYPES.includes(value) ? value : 'auto'
export const videoRatioLabel = value => value === 'adaptive' ? '自动匹配' : (value || '16:9')
export const videoResolutionLabel = value => String(value || '').toLowerCase() === '4k' ? '4K' : String(value || '')
export const videoOutputFormatLabel = value => String(value || 'mp4').toUpperCase()
export const videoOutputSummary = ({ ratio = '16:9', resolution = '720p', duration = 5, outputFormat } = {}) => {
 const parts = [
  videoRatioLabel(ratio),
  videoResolutionLabel(resolution || '720p'),
  (duration ?? 5) === VIDEO_AUTO_DURATION ? 'Auto' : `${duration ?? 5}s`,
 ]
 if (outputFormat && String(outputFormat).toLowerCase() !== 'mp4') parts.push(videoOutputFormatLabel(outputFormat))
 return parts.join(' · ')
}
export const effectiveVideoModel = (model,models=[]) => model || models[0]?.id || ''
export const videoDefaults = model => model === SEEDANCE_26
 ? { ratio: 'adaptive', duration: VIDEO_AUTO_DURATION, generate_audio: false }
 : { ratio: '16:9', duration: 5, generate_audio: true }
// Only reconcile an incompatible resolution on an explicit switch. Never
// silently repair a previously saved, invalid node when reading its values.
export function canvasVideoModelParams(model, params = {}) {
 const next = { ...params, model }
 if (model === SEEDANCE_26 && params.resolution === '480p') next.resolution = '720p'
 if (model !== SEEDANCE_26) delete next.watermark
 if (isKlingModel(model)) {
  const spec = VIDEO_MODEL_CAPABILITIES[model]
  next.video_mode = 'keyframe'
  if (!spec.resolutions.includes(next.resolution)) next.resolution = fallbackVideoResolution(model)
  if (next.output_format !== undefined) next.output_format = 'mp4'
  delete next.omni_reference_task_type
 }
 return next
}
// Kling only takes a first and last frame (none = text to video) and always returns sound.
// Resolution to fall back to when an explicit switch leaves an unsupported one.
export const fallbackVideoResolution = model => isKlingModel(model) ? '1080p' : '720p'
// BytePlus: Seedance 2.0 Fast has no 1080p.
export const videoResolutionOptions = (resolutions = [], fast = false) => fast ? resolutions.filter(value => value !== '1080p') : resolutions
export const isKlingModel = model => model === KLING_45
export const KLING_NOTE = '不接图片即为文生视频；最多一张首帧、一张尾帧。声音随视频生成，不能关闭。'
export const KLING_REFERENCE_ERROR = 'Kling 4.5 只支持首帧和尾帧图片，请将生成模式改为首尾帧'
export const videoModeError = (model, mode, references = []) => (
 isKlingModel(model) && mode !== 'keyframe' && references.length > 0 ? KLING_REFERENCE_ERROR : ''
)
// Same limit as the server: E / 52000 + N / 22000 <= 1 (E ASCII characters, N all others).
export function videoPromptError(model, prompt = '') {
 if (!isKlingModel(model)) return ''
 const chars = [...prompt], english = chars.filter(char => char.codePointAt(0) < 128).length
 return english / 52000 + (chars.length - english) / 22000 > 1 ? '提示词过长：Kling 4.5 最多 22000 个中文字符或 52000 个英文字符，混合时按比例折算' : ''
}
// Params to save together with an explicit interface change, or null when they can stay.
// Only an interface with a single model is unambiguous; otherwise the user picks the model.
export function videoProviderSwitchParams(option, params = {}) {
 const only = option?.models?.length === 1 ? option.models[0].id : ''
 return only && params.model !== only ? canvasVideoModelParams(only, params) : null
}
export function videoReferenceDurationError(model, videos = [], audios = []) {
 if (model !== SEEDANCE_26) return ''
 const caps = VIDEO_MODEL_CAPABILITIES[model]
 for (const [items, label, limit] of [[videos, '视频', caps.maxVideoSeconds], [audios, '音频', caps.maxAudioSeconds]]) {
  const seconds = items.reduce((sum, item) => {
   const value = Number(item?.duration_seconds ?? item?.duration)
   return sum + (Number.isFinite(value) && value > 0 ? value : 0)
  }, 0)
  if (seconds > limit + 1e-6) return `Cupsy Seedance 2.6 参考${label}总时长不能超过 ${limit} 秒`
 }
 return ''
}
const normalizeVideoProvider = provider => typeof provider === 'string' ? provider : (provider?.provider || provider?.id || '')
export const videoCapabilities = (model, provider) => {
 if (model === SEEDANCE_26 && provider && normalizeVideoProvider(provider) !== 'cupsy') return undefined
 if (provider && isKlingModel(model) !== (normalizeVideoProvider(provider) === 'kling')) return undefined
 const base = VIDEO_MODEL_CAPABILITIES[model === SEEDANCE_25_MODERATED ? SEEDANCE_25 : model]
 if (!base) return undefined
 if (normalizeVideoProvider(provider) === 'cupsy' && isSeedance25Model(model)) {
  return {
   ...base,
   resolutions: base.resolutions.includes('4k') ? base.resolutions : [...base.resolutions, '4k'],
   outputFormats: ['mp4', 'mov'],
  }
 }
 return base
}
export const videoDurations = model => {
 const spec=videoCapabilities(model)
 return spec?[...Array.from({length:spec.maxDuration-spec.minDuration+1},(_,i)=>spec.minDuration+i),VIDEO_AUTO_DURATION]:[]
}
// NODE-TOOLBAR-VERSIONS-20261118 (user 11-18): a NEW video generation node starts at 480p, or at the lowest resolution
// the model supports when 480p is not among them. Only for new nodes; saved nodes keep their own value (and the old
// `|| '720p'` fallback for nodes without one is unchanged).
export const DEFAULT_VIDEO_RESOLUTION='480p'
export function defaultVideoResolution(model,models=[],provider) {
 const list=videoCapabilities(effectiveVideoModel(model,models),provider)?.resolutions||[]
 if(!list.length||list.includes(DEFAULT_VIDEO_RESOLUTION))return DEFAULT_VIDEO_RESOLUTION
 const height=value=>{
  if(String(value).toLowerCase()==='4k')return 2160
  const m=/^(\d+)/.exec(String(value));return m?Number(m[1]):Infinity
 }
 return [...list].sort((a,b)=>height(a)-height(b))[0]
}
export const VIDEO_EXTEND_PROMPT_PATTERN = /(续写|延长|接着|延展|继续|续镜|续拍|延接|\bextend(?:ed|ing|s)?\b|\bcontinue(?:d|s|ing)?\b)/i
export const isSeedance25Model = model => [SEEDANCE_25, SEEDANCE_25_MODERATED].includes(model)
export const usesAdaptiveVideoFrames = model => isSeedance25Model(model) || model === SEEDANCE_26 || isKlingModel(model)
export const isExplicitVideoExtendMode = params => {
 const taskType = params?.omni_reference_task_type || params?.video_task_type || ''
 return taskType === 'extend'
}
export const isSeedance25EditMode = (model, taskType) => (
 isSeedance25Model(model) && normalizeVideoTaskType(taskType) === 'edit'
)
export function videoTaskTypeChangePatch(model, nextType) {
 const normalized = normalizeVideoTaskType(nextType)
 if (normalized === 'extend') return { ratio: 'adaptive' }
 if (normalized === 'edit' && usesAdaptiveVideoFrames(model)) {
  return { ratio: 'adaptive', duration: VIDEO_AUTO_DURATION }
 }
 return {}
}
export function videoRatio(model,mode,hasFrames,ratio='16:9') {
 const locked=usesAdaptiveVideoFrames(model)&&mode==='keyframe'&&hasFrames
 return {locked,value:locked?'adaptive':ratio}
}
export function videoAdaptiveRatioGuardrail({model,ratio,duration,videoMode,params,referenceVideos,inputAssets,prompt=''} = {}) {
 const p = params || {}
 const mode = videoMode ?? p.video_mode ?? 'reference'
 if (mode === 'keyframe') return null
 const videos = Array.isArray(referenceVideos)
  ? referenceVideos
  : Array.isArray(inputAssets)
   ? inputAssets.filter(asset => asset?.kind === 'video')
   : []
 if (videos.length === 0) return null
 const effectiveRatio = ratio ?? p.ratio ?? '16:9'
 const rawDuration = duration !== undefined ? duration : p.duration
 const effectiveDuration = rawDuration === undefined || rawDuration === null ? null : Number(rawDuration)
 const effectiveModel = model ?? p.model ?? ''
 const taskType = p.omni_reference_task_type || p.video_task_type || 'auto'
 const isExtend = taskType === 'extend'
 const isEdit = taskType === 'edit'
 const adaptiveEdit = isEdit && usesAdaptiveVideoFrames(effectiveModel)
 const editModel = effectiveModel === SEEDANCE_26 ? 'Seedance 2.6' : 'Seedance 2.5'
 const needsRatio = effectiveRatio !== 'adaptive'
 const needsEditDuration = adaptiveEdit && effectiveDuration !== null && effectiveDuration !== VIDEO_AUTO_DURATION

 if (adaptiveEdit) {
  if (!needsRatio && !needsEditDuration) return null
  if (needsRatio && needsEditDuration) {
   return {
    shouldWarn: true,
    required: true,
    reason: 'video_edit_adaptive_and_duration',
    recommendedRatio: 'adaptive',
    recommendedDuration: VIDEO_AUTO_DURATION,
    patch: { ratio: 'adaptive', duration: VIDEO_AUTO_DURATION },
    message: `检测到视频参考，${editModel} 视频编辑要求画幅为“自动匹配 (adaptive)”且时长为“Auto”，请先切换。`,
    actionLabel: '一键切换为自动画幅与时长',
   }
  }
  if (needsRatio) {
   return {
    shouldWarn: true,
    required: true,
    reason: 'video_edit',
    recommendedRatio: 'adaptive',
    patch: { ratio: 'adaptive' },
    message: `检测到视频参考，${editModel} 视频编辑要求画幅为“自动匹配 (adaptive)”，请先切换画幅。`,
    actionLabel: '一键切换为自动匹配',
   }
  }
  return {
   shouldWarn: true,
   required: true,
   reason: 'video_edit_duration',
   recommendedDuration: VIDEO_AUTO_DURATION,
   patch: { duration: VIDEO_AUTO_DURATION },
   message: `检测到视频参考，${editModel} 视频编辑要求时长为“Auto”以跟随输入视频时长，请先切换时长。`,
   actionLabel: '一键切换为自动时长',
  }
 }

 if (!needsRatio) return null
 const promptExtend = typeof prompt === 'string' && VIDEO_EXTEND_PROMPT_PATTERN.test(prompt)
 const baseMessage = '检测到视频参考，Seedance 视频延长/续镜要求画幅为“自动匹配 (adaptive)”'
 if (isExtend) {
  return {
   shouldWarn: true,
   required: true,
   reason: 'explicit_extend',
   recommendedRatio: 'adaptive',
   patch: { ratio: 'adaptive' },
   message: `${baseMessage}；当前已设为视频延长模式，请先切换画幅。`,
   actionLabel: '一键切换为自动匹配',
  }
 }
 if (promptExtend) {
  return {
   shouldWarn: true,
   required: false,
   reason: 'prompt_extend',
   recommendedRatio: 'adaptive',
   patch: { ratio: 'adaptive' },
   message: `${baseMessage}（提示词含续写/延长意图，建议切换以避免失败）。`,
   actionLabel: '一键切换为自动匹配',
  }
 }
 if (isEdit || usesAdaptiveVideoFrames(effectiveModel)) {
  return {
   shouldWarn: true,
   required: false,
   reason: isEdit ? 'video_edit' : effectiveModel === SEEDANCE_26 ? 'seedance26_video_ref' : 'seedance25_video_ref',
   recommendedRatio: 'adaptive',
   patch: { ratio: 'adaptive' },
   message: `${baseMessage}（如用于续镜/延长或视频编辑，建议先切换）。`,
   actionLabel: '一键切换为自动匹配',
  }
 }
 return null
}
export function videoParameterError({model,provider,duration=5,resolution='720p',ratio='16:9',outputFormat='mp4'}={}) {
 const spec=videoCapabilities(model,provider)
 if(!spec)return '当前视频模型能力未知，请选择受支持的模型'
 const seconds=Number(duration)
 if(!Number.isInteger(seconds)||(seconds!==VIDEO_AUTO_DURATION&&(seconds<spec.minDuration||seconds>spec.maxDuration)))return `视频时长应为 ${spec.minDuration}–${spec.maxDuration} 秒的整数或 Auto`
 if(!spec.resolutions.includes(resolution))return '所选视频分辨率不受支持'
 if(!VIDEO_RATIOS.includes(ratio))return '所选视频画幅不受支持'
 const allowedFormats=spec.outputFormats||['mp4']
 if(!allowedFormats.includes(outputFormat))return '所选视频输出格式不受支持'
 return ''
}
