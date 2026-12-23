// P1-CANVAS-WORKFLOW-20261120 (P1-3): pure helpers for homogeneous multi-select batch parameter editing.
import { nodeProvider, selectionOptionId, toSelection } from './canvasProviderSelection.js'
import { imageCapabilities, imageEffectiveParams, imageResolutionOptions, imageSizePatch } from './imageGenerationRules.js'
import { canvasVideoModelParams, videoDefaults, effectiveVideoModel, isKlingModel, videoCapabilities, videoDurations, videoProviderSwitchParams, VIDEO_RATIOS } from './videoGenerationRules.js'
import {
  AUDIO_OUTPUT_FORMATS,
  AUDIO_SPEAKERS,
  AUDIO_SUBTITLE_FORMATS,
  CUPSY_AUDIO_MODELS,
  SEED_AUDIO_15,
  audioCapabilities,
  audioFormatOptions,
  audioModelLabel,
  audioSampleRateOptions,
  canvasAudioParams,
} from './generationSettings.js'

export const MIXED_VALUE = '__mixed__'
const GENERATION_KINDS = new Set(['image', 'video', 'audio'])

export const BATCH_FIELD_LABELS = Object.freeze({
  providerSelection: '接口',
  model: '模型',
  video_mode: '模式',
  ratio: '画幅',
  resolution: '分辨率',
  duration: '时长',
  generate_audio: '输出音频',
  output_format: '格式',
  watermark: '水印',
  speaker: '声线',
  sample_rate: '采样率',
  enable_subtitle: '生成字幕',
  subtitle_format: '字幕格式',
})

// Returns 'image' | 'video' | 'audio' only when 2+ nodes are selected and ALL share the same generation type.
export function homogeneousGenerationType(nodes = []) {
  if (!Array.isArray(nodes) || nodes.length < 2) return null
  const kind = nodes[0]?.type
  if (!GENERATION_KINDS.has(kind)) return null
  return nodes.every(node => node?.type === kind) ? kind : null
}

// Collapses an array of primitive values into { mixed, value }.
export function commonValue(values = []) {
  if (!values.length) return { mixed: false, value: '' }
  const first = values[0]
  return values.every(value => value === first)
    ? { mixed: false, value: first }
    : { mixed: true, value: MIXED_VALUE }
}

function intersect(lists = []) {
  const nonEmpty = lists.filter(list => Array.isArray(list) && list.length > 0)
  if (!nonEmpty.length) return []
  return nonEmpty.slice(1).reduce((acc, list) => {
    const set = new Set(list)
    return acc.filter(item => set.has(item))
  }, [...nonEmpty[0]])
}

// Compute current shared/mixed field states and safe common option sets for a homogeneous selection.
export function batchParamSummary(nodes = [], capabilities = {}) {
  const kind = homogeneousGenerationType(nodes)
  if (!kind) return null
  const providerOptions = capabilities?.[kind] || []
  const providers = nodes.map(node => nodeProvider(capabilities, node))
  const providerValue = commonValue(nodes.map((node, index) => (
    providers[index] ? providers[index].id : selectionOptionId(node.providerSelection)
  )))

  if (kind === 'video') {
    const modelLists = providers.map(p => (p?.models || []).map(m => m.id))
    const fallbackModels = providerOptions.flatMap(p => (p.models || []).map(m => m.id))
    const commonModelIds = intersect(modelLists.length && modelLists.some(l => l.length) ? modelLists : [fallbackModels])
    const modelCatalog = new Map(providerOptions.flatMap(p => (p.models || []).map(m => [m.id, m])))
    const modelOptions = commonModelIds.map(id => modelCatalog.get(id) || { id, name: id })
    const effectiveModels = nodes.map((node, index) => effectiveVideoModel(node.params?.model, providers[index]?.models))
    const specs = effectiveModels.map((id, index) => videoCapabilities(id, providers[index]?.provider)).filter(Boolean)
    const resolutions = intersect(specs.map(s => s.resolutions))
    const formats = intersect(specs.map(s => s.outputFormats || ['mp4']))
    const durations = intersect(effectiveModels.map(id => videoDurations(id)))
    return {
      kind,
      providerOptions,
      modelOptions,
      ratioOptions: VIDEO_RATIOS,
      // Kling: first/last frame only, sound always on.
      modeLocked: effectiveModels.some(isKlingModel),
      supportsAudioToggle: !effectiveModels.some(isKlingModel),
      resolutionOptions: resolutions.length ? resolutions : ['480p', '720p', '1080p'],
      formatOptions: formats.length ? formats : ['mp4'],
      durationOptions: durations.length ? durations : [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, -1],
      values: {
        providerSelection: providerValue,
        model: commonValue(effectiveModels),
        video_mode: commonValue(nodes.map(n => n.params?.video_mode || 'reference')),
        ratio: commonValue(nodes.map((n, i) => n.params?.ratio || videoDefaults(effectiveModels[i]).ratio)),
        resolution: commonValue(nodes.map(n => n.params?.resolution || '720p')),
        output_format: commonValue(nodes.map(n => n.params?.output_format || 'mp4')),
        duration: commonValue(nodes.map((n, i) => Number(n.params?.duration ?? videoDefaults(effectiveModels[i]).duration))),
        generate_audio: commonValue(nodes.map((n, i) => (n.params?.generate_audio ?? videoDefaults(effectiveModels[i]).generate_audio) ? 'true' : 'false')),
      },
    }
  }

  if (kind === 'image') {
    const specs = providers.map(p => {
      const adapter = p?.provider || p?.id || 'ark'
      return imageCapabilities(adapter, p?.capability_model || p?.model)
    })
    const ratios = intersect(specs.map(s => s.ratios.filter(r => r !== 'custom')))
    const formats = intersect(specs.map(s => s.formats))
    const effective = nodes.map((node, index) => imageEffectiveParams(providers[index]?.provider || 'ark', node.params || {}))
    const resolutions = intersect(specs.map((s, index) => imageResolutionOptions(s, effective[index].ratio)))
    return {
      kind,
      providerOptions,
      ratioOptions: ratios.length ? ratios : ['1:1', '4:3', '3:4', '16:9', '9:16'],
      resolutionOptions: resolutions.length ? resolutions : ['1K', '2K'],
      formatOptions: formats.length ? formats : ['png', 'jpeg'],
      values: {
        providerSelection: providerValue,
        ratio: commonValue(effective.map(p => p.ratio)),
        resolution: commonValue(effective.map(p => p.resolution)),
        output_format: commonValue(effective.map(p => p.output_format)),
        watermark: commonValue(effective.map(p => p.watermark === true ? 'true' : 'false')),
      },
    }
  }

  // audio
  const modelLists = providers.map(p => (p?.models || []).map(m => m.id))
  const fallbackModels = providerOptions.flatMap(p => (p.models || []).map(m => m.id))
  const commonModelIds = intersect(
    modelLists.length && modelLists.some(l => l.length)
      ? modelLists
      : [fallbackModels.length ? fallbackModels : CUPSY_AUDIO_MODELS],
  )
  const modelCatalog = new Map(providerOptions.flatMap(p => (p.models || []).map(m => [m.id, m])))
  const effectiveModelIds = commonModelIds.length ? commonModelIds : CUPSY_AUDIO_MODELS
  const modelOptions = effectiveModelIds.map(id => modelCatalog.get(id) || { id, name: audioModelLabel(id) })
  const effective = nodes.map((node, index) => canvasAudioParams(node.params || {}, providers[index]))
  const formatValueLists = effective.map(p => audioFormatOptions(p.model).map(item => item.value))
  const commonFormatValues = intersect(formatValueLists)
  const formatOptions = (commonFormatValues.length ? commonFormatValues : ['mp3', 'wav', 'ogg_opus'])
    .map(value => AUDIO_OUTPUT_FORMATS.find(item => item.value === value))
    .filter(Boolean)
  const sampleRateLists = effective.map(p => audioSampleRateOptions(p.model, p.output_format))
  const commonSampleRates = intersect(sampleRateLists)
  const sampleRateOptions = commonSampleRates.length ? commonSampleRates : [48000]
  const supportsSubtitleFormat = effective.every(p => audioCapabilities(p.model).subtitleFormats.length > 0)
  const commonSubtitleValues = supportsSubtitleFormat
    ? intersect(effective.map(p => audioCapabilities(p.model).subtitleFormats))
    : []
  const subtitleFormatOptions = commonSubtitleValues
    .map(value => AUDIO_SUBTITLE_FORMATS.find(item => item.value === value))
    .filter(Boolean)
  return {
    kind,
    providerOptions,
    modelOptions,
    speakerOptions: AUDIO_SPEAKERS,
    formatOptions,
    sampleRateOptions,
    subtitleFormatOptions,
    values: {
      providerSelection: providerValue,
      model: commonValue(effective.map(p => p.model)),
      speaker: commonValue(effective.map(p => p.speaker)),
      output_format: commonValue(effective.map(p => p.output_format)),
      sample_rate: commonValue(effective.map(p => p.sample_rate)),
      enable_subtitle: commonValue(effective.map(p => p.enable_subtitle === true ? 'true' : 'false')),
      subtitle_format: commonValue(effective.map(p => p.subtitle_format)),
    },
  }
}

// Applies a single batch change (providerSelection OR one param field) to all target nodes in one document transform.
export function applyBatchParamPatch(document, nodeIds, change, capabilities = {}) {
  const idSet = new Set(nodeIds || [])
  const targets = (document.nodes || []).filter(node => idSet.has(node.id))
  const kind = homogeneousGenerationType(targets)
  if (!kind || !change) return document

  if (change.providerOption) {
    const selection = toSelection(change.providerOption)
    if (!selection) return document
    const videoSwitch = node => {
      const params = kind === 'video' && videoProviderSwitchParams(change.providerOption, node.params)
      return params ? { params } : {}
    }
    return {
      ...document,
      nodes: document.nodes.map(node => (
        idSet.has(node.id) ? { ...node, providerSelection: selection, ...videoSwitch(node) } : node
      )),
    }
  }

  const { field, value } = change
  if (!field || value === MIXED_VALUE) return document

  return {
    ...document,
    nodes: document.nodes.map(node => {
      if (!idSet.has(node.id)) return node
      const params = node.params || {}
      if (kind === 'image' && (field === 'ratio' || field === 'resolution')) {
        const provider = nodeProvider(capabilities, node)
        const adapter = provider?.provider || provider?.id || 'ark'
        const patch = imageSizePatch(adapter, params, { [field]: value }, provider?.capability_model || provider?.model)
        return { ...node, params: { ...params, ...patch } }
      }
      if (kind === 'video' && field === 'model') {
        return { ...node, params: canvasVideoModelParams(value, params) }
      }
      if (kind === 'audio' && field === 'output_format' && value === 'ogg_opus') {
        const provider = nodeProvider(capabilities, node)
        const effectiveModel = canvasAudioParams(params, provider).model
        if (effectiveModel === SEED_AUDIO_15) {
          return { ...node, params: { ...params, output_format: value, sample_rate: 48000 } }
        }
      }
      return { ...node, params: { ...params, [field]: value } }
    }),
  }
}
