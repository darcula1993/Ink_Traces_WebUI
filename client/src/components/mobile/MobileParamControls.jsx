import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import axios from 'axios'
import useReferencePicker from './useReferencePicker.jsx'
import {
  AlertTriangle,
  ArrowLeftRight,
  AudioLines,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  CircleAlert,
  Film,
  Grid2x2,
  Image as ImageIcon,
  Library,
  LoaderCircle,
  Lock,
  Maximize2,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react'
import {
  imageCapabilities,
  imageDefaults,
  imageEffectiveParams,
  imageSizePatch,
  imageResolutionOptions,
  isSeedream55,
} from '../../lib/imageGenerationRules.js'
import {
  KLING_NOTE,
  VIDEO_AUTO_DURATION,
  VIDEO_RATIOS,
  isKlingModel,
  normalizeVideoTaskType,
  videoCapabilities as getVideoCapabilities,
  videoDurations,
  videoOutputFormatLabel,
  videoResolutionLabel,
  videoResolutionOptions,
} from '../../lib/videoGenerationRules.js'
import {
  AUDIO_OUTPUT_FORMATS,
  AUDIO_SPEAKERS,
  AUDIO_SUBTITLE_FORMATS,
  CUPSY_AUDIO_MODEL,
  CUPSY_AUDIO_MODELS,
  CUPSY_VIDEO_MODELS,
  SEEDANCE_20,
  SEEDANCE_26,
  videoModelOptions,
  videoModelLabel,
  SEED_AUDIO_15,
  alignSeedreamDimension,
  audioCapabilities,
  audioFormatOptions,
  audioModelLabel,
  audioSampleRateOptions,
  effectiveAudioModel,
  fitSeedreamSizeToReference,
  formatDimensionRatio,
} from '../../lib/generationSettings.js'
import { LIBRARY_MEDIA_URL_PATTERN } from '../../lib/referenceMedia.js'
import { persistWorkspaceBlob, workspaceImageFields } from '../../lib/useWorkspaceState.js'
import {
  VIDEO_TASK_TYPE_LABELS,
  VIDEO_TASK_TYPE_SHORT_LABELS,
  cleanProviderDisplayName,
  formatAudioSampleRateShort,
  formatRatioShortLabel,
  getRatioGlyphDimensions,
  mobileModelName,
} from './mobileShellHelpers.js'
import './mobileParams.css'

const IMAGE_EXTENSION = /\.(avif|bmp|gif|heic|heif|jpe?g|png|webp)$/i
const MAX_MOBILE_META_CACHE = 256
const mobileLibraryImageMetaCache = new Map()
let mobileRefUidSeq = 0

function rememberMobileImageMeta(url, meta) {
  if (mobileLibraryImageMetaCache.size >= MAX_MOBILE_META_CACHE) {
    const oldest = mobileLibraryImageMetaCache.keys().next().value
    if (oldest !== undefined) mobileLibraryImageMetaCache.delete(oldest)
  }
  mobileLibraryImageMetaCache.set(url, meta)
}

function isMobileImageFile(file) {
  return Boolean(file && (file.type?.startsWith('image/') || IMAGE_EXTENSION.test(file.name || '')))
}

function useHighlightScroll(containerRef, highlightSection) {
  useEffect(() => {
    if (!highlightSection || !containerRef.current) return
    const target = containerRef.current.querySelector(`[data-param-section="${highlightSection}"]`)
    if (!target) return
    const frame = requestAnimationFrame(() => {
      target.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
  }, [containerRef, highlightSection])
}

function isSingleHealthyProvider(providerSelectionState, capabilitiesReady) {
  const options = Array.isArray(providerSelectionState?.options) ? providerSelectionState.options : []
  return Boolean(
    capabilitiesReady
    && options.length === 1
    && !providerSelectionState?.staleOptionLabel
    && !providerSelectionState?.unavailableReason
  )
}

export function activeProviderShortLabel(providerSelectionState, fallback = '') {
  const options = Array.isArray(providerSelectionState?.options) ? providerSelectionState.options : []
  const current = options.find(opt => opt.id === providerSelectionState?.selectValue) || options[0]
  if (!current) return fallback
  return cleanProviderDisplayName(current.name, current.is_default).label || fallback
}

// Phone settings start as a short list of current choices. Keep the form controls
// mounted when an editor folds so changing sections never resets an in-progress edit.
const ParamGroupContext = createContext(null)

export function MobileParamForm({ compact, containerRef, testId, provider, highlight, warning, children }) {
  const fallbackRef = useRef(null)
  const formRef = containerRef || fallbackRef
  const providerProblem = provider?.staleOptionLabel || provider?.unavailableReason
  const initial = providerProblem ? 'provider' : highlight || warning || ''
  const [active, setActive] = useState(initial)
  useEffect(() => {
    if (initial) setActive(initial)
  }, [initial])
  useEffect(() => {
    if (!compact || !active) return undefined
    const frame = requestAnimationFrame(() => {
      const target = formRef.current?.querySelector('[data-param-section].is-expanded, .mp-disclosure[open]')
      target?.scrollIntoView?.({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [compact, active, formRef])
  const toggle = key => setActive(current => current === key ? '' : key)
  return (
    <div ref={formRef} className={compact ? 'mp-form is-compact' : 'mp-form'} data-testid={testId}>
      <ParamGroupContext.Provider value={compact ? { active, toggle, providerProblem } : null}>
        {children}
      </ParamGroupContext.Provider>
    </div>
  )
}

export function MobileParamSection({ sectionKey, title, valueSummary = '', highlighted = false, children }) {
  const group = useContext(ParamGroupContext)
  const id = useId()
  const expanded = group?.active === sectionKey
  const needsProvider = sectionKey === 'provider' && group?.providerProblem
  const heading = (
    <>
      <span className="mp-section-title">{title}</span>
      {needsProvider ? <span className="mp-section-alert">需重新选择</span>
        : valueSummary && <span className="mp-section-summary">{valueSummary}</span>}
    </>
  )
  return (
    <section
      data-param-section={sectionKey}
      className={['mp-section', highlighted && 'is-highlighted', expanded && 'is-expanded'].filter(Boolean).join(' ')}
    >
      {group ? (
        <>
          <button
            type="button"
            className="mp-section-head"
            data-testid={`mobile-params-edit-${sectionKey}`}
            aria-expanded={expanded}
            aria-controls={id}
            onClick={() => group.toggle(sectionKey)}
          >
            {heading}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <div id={id} hidden={!expanded} className="mp-section-controls">{children}</div>
        </>
      ) : (
        <>
          <div className="mp-section-head">{heading}</div>
          {children}
        </>
      )}
    </section>
  )
}

function MobileAdvancedDisclosure({
  title = '更多选项与接口',
  summary = '',
  defaultOpen = false,
  forceOpen = false,
  testId = 'mobile-params-more',
  children,
}) {
  const group = useContext(ParamGroupContext)
  const [open, setOpen] = useState(Boolean(defaultOpen || forceOpen))

  useEffect(() => {
    if (forceOpen || defaultOpen) setOpen(true)
  }, [forceOpen, defaultOpen])

  return (
    <details
      className="mp-disclosure"
      data-testid={testId}
      open={group ? group.active === 'more' : open}
    >
      <summary
        className="mp-disclosure-summary"
        onClick={event => {
          event.preventDefault()
          if (group) group.toggle('more')
          else setOpen(prev => !prev)
        }}
      >
        <span className="mp-disclosure-title">{title}</span>
        <span className="mp-disclosure-meta">
          {summary && <span className="mp-disclosure-value">{summary}</span>}
          <ChevronDown size={15} aria-hidden="true" className="mp-disclosure-chevron" />
        </span>
      </summary>
      <div className="mp-disclosure-body">
        <ParamGroupContext.Provider value={null}>{children}</ParamGroupContext.Provider>
      </div>
    </details>
  )
}

/* ==========================================================================
   PRIMITIVE 1: MobileProviderChips
   ========================================================================== */
export function MobileProviderChips({
  label = '生成接口',
  ariaLabel = '选择接口',
  options = [],
  value = '',
  ready = true,
  staleLabel = '',
  unavailableReason = '',
  getSubtitle = null,
  onChange,
  alertTestId = '',
}) {
  const safeOptions = Array.isArray(options) ? options : []
  const isTwoCol = safeOptions.length > 0 && safeOptions.length <= 2

  return (
    <div className="mp-provider-block">
      {!ready ? (
        <div className="mp-provider-empty" role="status">正在读取可用接口…</div>
      ) : (
        <>
          {staleLabel && (
            <div className="mp-provider-stale" role="status">
              <CircleAlert size={13} aria-hidden="true" />
              <span>{staleLabel}</span>
            </div>
          )}
          {safeOptions.length > 0 ? (
            <div
              role="radiogroup"
              aria-label={ariaLabel || label}
              className={`mp-provider-strip ${isTwoCol ? 'is-grid-2' : 'is-scrollable'}`}
            >
              {safeOptions.map(option => {
                const selected = option.id === value
                const parsed = cleanProviderDisplayName(option.name, option.is_default)
                const subtitle = getSubtitle
                  ? getSubtitle(option)
                  : (option.model || option.provider || '').toUpperCase()
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-testid={`mobile-provider-chip-${option.provider}${option.profile_id ? `-${option.profile_id}` : ''}`}
                    className={`mp-provider-chip ${selected ? 'is-active' : ''}`}
                    onClick={() => onChange?.(option.id)}
                  >
                    <span className="mp-provider-chip-top">
                      <span className="mp-provider-chip-name">{parsed.label}</span>
                      {parsed.isDefault && <span className="mp-provider-badge">默认</span>}
                      {selected && (
                        <span className="mp-provider-check" aria-hidden="true">
                          <Check size={11} strokeWidth={2.8} />
                        </span>
                      )}
                    </span>
                    <span className="mp-provider-chip-sub">
                      {subtitle}
                      {parsed.isLegacy ? ' · 原配置' : ''}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : !staleLabel ? (
            <div className="mp-provider-empty">暂无可用接口，请先在「接口管理」中配置</div>
          ) : null}
          {unavailableReason && (
            <div role="alert" data-testid={alertTestId || undefined} className="mp-inline-alert">
              <CircleAlert size={13} aria-hidden="true" />
              <span>{unavailableReason}</span>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/* ==========================================================================
   PRIMITIVE 2: MobileRatioGrid
   ========================================================================== */
export function MobileRatioGrid({
  ratios = [],
  value = '1:1',
  disabled = false,
  lockedHint = '',
  ariaLabel = '画幅比例',
  onChange,
  customConfig = null,
}) {
  const safeRatios = Array.isArray(ratios) ? ratios : []
  const columns = safeRatios.length >= 8 ? 5 : 4

  return (
    <div className="mp-ratio-block">
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        aria-disabled={disabled || undefined}
        className={`mp-ratio-grid is-cols-${columns} ${disabled ? 'is-disabled' : ''}`}
      >
        {safeRatios.map(ratio => {
          const selected = value === ratio
          const glyph = getRatioGlyphDimensions(ratio, 18)
          const label = formatRatioShortLabel(ratio)
          return (
            <button
              key={ratio}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              data-ratio={ratio}
              className={`mp-ratio-tile ${selected ? 'is-active' : ''}`}
              onClick={() => onChange?.(ratio)}
            >
              <span className="mp-ratio-glyph-box" aria-hidden="true">
                {glyph.kind === 'custom' ? (
                  <SlidersHorizontal size={14} />
                ) : glyph.kind === 'auto' ? (
                  <span
                    className="mp-ratio-rect is-auto"
                    style={{ width: glyph.width, height: glyph.height }}
                  >
                    <Sparkles size={9} />
                  </span>
                ) : (
                  <span
                    className="mp-ratio-rect"
                    style={{ width: glyph.width, height: glyph.height }}
                  />
                )}
              </span>
              <span className="mp-ratio-label">{label}</span>
            </button>
          )
        })}
      </div>

      {lockedHint && (
        <p className="mp-field-note">{lockedHint}</p>
      )}

      {value === 'custom' && customConfig && (
        <div className="mp-custom-size-panel" data-testid="mobile-custom-size-panel">
          <div className="mp-custom-inputs">
            <label className="mp-custom-field">
              <span className="mp-custom-field-label">宽度</span>
              <input
                type="number"
                inputMode="numeric"
                min="16"
                step="16"
                aria-label="自定义图片宽度"
                value={customConfig.draft?.custom_width ?? ''}
                onChange={event => customConfig.onDraftChange?.('custom_width', event.target.value)}
                onBlur={() => customConfig.onDraftCommit?.('custom_width')}
              />
            </label>
            <span className="mp-custom-times" aria-hidden="true">×</span>
            <label className="mp-custom-field">
              <span className="mp-custom-field-label">高度</span>
              <input
                type="number"
                inputMode="numeric"
                min="16"
                step="16"
                aria-label="自定义图片高度"
                value={customConfig.draft?.custom_height ?? ''}
                onChange={event => customConfig.onDraftChange?.('custom_height', event.target.value)}
                onBlur={() => customConfig.onDraftCommit?.('custom_height')}
              />
            </label>
          </div>

          <div className="mp-custom-tools">
            <button
              type="button"
              className="mp-custom-pill"
              aria-label="交换宽高"
              onClick={customConfig.onSwap}
            >
              <ArrowLeftRight size={13} aria-hidden="true" />
              <span>交换</span>
            </button>
            <button
              type="button"
              className={`mp-custom-pill ${customConfig.locked ? 'is-active' : ''}`}
              aria-label={customConfig.locked ? '解除宽高比锁定' : '锁定宽高比'}
              aria-pressed={Boolean(customConfig.locked)}
              onClick={customConfig.onToggleLock}
            >
              {customConfig.locked ? <Lock size={13} aria-hidden="true" /> : <Unlock size={13} aria-hidden="true" />}
              <span>{customConfig.locked ? '已锁定' : '锁定'}</span>
            </button>
            <button
              type="button"
              className="mp-custom-pill"
              aria-label="对齐到 16 px"
              onClick={customConfig.onAlign16}
            >
              <Grid2x2 size={13} aria-hidden="true" />
              <span>16px对齐</span>
            </button>
          </div>

          <div className="mp-custom-meta">
            <span>{formatDimensionRatio(customConfig.width, customConfig.height)}</span>
            <span>·</span>
            <span>16px 倍数 · 921600–{customConfig.maxPixels} 像素</span>
          </div>

          {Array.isArray(customConfig.references) && customConfig.references.length > 0 && (
            <div className="mp-custom-ref-match">
              <span className="mp-custom-ref-label">匹配参考图</span>
              <div className="mp-custom-ref-strip">
                {customConfig.references.map((asset, index) => (
                  <button
                    key={asset.id || index}
                    type="button"
                    className="mp-custom-ref-chip"
                    onClick={() => customConfig.onFitReference?.(asset)}
                  >
                    <span>#{index + 1}</span>
                    <span>{asset.width}×{asset.height}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {customConfig.notice && (
            <p className="mp-custom-notice" role="status">{customConfig.notice}</p>
          )}
          {customConfig.error && (
            <p className="mp-inline-alert" role="alert">
              <CircleAlert size={13} aria-hidden="true" />
              <span>{customConfig.error}</span>
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/* ==========================================================================
   PRIMITIVE 3: MobileOptionPills
   ========================================================================== */
export function MobileOptionPills({
  ariaLabel = '',
  options = [],
  value,
  disabled = false,
  layout = 'equal', // 'equal' | 'scrollable' | 'grid2' | 'grid3' | 'wrap'
  note = '',
  testIdPrefix = '',
  onChange,
}) {
  const safeOptions = Array.isArray(options) ? options : []
  const layoutClass = layout === 'scrollable'
    ? 'is-scrollable'
    : layout === 'grid2'
      ? 'is-grid-2'
      : layout === 'grid3'
        ? 'is-grid-3'
        : layout === 'wrap'
          ? 'is-wrap'
          : 'is-equal'

  return (
    <div className="mp-pills-block">
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        aria-disabled={disabled || undefined}
        className={`mp-pills ${layoutClass} ${disabled ? 'is-disabled' : ''}`}
      >
        {safeOptions.map(option => {
          const optValue = typeof option === 'object' ? option.value : option
          const optLabel = typeof option === 'object' ? option.label : String(option)
          const optDisabled = disabled || Boolean(typeof option === 'object' && option.disabled)
          const selected = value === optValue
          return (
            <button
              key={String(optValue === '' ? '__auto__' : optValue)}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={optDisabled}
              data-testid={testIdPrefix ? `${testIdPrefix}-${optValue || 'auto'}` : undefined}
              className={`mp-pill ${selected ? 'is-active' : ''}`}
              onClick={() => !optDisabled && onChange?.(optValue)}
            >
              <span className="mp-pill-text">{optLabel}</span>
            </button>
          )
        })}
      </div>
      {note && <p className="mp-field-note">{note}</p>}
    </div>
  )
}

/* ==========================================================================
   PRIMITIVE 4: MobileDurationStrip
   ========================================================================== */
export function MobileDurationStrip({
  durations = [],
  value = 5,
  includeAuto = true,
  autoLabel = '自动',
  ariaLabel = '视频时长',
  note = '',
  onChange,
}) {
  const items = [
    ...(includeAuto ? [{ value: VIDEO_AUTO_DURATION, label: autoLabel, isAuto: true }] : []),
    ...(Array.isArray(durations) ? durations.map(sec => ({ value: sec, label: `${sec}s`, isAuto: false })) : []),
  ]

  return (
    <div className="mp-duration-block">
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        className="mp-duration-strip"
      >
        {items.map(item => {
          const selected = Number(value) === Number(item.value)
          return (
            <button
              key={String(item.value)}
              type="button"
              role="radio"
              aria-checked={selected}
              data-duration={String(item.value)}
              className={`mp-duration-pill ${selected ? 'is-active' : ''} ${item.isAuto ? 'is-auto' : ''}`}
              onClick={() => onChange?.(item.value)}
            >
              {item.label}
            </button>
          )
        })}
      </div>
      {note && <p className="mp-field-note">{note}</p>}
    </div>
  )
}

/* ==========================================================================
   PRIMITIVE 5: MobileSwitchGrid
   ========================================================================== */
export function MobileSwitchGrid({ items = [] }) {
  const safeItems = Array.isArray(items) ? items.filter(Boolean) : []
  if (!safeItems.length) return null

  return (
    <div className={`mp-switch-grid ${safeItems.length === 1 ? 'is-single' : ''}`}>
      {safeItems.map(item => (
        <label
          key={item.id || item.label}
          title={item.title || undefined}
          className={`mp-switch-card ${item.checked ? 'is-checked' : ''} ${item.disabled ? 'is-disabled' : ''}`}
        >
          <span className="mp-switch-text">
            <span className="mp-switch-label">{item.label}</span>
            {item.hint && <span className="mp-switch-hint">{item.hint}</span>}
          </span>
          <input
            type="checkbox"
            role="switch"
            className="mp-switch-input"
            aria-label={item.ariaLabel || item.label}
            aria-checked={Boolean(item.checked)}
            checked={Boolean(item.checked)}
            disabled={Boolean(item.disabled)}
            onChange={event => item.onChange?.(event.target.checked)}
          />
          <span className="mp-switch-track" aria-hidden="true">
            <span className="mp-switch-thumb" />
          </span>
        </label>
      ))}
    </div>
  )
}

/* ==========================================================================
   STICKY SHEET FOOTER: Cost Estimate + Porcelain White ".btn.btn-primary"
   ========================================================================== */
export function MobileParamsSheetFooter({
  amount = '—',
  tone = 'default',
  testId = '',
  summaryTitle = '',
  details = null,
  doneLabel = '完成',
  onDone,
}) {
  const [expanded, setExpanded] = useState(false)
  const detailsId = useId()

  return (
    <div className="mp-sheet-footer">
      {expanded && details && (
        <div id={detailsId} className="mp-sheet-cost-details" role="region" aria-label="费用估算明细">
          {details}
        </div>
      )}
      <div className="mp-sheet-footer-row">
        {details ? (
          <button
            type="button"
            className="mp-sheet-cost-btn"
            aria-expanded={expanded}
            aria-controls={detailsId}
            title={summaryTitle || '点击查看费用明细'}
            onClick={() => setExpanded(prev => !prev)}
          >
            <span className="mp-sheet-cost-meta">
              <span className="mp-sheet-cost-label">预估费用</span>
              <ChevronUp size={13} aria-hidden="true" className={`mp-sheet-cost-chevron ${expanded ? 'is-open' : ''}`} />
            </span>
            <span
              data-testid={testId || undefined}
              className={`mp-sheet-cost-value ${tone === 'warn' ? 'is-warn' : tone === 'muted' ? 'is-muted' : ''}`}
            >
              {amount}
            </span>
          </button>
        ) : (
          <div className="mp-sheet-cost-btn is-static" title={summaryTitle || undefined}>
            <span className="mp-sheet-cost-label">预估费用</span>
            <span
              data-testid={testId || undefined}
              className={`mp-sheet-cost-value ${tone === 'warn' ? 'is-warn' : tone === 'muted' ? 'is-muted' : ''}`}
            >
              {amount}
            </span>
          </div>
        )}
        <button
          type="button"
          data-testid="mobile-params-done"
          className="btn btn-primary mp-sheet-done-btn"
          onClick={onDone}
        >
          {doneLabel}
        </button>
      </div>
    </div>
  )
}

/* ==========================================================================
   FORM 1: MobileImageParams (Tiered: High-freq top + Collapsible Low-freq)
   ========================================================================== */
function getImageProviderSubtitle(option) {
  const capModel = option.capability_model || option.model || ''
  const modelLabel = isSeedream55(capModel) ? 'Seedream 5.5' : 'Seedream 5.0 Pro'
  const adapterLabel = option.provider === 'cupsy' ? 'Cupsy' : 'Ark'
  return `${modelLabel} · ${adapterLabel}`
}

export function MobileImageParams({
  compact = false,
  providerSelectionState = { options: [], selectValue: '', staleOptionLabel: '', unavailableReason: '' },
  capabilitiesReady = true,
  onProviderChange,
  provider = 'ark',
  model = '',
  params = {},
  onChange,
  references = [],
  dimensions,
  issues = [],
  highlightSection = '',
}) {
  const containerRef = useRef(null)
  const [notice, setNotice] = useState('')
  useHighlightScroll(containerRef, highlightSection)

  const p = imageEffectiveParams(provider, params)
  const spec = imageCapabilities(provider, model)
  const modern = provider === 'ark' && isSeedream55(model)
  const eligible = provider === 'ark' && (modern || (references.length === 1 && references[0]?.has_alpha === true))
  const sizedRefs = (Array.isArray(references) ? references : []).filter(a => Number(a?.width) > 0 && Number(a?.height) > 0)
  const singleHealthy = isSingleHealthyProvider(providerSelectionState, capabilitiesReady)

  const safeDimensions = dimensions || {
    draft: { custom_width: String(p.custom_width), custom_height: String(p.custom_height) },
    error: '',
    sync: () => {},
    change: () => {},
    commit: () => {},
  }

  const applyPatch = patch => {
    setNotice('')
    const next = imageSizePatch(provider, params, patch, model)
    safeDimensions.sync?.(next)
    onChange?.(next)
  }

  const handleFitReference = asset => {
    const size = fitSeedreamSizeToReference(asset.width, asset.height, spec.maxPixels)
    if (size.error) {
      setNotice(size.error)
      return
    }
    applyPatch({ ratio: 'custom', custom_width: size.width, custom_height: size.height })
    setNotice(size.adjusted
      ? `参考图 ${asset.width}×${asset.height} 已适配为 ${size.width}×${size.height}`
      : `已匹配参考图尺寸 ${size.width}×${size.height}`)
  }

  const handleResetDefaults = () => {
    setNotice('')
    const defaults = imageDefaults(provider)
    safeDimensions.sync?.(defaults)
    onChange?.(defaults)
  }

  const backgroundOptions = modern
    ? [
        { value: 'auto', label: '自动', disabled: false },
        { value: 'transparent', label: '透明', disabled: false },
        { value: 'opaque', label: '不透明', disabled: false },
      ]
    : [
        { value: 'default', label: '默认', disabled: false },
        { value: 'transparent', label: '透明', disabled: !eligible },
        { value: 'opaque', label: '不透明', disabled: !eligible },
      ]

  const currentBackgroundValue = modern && p.background === 'default' ? 'auto' : p.background
  const formatOptions = spec.formats.map(fmt => ({
    value: fmt,
    label: fmt.toUpperCase(),
  }))

  const providerShort = activeProviderShortLabel(providerSelectionState, provider === 'cupsy' ? 'Cupsy' : 'BytePlus')
  const providerSectionNode = (
    <MobileParamSection
      sectionKey="provider"
      title="接口与模型"
      valueSummary={[mobileModelName(model), providerShort].filter(Boolean).join(' · ')}
      highlighted={highlightSection === 'provider'}
    >
      <MobileProviderChips
        label="图片接口"
        ariaLabel="图片端点"
        options={providerSelectionState.options}
        value={providerSelectionState.selectValue}
        ready={capabilitiesReady}
        staleLabel={providerSelectionState.staleOptionLabel}
        unavailableReason={capabilitiesReady ? providerSelectionState.unavailableReason : ''}
        getSubtitle={getImageProviderSubtitle}
        onChange={onProviderChange}
        alertTestId="image-provider-alert"
      />
    </MobileParamSection>
  )

  const moreSummary = [
    singleHealthy ? providerShort : '',
    String(p.output_format || 'png').toUpperCase(),
    p.watermark ? '含水印' : '无水印',
  ].filter(Boolean).join(' · ')
  const forceOpenMore = ['format', 'background', 'options'].includes(highlightSection) || (singleHealthy && highlightSection === 'provider')

  return (
    <MobileParamForm
      containerRef={containerRef}
      testId="mobile-image-params"
      compact={compact}
      provider={providerSelectionState}
      highlight={forceOpenMore ? 'more' : highlightSection}
      warning={issues.length ? 'more' : ''}
    >
      {!singleHealthy && providerSectionNode}

      <MobileParamSection
        sectionKey="ratio"
        title="画幅比例"
        valueSummary={p.ratio === 'custom' ? `${p.custom_width}×${p.custom_height}` : formatRatioShortLabel(p.ratio)}
        highlighted={highlightSection === 'ratio'}
      >
        <MobileRatioGrid
          ratios={spec.ratios}
          value={p.ratio}
          ariaLabel="画幅"
          onChange={ratio => applyPatch({ ratio })}
          customConfig={spec.custom ? {
            width: p.custom_width,
            height: p.custom_height,
            maxPixels: spec.maxPixels,
            draft: safeDimensions.draft,
            onDraftChange: safeDimensions.change,
            onDraftCommit: safeDimensions.commit,
            locked: p.lock_aspect_ratio,
            onToggleLock: () => applyPatch({ lock_aspect_ratio: !p.lock_aspect_ratio }),
            onSwap: () => applyPatch({ ratio: 'custom', custom_width: p.custom_height, custom_height: p.custom_width }),
            onAlign16: () => applyPatch({
              ratio: 'custom',
              custom_width: alignSeedreamDimension(p.custom_width),
              custom_height: alignSeedreamDimension(p.custom_height),
            }),
            references: sizedRefs,
            onFitReference: handleFitReference,
            notice,
            error: safeDimensions.error,
          } : null}
        />
      </MobileParamSection>

      {p.ratio !== 'custom' && spec.resolutions.length > 0 && (
        <MobileParamSection
          sectionKey="resolution"
          title="分辨率"
          valueSummary={p.resolution}
          highlighted={highlightSection === 'resolution'}
        >
          <MobileOptionPills
            ariaLabel="图片分辨率"
            options={imageResolutionOptions(spec, p.ratio).map(res => ({ value: res, label: res }))}
            value={p.resolution}
            layout="equal"
            testIdPrefix="mobile-image-res"
            onChange={resolution => applyPatch({ resolution })}
          />
        </MobileParamSection>
      )}

      <MobileAdvancedDisclosure
        title={singleHealthy ? '更多选项与接口' : '更多选项'}
        summary={moreSummary}
        defaultOpen={issues.length > 0}
        forceOpen={forceOpenMore}
        testId="mobile-image-more-options"
      >
        {singleHealthy && providerSectionNode}

        <MobileParamSection
          sectionKey="format"
          title="输出格式"
          valueSummary={String(p.output_format || 'png').toUpperCase()}
          highlighted={highlightSection === 'format'}
        >
          <MobileOptionPills
            ariaLabel="图片输出格式"
            options={formatOptions}
            value={p.output_format}
            disabled={p.background === 'transparent'}
            note={p.background === 'transparent' ? '透明背景已自动锁定为 PNG 格式' : ''}
            layout="equal"
            onChange={output_format => applyPatch({ output_format })}
          />
        </MobileParamSection>

        {provider === 'ark' && (
          <MobileParamSection
            sectionKey="background"
            title="图片背景"
            highlighted={highlightSection === 'background'}
          >
            <MobileOptionPills
              ariaLabel="图片背景"
              options={backgroundOptions}
              value={currentBackgroundValue}
              disabled={!eligible && p.background === 'default'}
              note={eligible ? '透明背景自动使用 PNG 输出' : '需要一张带 Alpha 通道的参考图才能控制背景'}
              layout="equal"
              onChange={background => applyPatch({
                background,
                ...(background === 'transparent' ? { output_format: 'png' } : {}),
              })}
            />
          </MobileParamSection>
        )}

        <MobileParamSection sectionKey="options" title="附加选项">
          <MobileSwitchGrid
            items={[
              {
                id: 'image-watermark',
                label: '添加水印',
                hint: p.watermark ? '已开启' : '无水印',
                checked: p.watermark === true,
                onChange: watermark => applyPatch({ watermark }),
              },
            ]}
          />
        </MobileParamSection>
      </MobileAdvancedDisclosure>

      {issues.length > 0 && (
        <div className="mp-issues-box" role="alert" data-testid="mobile-image-issues">
          <div className="mp-issues-list">
            {issues.map(issue => (
              <p key={issue} className="mp-issues-line">
                <CircleAlert size={13} aria-hidden="true" />
                <span>{issue}</span>
              </p>
            ))}
          </div>
          <button
            type="button"
            className="mp-reset-btn"
            data-testid="mobile-image-reset-defaults"
            onClick={handleResetDefaults}
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>重设为默认参数</span>
          </button>
        </div>
      )}
    </MobileParamForm>
  )
}

/* ==========================================================================
   FORM 2: MobileVideoParams (Tiered: High-freq top + Collapsible Low-freq)
   ========================================================================== */
export function getVideoProviderSubtitle(option) {
  if (option.provider === 'kling') return 'Kling 4.5 · Kling 官方'
  if (option.provider === 'cupsy') return 'Seedance 2.5 / 2.6 · Cupsy'
  return 'Seedance 2.0 / 2.5 · Ark'
}

export function MobileVideoParams({
  compact = false,
  providerSelectionState = { options: [], selectValue: '', staleOptionLabel: '', unavailableReason: '' },
  capabilitiesReady = true,
  onProviderChange,
  provider = 'ark',
  model = SEEDANCE_20,
  onModelChange,
  mode = 'keyframe',
  onModeChange,
  ratio = 'adaptive',
  ratioLocked = false,
  onRatioChange,
  resolution = '720p',
  onResolutionChange,
  duration = 5,
  onDurationChange,
  taskType = 'auto',
  onTaskTypeChange,
  audio = true,
  onAudioChange,
  fast = false,
  fastAvailable = false,
  onFastChange,
  outputFormat = 'mp4',
  onOutputFormatChange,
  watermark = false,
  onWatermarkChange,
  returnLastFrame = false,
  onReturnLastFrameChange,
  hasReadyReferenceVideo = false,
  guardrail = null,
  onSwitchAdaptive,
  highlightSection = '',
}) {
  const containerRef = useRef(null)
  useHighlightScroll(containerRef, highlightSection)

  const supportsAdaptiveFrames = CUPSY_VIDEO_MODELS.includes(model)
  const isKling = isKlingModel(model)
  const caps = getVideoCapabilities(model, provider) || { resolutions: ['480p', '720p', '1080p'], outputFormats: ['mp4'], minDuration: 4, maxDuration: 15 }
  const allowedFormats = caps.outputFormats || ['mp4']
  const durationChoices = videoDurations(model).filter(v => v !== VIDEO_AUTO_DURATION)
  const normalizedTaskType = normalizeVideoTaskType(taskType)
  const singleHealthy = isSingleHealthyProvider(providerSelectionState, capabilitiesReady)

  const modelOptions = videoModelOptions(provider)

  const modeOptions = [
    { value: 'keyframe', label: '首尾帧' },
    ...(isKling ? [] : [{ value: 'reference', label: '全能参考' }]),
  ]

  const taskTypeOptions = [
    { value: 'auto', label: VIDEO_TASK_TYPE_LABELS.auto },
    { value: 'reference', label: VIDEO_TASK_TYPE_LABELS.reference },
    { value: 'edit', label: VIDEO_TASK_TYPE_LABELS.edit },
    { value: 'extend', label: VIDEO_TASK_TYPE_LABELS.extend },
  ]

  const switchItems = isKling ? [] : [
    {
      id: 'video-audio',
      label: '输出音频',
      hint: audio ? '同步配音/音效' : '静音视频',
      checked: Boolean(audio),
      onChange: onAudioChange,
    },
    ...(model === SEEDANCE_26 ? [{
      id: 'video-watermark',
      label: '视频水印',
      checked: watermark,
      onChange: onWatermarkChange,
    }] : []),
    ...(provider === 'ark' ? [{
      id: 'video-return-last-frame',
      label: '返回尾帧',
      hint: returnLastFrame ? '输出尾帧图' : '不返回',
      checked: Boolean(returnLastFrame),
      onChange: onReturnLastFrameChange,
    }] : []),
    ...(!supportsAdaptiveFrames ? [{
      id: 'video-fast',
      label: '快速模式',
      hint: !fastAvailable ? '未配置' : fast ? '已开启 · 仅 480p、720p' : '标准速度',
      title: fastAvailable ? '' : '需要配置 Ark Fast endpoint ID',
      checked: Boolean(fast),
      disabled: !fastAvailable,
      onChange: onFastChange,
    }] : []),
  ]

  const providerShort = activeProviderShortLabel(providerSelectionState, isKling ? 'Kling' : provider === 'cupsy' ? 'Cupsy' : 'BytePlus')
  const providerSectionNode = (
    <MobileParamSection
      sectionKey="provider"
      title="接口"
      valueSummary={providerShort}
      highlighted={highlightSection === 'provider'}
    >
      <MobileProviderChips
        label="视频接口"
        ariaLabel="视频端点"
        options={providerSelectionState.options}
        value={providerSelectionState.selectValue}
        ready={capabilitiesReady}
        staleLabel={providerSelectionState.staleOptionLabel}
        unavailableReason={capabilitiesReady ? providerSelectionState.unavailableReason : ''}
        getSubtitle={getVideoProviderSubtitle}
        onChange={onProviderChange}
        alertTestId="video-provider-alert"
      />
    </MobileParamSection>
  )

  const moreSummary = [
    singleHealthy ? providerShort : '',
    allowedFormats.length > 1 ? videoOutputFormatLabel(outputFormat || 'mp4') : '',
    isKling || audio ? '有声' : '静音',
    provider === 'ark' && returnLastFrame ? '返回尾帧' : '',
  ].filter(Boolean).join(' · ')
  const forceOpenMore = ['format', 'options'].includes(highlightSection) || (singleHealthy && highlightSection === 'provider')

  return (
    <MobileParamForm
      containerRef={containerRef}
      testId="mobile-video-params"
      compact={compact}
      provider={providerSelectionState}
      highlight={forceOpenMore ? 'more' : highlightSection}
      warning={guardrail ? 'ratio' : ''}
    >
      {!singleHealthy && providerSectionNode}

      <MobileParamSection
        sectionKey="model"
        title="模型"
        valueSummary={modelOptions.find(option => option.value === model)?.label || model}
        highlighted={highlightSection === 'model'}
      >
        <MobileOptionPills
          ariaLabel="视频模型"
          options={modelOptions}
          value={model}
          layout="equal"
          onChange={onModelChange}
        />
      </MobileParamSection>

      <MobileParamSection
        sectionKey="mode"
        title="生成模式"
        valueSummary={modeOptions.find(option => option.value === mode)?.label || mode}
        highlighted={highlightSection === 'mode'}
      >
        <MobileOptionPills
          ariaLabel="视频生成模式"
          note={isKling ? KLING_NOTE : ''}
          options={modeOptions}
          value={mode}
          layout="equal"
          onChange={onModeChange}
        />
      </MobileParamSection>

      {provider === 'cupsy' && (
        <MobileParamSection
          sectionKey="taskType"
          title="任务类型"
          valueSummary={VIDEO_TASK_TYPE_LABELS[normalizedTaskType]}
          highlighted={highlightSection === 'taskType'}
        >
          <MobileOptionPills
            ariaLabel="任务类型"
            options={taskTypeOptions}
            value={normalizedTaskType}
            disabled={mode === 'keyframe'}
            note={mode === 'keyframe' ? '仅全能参考模式可用任务类型；切换模式后即可选择' : ''}
            layout="equal"
            testIdPrefix="mobile-video-task-type"
            onChange={nextType => onTaskTypeChange?.(normalizeVideoTaskType(nextType))}
          />
        </MobileParamSection>
      )}

      <MobileParamSection
        sectionKey="ratio"
        title="画幅比例"
        valueSummary={formatRatioShortLabel(ratio)}
        highlighted={highlightSection === 'ratio'}
      >
        <MobileRatioGrid
          ratios={VIDEO_RATIOS}
          value={ratio}
          disabled={ratioLocked}
          lockedHint={ratioLocked ? `${videoModelLabel(model)} 首尾帧模式自动保持首帧比例` : ''}
          ariaLabel="视频画幅"
          onChange={onRatioChange}
        />
        {guardrail && (
          <div
            className={`mp-guardrail ${guardrail.required ? 'is-required' : ''}`}
            role="status"
            data-testid="video-adaptive-guardrail"
            data-severity={guardrail.required ? 'required' : 'advisory'}
            data-reason={guardrail.reason}
          >
            <div className="mp-guardrail-head">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>{guardrail.message}</span>
            </div>
            <button
              type="button"
              className="mp-guardrail-btn"
              data-testid="video-switch-adaptive"
              onClick={onSwitchAdaptive}
            >
              {guardrail.actionLabel}
            </button>
          </div>
        )}
      </MobileParamSection>

      <MobileParamSection
        sectionKey="duration"
        title="时长"
        valueSummary={duration === VIDEO_AUTO_DURATION ? '自动' : `${duration}s`}
        highlighted={highlightSection === 'duration'}
      >
        <MobileDurationStrip
          durations={durationChoices}
          value={duration}
          includeAuto
          autoLabel="自动"
          note={supportsAdaptiveFrames && mode === 'reference' && hasReadyReferenceVideo && (provider !== 'cupsy' || normalizedTaskType === 'edit')
            ? `${videoModelLabel(model)} 视频编辑需选择「自动」以跟随输入视频时长`
            : ''}
          onChange={onDurationChange}
        />
      </MobileParamSection>

      <MobileParamSection
        sectionKey="resolution"
        title="分辨率"
        valueSummary={videoResolutionLabel(resolution)}
        highlighted={highlightSection === 'resolution'}
      >
        <MobileOptionPills
          ariaLabel="视频分辨率"
          options={videoResolutionOptions(caps.resolutions, !supportsAdaptiveFrames && !isKling && fast).map(res => ({ value: res, label: videoResolutionLabel(res) }))}
          value={resolution}
          layout="equal"
          onChange={onResolutionChange}
        />
      </MobileParamSection>

      {(singleHealthy || allowedFormats.length > 1 || switchItems.length > 0) && <MobileAdvancedDisclosure
        title={singleHealthy ? '更多选项与接口' : '更多选项'}
        summary={moreSummary}
        defaultOpen={Boolean(guardrail)}
        forceOpen={forceOpenMore}
        testId="mobile-video-more-options"
      >
        {singleHealthy && providerSectionNode}

        {allowedFormats.length > 1 && (
          <MobileParamSection
            sectionKey="format"
            title="输出格式"
            valueSummary={videoOutputFormatLabel(outputFormat || 'mp4')}
            highlighted={highlightSection === 'format'}
          >
            <MobileOptionPills
              ariaLabel="视频输出格式"
              options={allowedFormats.map(fmt => ({ value: fmt, label: videoOutputFormatLabel(fmt) }))}
              value={outputFormat || 'mp4'}
              layout="equal"
              onChange={onOutputFormatChange}
            />
          </MobileParamSection>
        )}

        {switchItems.length > 0 && <MobileParamSection sectionKey="options" title="附加选项">
          <MobileSwitchGrid items={switchItems} />
        </MobileParamSection>}
      </MobileAdvancedDisclosure>}
    </MobileParamForm>
  )
}

/* ==========================================================================
   FORM 3: MobileAudioParams (Tiered: High-freq top + Collapsible Low-freq)
   ========================================================================== */
function getAudioProviderSubtitle(option) {
  return option.model ? audioModelLabel(option.model) : audioModelLabel(CUPSY_AUDIO_MODEL)
}

export function MobileAudioParams({
  compact = false,
  providerSelectionState = { options: [], selectValue: '', staleOptionLabel: '', unavailableReason: '' },
  capabilitiesReady = true,
  onProviderChange,
  model = CUPSY_AUDIO_MODEL,
  modelOptions = null,
  onModelChange,
  speaker = '',
  speakerBlocked = false,
  onSpeakerChange,
  outputFormat = 'mp3',
  onOutputFormatChange,
  sampleRate = 48000,
  onSampleRateChange,
  enableSubtitle = true,
  onEnableSubtitleChange,
  subtitleFormat = 'srt',
  onSubtitleFormatChange,
  watermark = false,
  onWatermarkChange,
  issue = '',
  highlightSection = '',
}) {
  const containerRef = useRef(null)
  useHighlightScroll(containerRef, highlightSection)

  const effectiveModel = effectiveAudioModel(model)
  const spec = audioCapabilities(effectiveModel)
  const is15 = effectiveModel === SEED_AUDIO_15
  const resolvedModelOptions = (Array.isArray(modelOptions) && modelOptions.length
    ? modelOptions
    : CUPSY_AUDIO_MODELS.map(id => ({ id, name: audioModelLabel(id) }))
  ).map(opt => ({
    value: opt.id || opt.value,
    label: opt.name || opt.label || audioModelLabel(opt.id || opt.value),
  }))
  const formatOptions = audioFormatOptions(effectiveModel)
  const sampleRateOptions = audioSampleRateOptions(effectiveModel, outputFormat)
  const oggOpusLocked = Boolean(outputFormat === 'ogg_opus' && spec.oggOpusSampleRate)
  const activeSpeaker = speakerBlocked ? '' : speaker
  const speakerLabel = AUDIO_SPEAKERS.find(item => item.value === activeSpeaker)?.label || '模型自动'
  const singleHealthy = isSingleHealthyProvider(providerSelectionState, capabilitiesReady)

  const providerShort = activeProviderShortLabel(providerSelectionState, 'Cupsy')
  const providerSectionNode = (
    <MobileParamSection
      sectionKey="provider"
      title="接口"
      valueSummary={providerShort}
      highlighted={highlightSection === 'provider'}
    >
      <MobileProviderChips
        label="音频接口"
        ariaLabel="音频端点"
        options={providerSelectionState.options}
        value={providerSelectionState.selectValue}
        ready={capabilitiesReady}
        staleLabel={providerSelectionState.staleOptionLabel}
        unavailableReason={capabilitiesReady ? providerSelectionState.unavailableReason : ''}
        getSubtitle={getAudioProviderSubtitle}
        onChange={onProviderChange}
        alertTestId="audio-provider-alert"
      />
    </MobileParamSection>
  )

  const moreSummary = [
    singleHealthy ? providerShort : '',
    watermark ? '可听水印' : '无水印',
  ].filter(Boolean).join(' · ')
  const forceOpenMore = highlightSection === 'options' || (singleHealthy && highlightSection === 'provider')

  return (
    <MobileParamForm
      containerRef={containerRef}
      testId="mobile-audio-params"
      compact={compact}
      provider={providerSelectionState}
      highlight={forceOpenMore ? 'more' : highlightSection}
      warning={issue ? 'more' : ''}
    >
      {!singleHealthy && providerSectionNode}

      <MobileParamSection
        sectionKey="model"
        title="模型"
        valueSummary={spec.label}
        highlighted={highlightSection === 'model'}
      >
        <MobileOptionPills
          ariaLabel="音频模型"
          options={resolvedModelOptions}
          value={effectiveModel}
          layout="equal"
          testIdPrefix="mobile-audio-model"
          onChange={onModelChange}
        />
      </MobileParamSection>

      <MobileParamSection
        sectionKey="format"
        title="输出格式"
        valueSummary={AUDIO_OUTPUT_FORMATS.find(item => item.value === outputFormat)?.label || String(outputFormat).toUpperCase()}
        highlighted={highlightSection === 'format'}
      >
        <MobileOptionPills
          ariaLabel="音频输出格式"
          options={formatOptions}
          value={outputFormat}
          note={outputFormat === 'pcm' ? 'PCM 原始音频不支持浏览器直接播放，生成后请下载到本地使用' : ''}
          layout={formatOptions.length > 3 ? 'grid2' : 'equal'}
          testIdPrefix="mobile-audio-format"
          onChange={onOutputFormatChange}
        />
      </MobileParamSection>

      <MobileParamSection
        sectionKey="sampleRate"
        title="采样率"
        valueSummary={formatAudioSampleRateShort(sampleRate)}
        highlighted={highlightSection === 'sampleRate'}
      >
        <MobileOptionPills
          ariaLabel="音频采样率"
          options={sampleRateOptions.map(rate => ({
            value: rate,
            label: formatAudioSampleRateShort(rate),
          }))}
          value={Number(sampleRate)}
          disabled={oggOpusLocked}
          note={oggOpusLocked ? 'Seed Audio 1.5 的 OGG Opus 固定使用 48 kHz' : ''}
          layout={sampleRateOptions.length === 1 ? 'equal' : 'grid3'}
          onChange={rate => onSampleRateChange?.(Number(rate))}
        />
      </MobileParamSection>

      <MobileParamSection
        sectionKey="subtitle"
        title="字幕"
        valueSummary={enableSubtitle ? (is15 ? String(subtitleFormat || 'srt').toUpperCase() : '已开启') : '关闭'}
        highlighted={highlightSection === 'subtitle'}
      >
        <MobileSwitchGrid
          items={[
            {
              id: 'audio-subtitle',
              label: '生成字幕',
              hint: enableSubtitle ? '输出时间轴字幕' : '仅音频',
              checked: Boolean(enableSubtitle),
              onChange: onEnableSubtitleChange,
            },
          ]}
        />
        {is15 && enableSubtitle && (
          <div className="mp-sub-field" data-testid="mobile-audio-subtitle-format">
            <div className="mp-section-head">
              <span className="mp-section-title">字幕格式</span>
              <span className="mp-section-summary">{String(subtitleFormat || 'srt').toUpperCase()}</span>
            </div>
            <MobileOptionPills
              ariaLabel="字幕格式"
              options={AUDIO_SUBTITLE_FORMATS}
              value={subtitleFormat || 'srt'}
              layout="equal"
              testIdPrefix="mobile-audio-subtitle-fmt"
              onChange={onSubtitleFormatChange}
            />
          </div>
        )}
      </MobileParamSection>

      <MobileParamSection
        sectionKey="speaker"
        title="预设声线"
        valueSummary={speakerBlocked ? '已互斥禁用' : speakerLabel}
        highlighted={highlightSection === 'speaker'}
      >
        <MobileOptionPills
          ariaLabel="音频预设声线"
          options={AUDIO_SPEAKERS}
          value={activeSpeaker}
          disabled={speakerBlocked}
          note={speakerBlocked ? '预设声线不能与图片参考同时使用；切换为纯文本或音频参考后可用' : ''}
          layout="scrollable"
          testIdPrefix="mobile-audio-speaker"
          onChange={onSpeakerChange}
        />
      </MobileParamSection>

      <MobileAdvancedDisclosure
        title={singleHealthy ? '更多选项与接口' : '更多选项'}
        summary={moreSummary}
        defaultOpen={Boolean(issue)}
        forceOpen={forceOpenMore}
        testId="mobile-audio-more-options"
      >
        {singleHealthy && providerSectionNode}

        <MobileParamSection sectionKey="options" title="附加选项">
          <MobileSwitchGrid
            items={[
              {
                id: 'audio-watermark',
                label: '可听水印',
                hint: watermark ? '已开启' : '无水印',
                checked: Boolean(watermark),
                onChange: onWatermarkChange,
              },
            ]}
          />
          <p className="mp-field-note">
            时长由内容决定，最长 {spec.maxDurationSeconds} 秒，提示词上限 {spec.maxPromptChars.toLocaleString('en-US')} 字。
          </p>
        </MobileParamSection>
      </MobileAdvancedDisclosure>

      {issue && (
        <div className="mp-inline-alert" role="alert" data-testid="mobile-audio-issue">
          <CircleAlert size={13} aria-hidden="true" />
          <span>{issue}</span>
        </div>
      )}
    </MobileParamForm>
  )
}

/* ==========================================================================
   COMPACT MOBILE REFERENCE STRIPS — MOBILE-APP-V3 SLIM CAPSULE EDITION
   ========================================================================== */
export function MobileImageRefsStrip({
  phone = false,
  uploadedImages: rawImages,
  setUploadedImages,
  createPreviewUrl,
  onPreview,
  onOpenLibrary,
  maxImages = 10,
}) {
  const uploadedImages = Array.isArray(rawImages) ? rawImages : []
  const fileInputRef = useRef(null)
  const attemptedFiles = useRef(new WeakSet())
  const attemptedMetadata = useRef(new Set())
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const uploadImage = useCallback(image => {
    attemptedFiles.current.add(image.file)
    persistWorkspaceBlob('img_tabs', image.file, image.name).then(asset => {
      setUploadedImages(current => current.map(item => item.file === image.file
        ? { ...item, ...workspaceImageFields(asset), file: null, uploadError: false }
        : item))
    }).catch(() => {
      setUploadedImages(current => current.map(item => item.file === image.file
        ? { ...item, uploadError: true }
        : item))
    })
  }, [setUploadedImages])

  useEffect(() => {
    uploadedImages.forEach(image => {
      if (image.file instanceof Blob && !image.uploadError && !attemptedFiles.current.has(image.file)) {
        uploadImage(image)
      }
    })
  }, [uploadedImages, uploadImage])

  useEffect(() => {
    uploadedImages.forEach(image => {
      if (image.file || typeof image.hasAlpha === 'boolean') return
      const url = typeof image.preview === 'string' ? image.preview : ''
      if (!LIBRARY_MEDIA_URL_PATTERN.test(url)) return
      const cached = mobileLibraryImageMetaCache.get(url)
      if (cached) {
        setUploadedImages(current => current.map(item => (
          item.preview === url && typeof item.hasAlpha !== 'boolean'
            ? {
                ...item,
                hasAlpha: cached.hasAlpha,
                ...(item.width > 0 ? {} : cached.width > 0 ? { width: cached.width } : {}),
                ...(item.height > 0 ? {} : cached.height > 0 ? { height: cached.height } : {}),
              }
            : item
        )))
        return
      }
      if (attemptedMetadata.current.has(url)) return
      attemptedMetadata.current.add(url)
      axios.get(`${url}/metadata`).then(response => {
        const meta = response.data?.metadata
        if (!meta || typeof meta.has_alpha !== 'boolean') return
        const resolved = {
          hasAlpha: meta.has_alpha,
          width: Number(meta.width) > 0 ? Number(meta.width) : undefined,
          height: Number(meta.height) > 0 ? Number(meta.height) : undefined,
        }
        rememberMobileImageMeta(url, resolved)
        if (!mountedRef.current) return
        setUploadedImages(current => current.map(item => (
          item.preview === url && typeof item.hasAlpha !== 'boolean'
            ? {
                ...item,
                hasAlpha: resolved.hasAlpha,
                ...(item.width > 0 ? {} : resolved.width ? { width: resolved.width } : {}),
                ...(item.height > 0 ? {} : resolved.height ? { height: resolved.height } : {}),
              }
            : item
        )))
      }).catch(() => {})
    })
  }, [uploadedImages, setUploadedImages])

  const processFiles = useCallback(files => {
    const imageFiles = Array.from(files || []).filter(isMobileImageFile)
    if (!imageFiles.length) return
    const additions = imageFiles.slice(0, maxImages).map(file => ({
      uid: `mimg-${Date.now()}-${++mobileRefUidSeq}`,
      file,
      preview: createPreviewUrl(file),
      name: file.name,
      hasAlpha: null,
    }))
    setUploadedImages(current => [...current, ...additions.slice(0, Math.max(0, maxImages - current.length))])
  }, [createPreviewUrl, maxImages, setUploadedImages])

  useEffect(() => {
    const handlePaste = event => {
      const files = []
      for (const item of event.clipboardData?.items || []) {
        if (item.type?.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) files.push(file)
        }
      }
      if (files.length > 0) processFiles(files)
    }
    document.addEventListener('paste', handlePaste)
    return () => document.removeEventListener('paste', handlePaste)
  }, [processFiles])

  const recordDimensions = useCallback((image, width, height) => {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return
    if (Number(image.width) > 0 && Number(image.height) > 0) return
    setUploadedImages(current => current.map(item => (
      item === image || (image.preview && item.preview === image.preview)
        ? { ...item, width, height }
        : item
    )))
  }, [setUploadedImages])

  const moveImageLeft = useCallback(index => {
    if (index <= 0) return
    setUploadedImages(current => {
      if (index >= current.length) return current
      const next = [...current]
      const [moved] = next.splice(index, 1)
      next.splice(index - 1, 0, moved)
      return next
    })
  }, [setUploadedImages])

  const hasImages = uploadedImages.length > 0

  const first = uploadedImages[0]
  const picker = useReferencePicker({
    phone, onOpenLibrary, count: uploadedImages.length,
    thumbnail: first?.thumbnail || first?.preview,
    uploading: uploadedImages.some(item => item.file instanceof Blob && !item.uploadError),
    error: uploadedImages.some(item => item.uploadError),
  })
  return picker.wrap(
    <div className={`mobile-compact-refs-card is-image ${hasImages ? 'has-items' : 'is-empty'}`} data-testid="mobile-image-refs-strip">
      <input
        ref={fileInputRef}
        aria-label="选择参考图片"
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={event => {
          processFiles(event.target.files)
          event.target.value = ''
        }}
      />
      {!hasImages ? (
        <div className="mobile-refs-empty-row" role="group" aria-label="参考图片">
          <button
            type="button"
            className="mobile-ref-empty-btn is-add"
            aria-label="添加参考图片"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImageIcon size={16} aria-hidden="true" />
            <span>上传参考图</span>
          </button>
          <button
            type="button"
            className="mobile-ref-empty-btn is-lib"
            data-testid="mobile-refs-library-btn"
            onClick={picker.openLibrary}
          >
            <Library size={14} aria-hidden="true" />
            <span>素材库</span>
          </button>
        </div>
      ) : (
        <div className="mobile-image-refs-row" role="group" aria-label="参考图片">
          <div className="mobile-refs-rail is-compact">
            {uploadedImages.map((img, index) => {
              const uploading = img.file instanceof Blob && !img.uploadError
              return (
                <div key={img.uid || img.preview || index} className="mobile-ref-thumb is-48" data-testid={`image-reference-item-${index}`}>
                  <button
                    type="button"
                    className="mobile-ref-thumb-btn"
                    aria-label={`打开参考图片 ${index + 1}`}
                    aria-description={img.hasAlpha ? '包含 Alpha 通道' : undefined}
                    onClick={() => onPreview?.({ type: 'image', src: img.preview, name: img.name || `参考图片 ${index + 1}` })}
                  >
                    <img
                      src={img.thumbnail || img.preview}
                      alt={`参考图片 ${index + 1}`}
                      onLoad={event => {
                        if (!img.thumbnail) recordDimensions(img, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)
                      }}
                    />
                  </button>
                  {uploading && (
                    <span className="mobile-ref-uploading" role="status" aria-label="上传中">
                      <LoaderCircle size={14} className="mts-spin" aria-hidden="true" />
                    </span>
                  )}
                  {img.uploadError && (
                    <button
                      type="button"
                      className="mobile-ref-retry"
                      aria-label={`重试上传参考图片 ${index + 1}`}
                      onClick={() => {
                        setUploadedImages(current => current.map(item => item.file === img.file ? { ...item, uploadError: false } : item))
                        uploadImage(img)
                      }}
                    >
                      <RotateCw size={11} />
                      {phone && <span>重试</span>}
                    </button>
                  )}
                  {uploadedImages.length > 1 && index > 0 && (
                    <button
                      type="button"
                      className="mobile-ref-move"
                      aria-label={`前移参考图片 ${index + 1}`}
                      title="前移顺序"
                      onClick={() => moveImageLeft(index)}
                    >
                      <ChevronLeft size={11} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="mobile-ref-del"
                    aria-label={`删除参考图片 ${index + 1}`}
                    onClick={() => setUploadedImages(current => current.filter((_, i) => i !== index))}
                  >
                    <X size={10} />
                  </button>
                  <span className="mobile-ref-badge" aria-hidden="true">
                    {index + 1}{img.hasAlpha && ' α'}
                  </span>
                </div>
              )
            })}
          </div>
          {uploadedImages.length < maxImages && (
            <button
              type="button"
              className="mobile-ref-add-tile is-48"
              aria-label="添加参考图片"
              onClick={() => fileInputRef.current?.click()}
            >
              <Plus size={16} aria-hidden="true" />
              <span>{uploadedImages.length}/{maxImages}</span>
            </button>
          )}

          <button
            type="button"
            className="mobile-ref-library-pill is-compact"
            data-testid="mobile-refs-library-btn"
            onClick={picker.openLibrary}
          >
            <Library size={14} aria-hidden="true" />
            <span>素材库</span>
          </button>
        </div>
      )}
    </div>
  )
}

export function MobileVideoRefsStrip({
  phone = false,
  mode = 'keyframe',
  onModeChange,
  isCupsy = false,
  keyframeOnly = false,
  taskType = 'auto',
  onTaskTypeChange,
  firstFrame = null,
  lastFrame = null,
  onSetKeyframe,
  onClearKeyframe,
  onSwapKeyframes = null,
  refImages = [],
  refVideos = [],
  refAudios = [],
  maxRefImages = 9,
  maxRefVideos = 3,
  maxRefAudios = 3,
  onAddRefImages,
  onRemoveRefImage,
  onMoveRefImage = null,
  onAddRefVideos,
  onRemoveRefVideo,
  onMoveRefVideo = null,
  onAddRefAudios,
  onRemoveRefAudio,
  onMoveRefAudio = null,
  onPreview,
  onOpenLibrary,
}) {
  const normalizedTaskType = normalizeVideoTaskType(taskType)
  const canSwapKeyframes = Boolean(firstFrame || lastFrame)

  const isKeyframe = mode === 'keyframe'
  const cover = isKeyframe ? firstFrame || lastFrame : refImages[0]
  const picker = useReferencePicker({
    phone, onOpenLibrary,
    count: isKeyframe ? Number(Boolean(firstFrame)) + Number(Boolean(lastFrame))
      : refImages.length + refVideos.length + refAudios.length,
    kind: cover ? 'image' : refVideos.length ? 'video' : 'audio',
    thumbnail: cover?.thumbnail || cover?.preview || (!isKeyframe && refVideos[0]?.thumbnail),
    uploading: !isKeyframe && refVideos.some(item => item.uploading),
  })
  return picker.wrap(
    <div className="mobile-compact-refs-card is-video" data-testid="mobile-video-refs-strip">
      <div className="mobile-video-refs-head">
        <div className="mobile-mini-segment" role="radiogroup" aria-label="视频生成模式">
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'keyframe'}
            data-testid="mobile-video-mode-keyframe"
            className={`mobile-mini-seg-btn ${mode === 'keyframe' ? 'is-active' : ''}`}
            onClick={() => onModeChange?.('keyframe')}
          >
            首尾帧
          </button>
          {!keyframeOnly && <button
            type="button"
            role="radio"
            aria-checked={mode === 'reference'}
            data-testid="mobile-video-mode-reference"
            className={`mobile-mini-seg-btn ${mode === 'reference' ? 'is-active' : ''}`}
            onClick={() => onModeChange?.('reference')}
          >
            全能参考
          </button>}
        </div>
        <button
          type="button"
          className="mobile-refs-head-lib-btn"
          data-testid="mobile-refs-library-btn"
          onClick={picker.openLibrary}
        >
          <Library size={16} aria-hidden="true" />
          <span>素材库</span>
        </button>
      </div>

      {isCupsy && mode === 'reference' && (
        <div
          className="mobile-video-tasktype-row"
          role="radiogroup"
          aria-label="快捷任务类型"
          data-testid="mobile-video-task-type-quick"
        >
          {['auto', 'reference', 'edit', 'extend'].map(type => {
            const active = normalizedTaskType === type
            return (
              <button
                key={type}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`mobile-quick-task-type-${type}`}
                className={`mobile-tasktype-chip ${active ? 'is-active' : ''}`}
                onClick={() => onTaskTypeChange?.(type)}
              >
                {VIDEO_TASK_TYPE_SHORT_LABELS[type]}
              </button>
            )
          })}
        </div>
      )}

      {mode === 'keyframe' ? (
        <div className="mobile-keyframes-row is-compact">
          {/* First frame */}
          <div className="mobile-keyframe-slot" data-testid="video-first-frame-drop-zone">
            {firstFrame ? (
              <div className="mobile-keyframe-filled">
                <button
                  type="button"
                  className="mobile-ref-thumb-btn"
                  aria-label="打开首帧全图"
                  onClick={() => onPreview?.({ type: 'image', src: firstFrame.preview, name: firstFrame.file?.name || '首帧' })}
                >
                  <img src={firstFrame.thumbnail || firstFrame.preview} alt="首帧" />
                  <Maximize2 size={10} className="mobile-keyframe-zoom" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="mobile-ref-del"
                  aria-label="删除首帧"
                  onClick={() => onClearKeyframe?.('firstFrame')}
                >
                  <X size={10} />
                </button>
                <span className="mobile-keyframe-tag">首帧</span>
              </div>
            ) : (
              <label className="mobile-keyframe-empty">
                <Plus size={14} aria-hidden="true" />
                <span>首帧</span>
                <input
                  aria-label="上传首帧"
                  type="file"
                  accept="image/*"
                  className="mobile-file-control"
                  onChange={event => {
                    onSetKeyframe?.('firstFrame', event.target.files)
                    event.target.value = ''
                  }}
                />
              </label>
            )}
          </div>

          {/* One-tap swap first/last keyframes */}
          <button
            type="button"
            className="mobile-keyframe-swap-btn"
            data-testid="mobile-keyframe-swap"
            aria-label="互换首尾帧"
            title="互换首尾帧"
            disabled={!canSwapKeyframes}
            onClick={() => onSwapKeyframes?.()}
          >
            <ArrowLeftRight size={14} aria-hidden="true" />
          </button>

          {/* Last frame */}
          <div className="mobile-keyframe-slot" data-testid="video-last-frame-drop-zone">
            {lastFrame ? (
              <div className="mobile-keyframe-filled">
                <button
                  type="button"
                  className="mobile-ref-thumb-btn"
                  aria-label="打开尾帧全图"
                  onClick={() => onPreview?.({ type: 'image', src: lastFrame.preview, name: lastFrame.file?.name || '尾帧' })}
                >
                  <img src={lastFrame.thumbnail || lastFrame.preview} alt="尾帧" />
                  <Maximize2 size={10} className="mobile-keyframe-zoom" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="mobile-ref-del"
                  aria-label="删除尾帧"
                  onClick={() => onClearKeyframe?.('lastFrame')}
                >
                  <X size={10} />
                </button>
                <span className="mobile-keyframe-tag">尾帧</span>
              </div>
            ) : (
              <label className="mobile-keyframe-empty">
                <Plus size={14} aria-hidden="true" />
                <span>尾帧</span>
                <input
                  aria-label="上传尾帧"
                  type="file"
                  accept="image/*"
                  className="mobile-file-control"
                  onChange={event => {
                    onSetKeyframe?.('lastFrame', event.target.files)
                    event.target.value = ''
                  }}
                />
              </label>
            )}
          </div>

        </div>
      ) : (
        <div className="mobile-omni-mixed-rail" role="group" aria-label="全能参考素材">
          {refImages.length + refVideos.length + refAudios.length > 0 && (
            <div className="mobile-refs-rail">
              {/* Existing image refs (emerald border) */}
              {refImages.map((img, i) => (
                <div key={img.uid || img.preview || `img-${i}`} className="mobile-omni-thumb is-kind-image" data-testid={`video-reference-image-item-${i}`}>
                  <button
                    type="button"
                    className="mobile-ref-thumb-btn"
                    aria-label={`打开视频参考图片 ${i + 1}`}
                    onClick={() => onPreview?.({ type: 'image', src: img.preview, name: img.name || `参考图片 ${i + 1}` })}
                  >
                    <img src={img.thumbnail || img.preview} alt={`视频参考图片 ${i + 1}`} />
                  </button>
                  {onMoveRefImage && refImages.length > 1 && i > 0 && (
                    <button
                      type="button"
                      className="mobile-ref-move"
                      aria-label={`前移视频参考图片 ${i + 1}`}
                      onClick={() => onMoveRefImage(i, i - 1)}
                    >
                      <ChevronLeft size={10} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="mobile-ref-del"
                    aria-label={`删除参考图片 ${i + 1}`}
                    onClick={() => onRemoveRefImage?.(i)}
                  >
                    <X size={10} />
                  </button>
                  <span className="mobile-ref-badge is-kind-image" aria-hidden="true">图{i + 1}</span>
                </div>
              ))}

              {/* Existing video refs (sky border) */}
              {refVideos.map((vid, i) => (
                <div key={vid.uid || `vid-${i}`} className="mobile-omni-thumb is-media is-kind-video" data-testid={`video-reference-video-item-${i}`}>
                  <button
                    type="button"
                    disabled={vid.uploading || !vid.url}
                    className="mobile-ref-thumb-btn"
                    aria-label={`播放参考视频 ${i + 1}`}
                    onClick={() => onPreview?.({ type: 'video', src: vid.url, name: vid.name || `参考视频 ${i + 1}` })}
                  >
                    {vid.uploading ? (
                      <div className="mobile-upload-bar">
                        <span style={{ width: `${vid.progress || 0}%` }} />
                      </div>
                    ) : vid.thumbnail ? (
                      <img src={vid.thumbnail} alt={`参考视频 ${i + 1}`} />
                    ) : (
                      <Film size={15} className="mobile-kind-icon-video" aria-hidden="true" />
                    )}
                  </button>
                  {onMoveRefVideo && refVideos.length > 1 && i > 0 && (
                    <button
                      type="button"
                      className="mobile-ref-move"
                      aria-label={`前移参考视频 ${i + 1}`}
                      onClick={() => onMoveRefVideo(i, i - 1)}
                    >
                      <ChevronLeft size={10} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="mobile-ref-del"
                    aria-label={`删除参考视频 ${i + 1}`}
                    onClick={() => onRemoveRefVideo?.(i, vid)}
                  >
                    <X size={10} />
                  </button>
                  <span className="mobile-ref-badge is-kind-video" aria-hidden="true">视{i + 1}</span>
                </div>
              ))}

              {/* Existing audio refs (violet border) */}
              {refAudios.map((aud, i) => (
                <div key={aud.uid || aud.name || `aud-${i}`} className="mobile-omni-thumb is-media is-kind-audio" data-testid={`video-reference-audio-item-${i}`}>
                  <button
                    type="button"
                    className="mobile-ref-thumb-btn"
                    aria-label={`播放参考音频 ${i + 1}`}
                    onClick={() => onPreview?.({
                      type: 'audio',
                      src: aud.preview || aud.url,
                      file: aud.file,
                      name: aud.file?.name || aud.name || `参考音频 ${i + 1}`,
                    })}
                  >
                    <AudioLines size={15} className="mobile-kind-icon-audio" aria-hidden="true" />
                    <span className="mobile-omni-caption">{(aud.file?.name || aud.name || 'audio').slice(0, 5)}</span>
                  </button>
                  {onMoveRefAudio && refAudios.length > 1 && i > 0 && (
                    <button
                      type="button"
                      className="mobile-ref-move"
                      aria-label={`前移参考音频 ${i + 1}`}
                      onClick={() => onMoveRefAudio(i, i - 1)}
                    >
                      <ChevronLeft size={10} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="mobile-ref-del"
                    aria-label={`删除参考音频 ${i + 1}`}
                    onClick={() => onRemoveRefAudio?.(i)}
                  >
                    <X size={10} />
                  </button>
                  <span className="mobile-ref-badge is-kind-audio" aria-hidden="true">音{i + 1}</span>
                </div>
              ))}
            </div>
          )}
          {/* Quick add slots (>=44px touch targets) */}
          {refImages.length < maxRefImages && (
            <label className="mobile-omni-slot-btn is-kind-image" data-testid="video-reference-images-drop-zone">
              <ImageIcon size={13} aria-hidden="true" />
              <span>加图片</span>
              <input
                aria-label="上传参考图片"
                type="file"
                accept="image/*"
                multiple
                className="mobile-file-control"
                onChange={event => {
                  onAddRefImages?.(event.target.files)
                  event.target.value = ''
                }}
              />
            </label>
          )}

          {refVideos.length < maxRefVideos && (
            <label className="mobile-omni-slot-btn is-kind-video" data-testid="video-reference-videos-drop-zone">
              <Film size={13} aria-hidden="true" />
              <span>加视频</span>
              <input
                aria-label="上传参考视频"
                type="file"
                accept="video/mp4,video/quicktime"
                multiple
                className="mobile-file-control"
                onChange={event => {
                  onAddRefVideos?.(event.target.files)
                  event.target.value = ''
                }}
              />
            </label>
          )}

          {refAudios.length < maxRefAudios && (
            <label className="mobile-omni-slot-btn is-kind-audio" data-testid="video-reference-audios-drop-zone">
              <AudioLines size={13} aria-hidden="true" />
              <span>加音频</span>
              <input
                aria-label="上传参考音频"
                type="file"
                accept="audio/wav,audio/mp3,audio/mpeg"
                multiple
                className="mobile-file-control"
                onChange={event => {
                  onAddRefAudios?.(event.target.files)
                  event.target.value = ''
                }}
              />
            </label>
          )}

        </div>
      )}
    </div>
  )
}

export function MobileAudioRefsStrip({
  phone = false,
  model = CUPSY_AUDIO_MODEL,
  referenceMode = 'none',
  onReferenceModeChange,
  references = [],
  speaker = '',
  uploading = false,
  onAddReferences,
  onAddVideoReferences = null,
  onRemoveReference,
  onPreview,
  onOpenLibrary,
}) {
  const effectiveModel = effectiveAudioModel(model)
  const spec = audioCapabilities(effectiveModel)
  const is15 = effectiveModel === SEED_AUDIO_15
  const uiMode = referenceMode === 'video' ? 'audio' : referenceMode
  const indexedRefs = (Array.isArray(references) ? references : []).map((reference, index) => ({ reference, index }))
  const imageEntries = indexedRefs.filter(entry => entry.reference.kind === 'image')
  const audioEntries = indexedRefs.filter(entry => entry.reference.kind === 'audio')
  const videoEntries = indexedRefs.filter(entry => entry.reference.kind === 'video')
  const maxAudioRefs = Math.max(0, spec.maxAudioReferences - (speaker ? 1 : 0))

  const first = indexedRefs[0]?.reference
  const picker = useReferencePicker({
    phone, onOpenLibrary, count: indexedRefs.length, uploading,
    kind: first?.kind, thumbnail: first?.thumbnail || (first?.kind === 'image' && first.preview),
  })
  return picker.wrap(
    <div className={`mobile-compact-refs-card is-audio ${uiMode === 'none' ? 'is-none' : ''}`} data-testid="mobile-audio-refs-strip">
      <div className="mobile-audio-refs-head">
        <div className="mobile-mini-segment is-three" role="radiogroup" aria-label="音频参考模式">
          {[
            { value: 'none', label: '纯文本' },
            { value: 'audio', label: is15 ? '音视频' : '音频' },
            { value: 'image', label: '图片' },
          ].map(opt => (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={uiMode === opt.value}
              disabled={uploading}
              data-testid={`mobile-audio-refmode-${opt.value}`}
              className={`mobile-mini-seg-btn ${uiMode === opt.value ? 'is-active' : ''}`}
              onClick={() => onReferenceModeChange?.(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="mobile-refs-head-lib-btn"
          data-testid="mobile-refs-library-btn"
          onClick={picker.openLibrary}
        >
          <Library size={13} aria-hidden="true" />
          <span>素材库</span>
        </button>
      </div>

      {uiMode === 'image' && (
        <div className="mobile-audio-refs-body">
          <div className="mobile-refs-rail is-compact">
            {imageEntries.map(({ reference, index }, imageIdx) => (
              <div
                key={reference.uid || `${reference.cupsyAssetId || reference.mediaId || 'img'}-${index}`}
                className="mobile-ref-thumb is-48 is-kind-image"
              >
                <button
                  type="button"
                  className="mobile-ref-thumb-btn is-audio-tile"
                  onClick={() => onPreview?.({ type: 'image', src: reference.preview, name: reference.name })}
                >
                  <img src={reference.thumbnail || reference.preview} alt={reference.name || `参考图片 ${imageIdx + 1}`} />
                </button>
                <button
                  type="button"
                  className="mobile-ref-del"
                  aria-label={`删除参考图片 ${imageIdx + 1}`}
                  onClick={() => onRemoveReference?.(index)}
                >
                  <X size={10} />
                </button>
              </div>
            ))}
            {imageEntries.length < spec.maxImageReferences && (
              <label className="mobile-ref-add-tile is-48">
                <Plus size={15} aria-hidden="true" />
                <span>{uploading ? '上传中' : '加图'}</span>
                <input
                  type="file"
                  className="mobile-file-control"
                  disabled={uploading}
                  accept="image/*"
                  onChange={event => {
                    onAddReferences?.(event.target.files)
                    event.target.value = ''
                  }}
                />
              </label>
            )}
          </div>
          <p className="mobile-audio-refs-hint">图片用于引导完整音频场景（与预设声线、视频对轨互斥）</p>
        </div>
      )}

      {uiMode === 'audio' && (
        <div className="mobile-audio-refs-body">
          <div className="mobile-audio-refs-row">
            {audioEntries.length > 0 && (
              <div className="mobile-refs-rail">
                {audioEntries.map(({ reference, index }, audioIdx) => (
                  <div
                    key={reference.uid || `${reference.cupsyAssetId || reference.mediaId || 'aud'}-${index}`}
                    className="mobile-ref-thumb is-48 is-kind-audio"
                  >
                    <button
                      type="button"
                      className="mobile-ref-thumb-btn is-audio-tile"
                      onClick={() => onPreview?.({ type: 'audio', src: reference.preview, name: reference.name })}
                    >
                      <AudioLines size={15} className="mobile-kind-icon-audio" aria-hidden="true" />
                      <span className="mobile-omni-caption">[Audio{audioIdx + (speaker ? 2 : 1)}]</span>
                    </button>
                    <button
                      type="button"
                      className="mobile-ref-del"
                      aria-label={`删除参考音频 ${audioIdx + 1}`}
                      onClick={() => onRemoveReference?.(index)}
                    >
                      <X size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {audioEntries.length < maxAudioRefs && (
              <label className="mobile-ref-add-tile is-48">
                <Plus size={15} aria-hidden="true" />
                <span>{uploading ? '上传中' : '加音频'}</span>
                <input
                  type="file"
                  className="mobile-file-control"
                  disabled={uploading}
                  multiple
                  accept="audio/wav,audio/mp3,audio/mpeg"
                  onChange={event => {
                    onAddReferences?.(event.target.files)
                    event.target.value = ''
                  }}
                />
              </label>
            )}

            {(is15 || videoEntries.length > 0) && (
              <div className="mobile-audio-video-inline" data-testid="mobile-audio-video-ref-slot">
                <span className="mobile-audio-rail-sep" aria-hidden="true" />
                <span className="sr-only">视频对轨（可选，最多 1 条）</span>
                {videoEntries.map(({ reference, index }) => (
                  <div
                    key={reference.uid || `${reference.cupsyAssetId || reference.mediaId || 'vid'}-${index}`}
                    className="mobile-ref-thumb is-48 is-video-track"
                    data-testid="mobile-audio-video-ref-item"
                  >
                    <button
                      type="button"
                      className="mobile-ref-thumb-btn"
                      aria-label={`预览视频对轨 ${reference.name || ''}`.trim()}
                      onClick={() => onPreview?.({ type: 'video', src: reference.preview, name: reference.name })}
                    >
                      {reference.thumbnail ? (
                        <img src={reference.thumbnail} alt={reference.name || '视频对轨'} />
                      ) : reference.preview ? (
                        <video src={reference.preview} muted preload="metadata" className="size-full object-cover" />
                      ) : (
                        <Film size={16} className="mobile-kind-icon-video" aria-hidden="true" />
                      )}
                    </button>
                    <span className="mobile-audio-video-badge">视频对轨</span>
                    <button
                      type="button"
                      className="mobile-ref-del"
                      data-testid="mobile-audio-video-remove"
                      aria-label="删除视频对轨参考"
                      onClick={() => onRemoveReference?.(index)}
                    >
                      <X size={10} />
                    </button>
                  </div>
                ))}
                {is15 && videoEntries.length === 0 && (
                  <label className="mobile-ref-add-tile is-48 is-video-track" data-testid="mobile-audio-video-add">
                    <Film size={15} className="mobile-kind-icon-video" aria-hidden="true" />
                    <span>{uploading ? '上传中' : '对轨'}</span>
                    <input
                      aria-label="上传视频对轨参考"
                      type="file"
                      className="mobile-file-control"
                      disabled={uploading}
                      accept="video/mp4,video/quicktime,.mp4,.mov"
                      onChange={event => {
                        if (onAddVideoReferences) onAddVideoReferences(event.target.files)
                        else onAddReferences?.(event.target.files, 'video')
                        event.target.value = ''
                      }}
                    />
                  </label>
                )}
                <span className="sr-only">可选 1 段 MP4/MOV 用于画面时间轴对轨（按含视频输入计费，不可与图片混用）</span>
              </div>
            )}
          </div>
          <p className="mobile-audio-refs-hint">
            按顺序对应 [Audio1]–[Audio{spec.maxAudioReferences}]{is15 ? ' · 可加 1 条视频对轨' : ''}
          </p>
          {!is15 && videoEntries.length > 0 && (
            <div className="mp-inline-alert" role="alert">
              <CircleAlert size={13} aria-hidden="true" />
              <span>Seed Audio 1.0 不支持视频对轨，请移除视频参考或切回 Seed Audio 1.5</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
