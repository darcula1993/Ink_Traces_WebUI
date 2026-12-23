export const SEEDREAM_MIN_PIXELS = 1280 * 720

export const SEEDREAM_MAX_PIXELS = 4_624_220

export const SEEDREAM_55_MAX_PIXELS = 2880 * 2880

export const SEEDANCE_20 = 'seedance-2.0'

export const SEEDANCE_25 = 'seedance-2.5'

export const SEEDANCE_25_MODERATED = 'seedance-2.5-moderated'

export const SEEDANCE_26 = 'seedance-2.6'

// Kling 4.5 Preview, Kling's own API (server/kling_video.py mirrors the limits).
export const KLING_45 = 'kling-4.5-preview'
export const CUPSY_VIDEO_MODELS = [SEEDANCE_25, SEEDANCE_25_MODERATED, SEEDANCE_26]

// FIX-B2B-20261114: one display name per video model id, shared by the canvas and the legacy tool.
export const VIDEO_MODEL_LABELS = Object.freeze({
  [SEEDANCE_20]: 'Seedance 2.0',
  [SEEDANCE_25]: 'Seedance 2.5',
  [SEEDANCE_25_MODERATED]: 'Seedance 2.5 Enhanced Moderation',
  [SEEDANCE_26]: 'Seedance 2.6',
  [KLING_45]: 'Kling 4.5 Preview',
})
export const VIDEO_ADAPTER_LABELS = Object.freeze({ ark: 'BytePlus Ark', cupsy: 'Cupsy', kling: 'Kling' })
export const videoModelLabel = id => VIDEO_MODEL_LABELS[id] || String(id || '')
export const videoModelOptions = provider => (provider === 'cupsy' ? CUPSY_VIDEO_MODELS : provider === 'kling' ? [KLING_45] : [SEEDANCE_20, SEEDANCE_25])
  .map(value => ({ value, label: value === SEEDANCE_25_MODERATED ? '2.5 · 加强审核' : videoModelLabel(value) }))

export const SEED_AUDIO_10 = 'seed-audio-1.0'

export const SEED_AUDIO_15 = 'seed-audio-1.5'

export const CUPSY_AUDIO_MODEL = SEED_AUDIO_10

export const CUPSY_AUDIO_MODELS = [SEED_AUDIO_10, SEED_AUDIO_15]

export const AUDIO_MODEL_LABELS = Object.freeze({
  [SEED_AUDIO_10]: 'Seed Audio 1.0',
  [SEED_AUDIO_15]: 'Seed Audio 1.5',
})

export const audioModelLabel = id => AUDIO_MODEL_LABELS[id] || String(id || '')

export const AUDIO_SAMPLE_RATES = [8000, 16000, 24000, 32000, 44100, 48000]

export const AUDIO_OUTPUT_FORMATS = [
  { value: 'mp3', label: 'MP3' },
  { value: 'wav', label: 'WAV' },
  { value: 'ogg_opus', label: 'OGG Opus' },
  { value: 'pcm', label: 'PCM' },
]

export const AUDIO_SUBTITLE_FORMATS = Object.freeze([
  { value: 'srt', label: 'SRT' },
  { value: 'jsonl', label: 'JSONL' },
])

export const AUDIO_SPEAKERS = [
  { value: '', label: '模型自动' },
  { value: 'vivi', label: 'Vivi' },
  { value: 'mindy', label: 'Mindy' },
  { value: 'kian', label: 'Kian' },
  { value: 'jess', label: 'Jess' },
  { value: 'opal', label: 'Opal' },
]

export const AUDIO_MODEL_CAPABILITIES = Object.freeze({
  [SEED_AUDIO_10]: Object.freeze({
    label: 'Seed Audio 1.0',
    defaultFormat: 'mp3',
    formats: Object.freeze(['mp3', 'wav', 'ogg_opus']),
    sampleRates: AUDIO_SAMPLE_RATES,
    oggOpusSampleRate: null,
    maxDurationSeconds: 120,
    maxAudioReferences: 3,
    maxImageReferences: 1,
    maxVideoReferences: 0,
    maxPromptChars: 3000,
    subtitleFormats: Object.freeze([]),
  }),
  [SEED_AUDIO_15]: Object.freeze({
    label: 'Seed Audio 1.5',
    defaultFormat: 'wav',
    formats: Object.freeze(['wav', 'mp3', 'pcm', 'ogg_opus']),
    sampleRates: AUDIO_SAMPLE_RATES,
    oggOpusSampleRate: 48000,
    maxDurationSeconds: 360,
    maxAudioReferences: 6,
    maxImageReferences: 1,
    maxVideoReferences: 1,
    maxPromptChars: 10000,
    subtitleFormats: Object.freeze(['srt', 'jsonl']),
  }),
})

export function effectiveAudioModel(requestedModel, provider = null) {
  const requested = typeof requestedModel === 'string' ? requestedModel.trim() : ''
  if (requested) return requested
  const fromProvider = typeof provider?.model === 'string' ? provider.model.trim() : ''
  return fromProvider || CUPSY_AUDIO_MODEL
}

export function audioCapabilities(model) {
  const id = typeof model === 'string' ? model.trim() : ''
  return AUDIO_MODEL_CAPABILITIES[id] || AUDIO_MODEL_CAPABILITIES[SEED_AUDIO_10]
}

export function audioFormatOptions(model) {
  const spec = audioCapabilities(model)
  return spec.formats
    .map(value => AUDIO_OUTPUT_FORMATS.find(item => item.value === value))
    .filter(Boolean)
}

export function audioSampleRateOptions(model, outputFormat) {
  const id = typeof model === 'string' ? model.trim() : ''
  if (id === SEED_AUDIO_15 && outputFormat === 'ogg_opus') {
    return [48000]
  }
  return AUDIO_SAMPLE_RATES
}

// V140 #13 / CUPSY-AUDIO-15: canvas audio node output defaults.
export const CANVAS_AUDIO_DEFAULTS = Object.freeze({
  speaker: '',
  output_format: 'mp3',
  sample_rate: 48000,
  enable_subtitle: true,
  subtitle_format: 'srt',
})

export function canvasAudioParams(params = {}, provider = null) {
  return {
    model: effectiveAudioModel(params?.model, provider),
    speaker: params?.speaker ?? CANVAS_AUDIO_DEFAULTS.speaker,
    output_format: params?.output_format ?? CANVAS_AUDIO_DEFAULTS.output_format,
    sample_rate: params?.sample_rate ?? CANVAS_AUDIO_DEFAULTS.sample_rate,
    enable_subtitle: params?.enable_subtitle ?? CANVAS_AUDIO_DEFAULTS.enable_subtitle,
    subtitle_format: params?.subtitle_format ?? CANVAS_AUDIO_DEFAULTS.subtitle_format,
  }
}

// Returns a user-facing reason when the audio node cannot be submitted as configured, else null.
export function canvasAudioIssue(params = {}, counts = { image: 0, video: 0, audio: 0 }, provider = null) {
  const audio = canvasAudioParams(params, provider)
  if (!CUPSY_AUDIO_MODELS.includes(audio.model)) {
    return '不支持的音频模型，请重新选择'
  }
  const spec = audioCapabilities(audio.model)
  if (!AUDIO_SPEAKERS.some(item => item.value === audio.speaker)) {
    return '不支持的预设声线，请重新选择'
  }
  if (!spec.formats.includes(audio.output_format)) {
    return `${spec.label} 不支持 ${String(audio.output_format || '').toUpperCase()} 格式，请重新选择`
  }
  const sampleRate = typeof audio.sample_rate === 'boolean' ? NaN : Number(audio.sample_rate)
  if (!AUDIO_SAMPLE_RATES.includes(sampleRate)) {
    return '不支持的采样率，请重新选择'
  }
  if (audio.output_format === 'ogg_opus' && spec.oggOpusSampleRate && sampleRate !== spec.oggOpusSampleRate) {
    return `${spec.label} 的 OGG Opus 固定使用 ${spec.oggOpusSampleRate / 1000} kHz 采样率`
  }
  if (typeof audio.enable_subtitle !== 'boolean') {
    return '字幕开关无效，请重新设置'
  }
  if (audio.enable_subtitle && spec.subtitleFormats.length > 0 && !spec.subtitleFormats.includes(audio.subtitle_format)) {
    return '不支持的字幕格式，请重新选择'
  }
  const imageCount = Number(counts?.image) || 0
  const videoCount = Number(counts?.video) || 0
  const audioCount = Number(counts?.audio) || 0
  if (imageCount > spec.maxImageReferences) {
    return `图片参考最多 ${spec.maxImageReferences} 张`
  }
  if (videoCount > 0 && spec.maxVideoReferences <= 0) {
    return `${spec.label} 不支持视频参考，请切换为 Seed Audio 1.5 或移除视频参考`
  }
  if (videoCount > spec.maxVideoReferences) {
    return `${spec.label} 最多支持 ${spec.maxVideoReferences} 段视频参考`
  }
  if (imageCount > 0 && (audioCount > 0 || videoCount > 0)) {
    return '图片参考不能与音频或视频参考同时使用'
  }
  if (audio.speaker && imageCount > 0) {
    return '预设声线不能与图片参考同时使用：请改为“模型自动”或移除图片参考'
  }
  const maxAudioWithSpeaker = Math.max(0, spec.maxAudioReferences - (audio.speaker ? 1 : 0))
  if (audioCount > maxAudioWithSpeaker) {
    return audio.speaker
      ? `使用预设声线时最多再接入 ${maxAudioWithSpeaker} 段音频参考`
      : `${spec.label} 最多支持 ${spec.maxAudioReferences} 段音频参考`
  }
  return null
}

export const VIDEO_OUTPUT_FORMATS = Object.freeze([
  { value: 'mp4', label: 'MP4' },
  { value: 'mov', label: 'MOV' },
])

export const VIDEO_MODEL_CAPABILITIES = {
  [SEEDANCE_20]: {
    label: 'Dreamina Seedance 2.0',
    resolutions: ['480p', '720p', '1080p'],
    outputFormats: ['mp4'],
    minDuration: 4,
    maxDuration: 15,
    maxRefImages: 9,
    maxRefVideos: 3,
    maxRefAudios: 3,
  },
  [SEEDANCE_25]: {
    label: 'Dreamina Seedance 2.5',
    resolutions: ['480p', '720p', '1080p'],
    outputFormats: ['mp4', 'mov'],
    minDuration: 4,
    maxDuration: 30,
    maxRefImages: 30,
    maxRefVideos: 10,
    maxRefAudios: 10,
  },
  [SEEDANCE_26]: {
    label: 'Seedance 2.6',
    resolutions: ['720p', '1080p', '4k'],
    outputFormats: ['mp4', 'mov'],
    minDuration: 4,
    maxDuration: 30,
    maxRefImages: 30,
    maxRefVideos: 10,
    maxRefAudios: 10,
    maxVideoSeconds: 30,
    maxAudioSeconds: 30,
  },
  [KLING_45]: {
    label: 'Kling 4.5 Preview',
    resolutions: ['480p', '1080p'],
    outputFormats: ['mp4'],
    minDuration: 3,
    maxDuration: 45,
    maxRefImages: 2,
    maxRefVideos: 0,
    maxRefAudios: 0,
  },
}

export const SEEDREAM_SIZE_PRESETS = {
  '1.5K': {'1:1':[1536,1536],'4:3':[1792,1344],'3:4':[1344,1792],'16:9':[2048,1152],'9:16':[1152,2048],'3:2':[1872,1248],'2:3':[1248,1872],'21:9':[2352,1008]},
  '1K': {
    '1:1': [1024, 1024], '4:3': [1152, 864], '3:4': [864, 1152],
    '16:9': [1424, 800], '9:16': [800, 1424], '3:2': [1248, 832],
    '2:3': [832, 1248], '21:9': [1568, 672],
  },
  '2K': {
    '1:1': [2048, 2048], '4:3': [2368, 1776], '3:4': [1776, 2368],
    '16:9': [2816, 1584], '9:16': [1584, 2816], '3:2': [2496, 1664],
    '2:3': [1664, 2496], '21:9': [3136, 1344],
  },
  // Project preset (Seedream 5.5 only) within Ark's 8,294,400-pixel limit; Ark has no 4K tier for Auto.
  '4K': {
    '1:1': [2880, 2880], '4:3': [3264, 2448], '3:4': [2448, 3264],
    '16:9': [3840, 2160], '9:16': [2160, 3840], '3:2': [3504, 2336],
    '2:3': [2336, 3504], '21:9': [4368, 1872],
  },
}

export function alignSeedreamDimension(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return value
  return Math.max(16, Math.round(numeric / 16) * 16)
}

export function formatDimensionRatio(widthValue, heightValue) {
  const width = Number(widthValue)
  const height = Number(heightValue)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return '--'
  const ratio = width / height
  return ratio >= 1 ? `${ratio.toFixed(2).replace(/\.00$/, '')}:1` : `1:${(1 / ratio).toFixed(2).replace(/\.00$/, '')}`
}

export function validateSeedreamCustomSize(widthValue, heightValue, maxPixels = SEEDREAM_MAX_PIXELS) {
  const width = Number(widthValue)
  const height = Number(heightValue)
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    return '宽度和高度必须是正整数'
  }
  if (width % 16 !== 0 || height % 16 !== 0) return '宽度和高度必须是 16 的倍数'
  const pixels = width * height
  if (pixels < SEEDREAM_MIN_PIXELS || pixels > maxPixels) {
    return `总像素必须在 921600 到 ${maxPixels} 之间`
  }
  const ratio = width / height
  if (ratio < 1 / 16 || ratio > 16) return '宽高比必须在 1:16 到 16:1 之间'
  return ''
}

export function fitSeedreamSizeToReference(widthValue, heightValue, maxPixels = SEEDREAM_MAX_PIXELS) {
  const sourceWidth = Number(widthValue)
  const sourceHeight = Number(heightValue)
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth <= 0 || sourceHeight <= 0) {
    return { error: '无法读取参考素材尺寸' }
  }
  const sourceRatio = sourceWidth / sourceHeight
  if (sourceRatio < 1 / 16 || sourceRatio > 16) {
    return { error: '参考素材宽高比超出 1:16 到 16:1 的范围' }
  }

  const sourceArea = sourceWidth * sourceHeight
  const targetArea = Math.min(maxPixels, Math.max(SEEDREAM_MIN_PIXELS, sourceArea))
  const targetScale = Math.sqrt(targetArea / sourceArea)
  const targetWidth = sourceWidth * targetScale
  const maxDimension = Math.ceil(Math.sqrt(maxPixels * 16) / 16) * 16
  let best = null

  for (let width = 16; width <= maxDimension; width += 16) {
    const idealHeight = width / sourceRatio
    const heightCandidates = new Set([
      Math.floor(idealHeight / 16) * 16,
      Math.round(idealHeight / 16) * 16,
      Math.ceil(idealHeight / 16) * 16,
    ])
    for (const height of heightCandidates) {
      if (height < 16 || validateSeedreamCustomSize(width, height, maxPixels)) continue
      const area = width * height
      const ratioError = Math.abs(Math.log((width / height) / sourceRatio))
      const areaError = Math.abs(Math.log(area / targetArea))
      const scaleError = Math.abs(Math.log(width / targetWidth))
      const score = ratioError * 8 + areaError + scaleError * 0.02
      if (!best || score < best.score) best = { width, height, score }
    }
  }

  if (!best) return { error: '无法将参考素材适配到有效的输出尺寸' }
  return {
    width: best.width,
    height: best.height,
    adjusted: best.width !== sourceWidth || best.height !== sourceHeight,
  }
}
