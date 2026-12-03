import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, Play, SlidersHorizontal } from 'lucide-react'
import { getMobileGenerateLabel } from './mobileShellHelpers.js'
import MobileResultStream from './stream/MobileResultStream.jsx'
import useComposeViewport from './stream/useComposeViewport.js'
import { findGalleryProps, nextDockCollapsed, STREAM_KIND_LABELS, streamKind } from './stream/streamModel.js'
import './stream/mobileStream.css'

// MOB-M2-STREAM-20261203 (scheme A, spec §4.1): one screen — this tool's result stream above, a
// docked input (参考条 · 输入框 · 参数摘要 · 费用 · 生成) below. No 创作/结果 tabs any more; tapping
// the prompt opens the compose state (large editor that follows the keyboard). `activeTab` /
// `onTabChange` are still accepted from App.jsx and ignored.
// Stream props (`streamMode`, `streamRefreshToken`, `onReuseTask`, `onUseAsReference`, `notify`)
// are optional: without them the shell reads mode / onReuseTask / refreshToken from the TaskGallery
// element in `resultsView`, and 作为参考 stays disabled.
// MOB-M3-TABLET-20261203: `layout="tablet"` (spec §4.1 平板创作) puts an input card on top (提示词 +
// 参考 side by side, one row of parameter chips + 全部参数 + 费用 + the card's only 生成) and a 4-column
// result stream below; no compose state. On phones the dock collapses to one row while the stream is
// scrolled down and expands again at the top or when tapped.
export default function MobileToolShell({
  summary,
  quickParams = null,
  hasParamWarning = false,
  onOpenParams,
  inlineBanner = null,
  refsSection = null,
  promptSection = null,
  actionError = null,
  costAmount = '—',
  costTone = 'default',
  generateDisabled = false,
  generateTitle = '',
  generateLabel = '',
  kind = '',
  onGenerate,
  resultsView = null,
  streamMode,
  streamRefreshToken,
  onReuseTask,
  onUseAsReference,
  notify,
  layout = 'phone',
}) {
  const shellRef = useRef(null)
  const isTablet = layout === 'tablet'
  const [composing, setComposing] = useState(false)
  const [dockCollapsed, setDockCollapsed] = useState(false)
  const lastScrollTop = useRef(0)
  useComposeViewport(shellRef, composing && !isTablet)
  useEffect(() => { if (composing) setDockCollapsed(false) }, [composing])
  const onStreamScroll = useCallback(top => {
    if (isTablet) return
    const previousTop = lastScrollTop.current
    lastScrollTop.current = top
    setDockCollapsed(previous => nextDockCollapsed(previous, top, previousTop))
  }, [isTablet])

  const gallery = findGalleryProps(resultsView)
  const declaredKind = streamMode || kind || summary?.kind || gallery.mode
  const mode = streamKind(declaredKind)
  const reuse = onReuseTask || gallery.onReuseTask
  const refreshToken = streamRefreshToken !== undefined ? streamRefreshToken : gallery.refreshToken

  const fallbackChips = (summary?.chips || []).map((chip, index) => ({
    id: `summary-${index}`,
    label: chip,
    primary: index === 0,
    onClick: () => onOpenParams?.(''),
  }))
  const generateText = generateLabel || getMobileGenerateLabel(declaredKind)
  const railItems = Array.isArray(quickParams) && quickParams.length > 0 ? quickParams : fallbackChips

  const leaveCompose = useCallback(() => {
    const active = document.activeElement
    if (active && shellRef.current?.contains(active)) active.blur?.()
    setComposing(false)
  }, [])

  const onPromptFocus = event => {
    if (isTablet) return
    if (event.target?.tagName === 'TEXTAREA') setComposing(true)
  }
  // A tap anywhere on the collapsed dock (except 生成) expands it again.
  const onDockPointerDown = event => {
    if (!dockCollapsed) return
    if (event.target?.closest?.('[data-testid="mobile-generate-button"]')) return
    setDockCollapsed(false)
  }
  const onShellKeyDown = event => {
    if (composing && event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      leaveCompose()
    }
  }
  const generate = event => {
    onGenerate?.(event)
    if (composing) leaveCompose()
  }

  const stream = (
    <div className="mts-stream-wrap" aria-hidden={composing ? 'true' : undefined}>
      <MobileResultStream
        mode={mode}
        layout={layout}
        refreshToken={refreshToken}
        onReuseTask={reuse}
        onUseAsReference={onUseAsReference}
        notify={notify}
        onScrollTop={isTablet ? undefined : onStreamScroll}
      />
    </div>
  )

  const quickParamsBar = (
    <div className="mobile-quick-params-bar" data-testid="mobile-quick-params-bar">
      <div
        className="mobile-quick-params-rail"
        data-testid="mobile-quick-params-rail"
        role="toolbar"
        aria-label="快捷参数"
      >
        {railItems.map(item => (
          <button
            key={item.id}
            type="button"
            data-testid={item.testId || `mobile-quick-param-${item.id}`}
            aria-label={item.ariaLabel || item.label}
            aria-pressed={item.isToggle ? Boolean(item.active) : undefined}
            className={`mobile-quick-pill ${item.primary ? 'is-primary' : ''} ${item.active ? 'is-active' : ''} ${item.isToggle ? 'is-toggle' : ''}`.trim()}
            onClick={item.onClick}
          >
            {item.icon && <span className="mobile-quick-pill-icon" aria-hidden="true">{item.icon}</span>}
            {item.prefix && <span className="mobile-quick-pill-prefix">{item.prefix}</span>}
            <span className="mobile-quick-pill-label">{item.label}</span>
          </button>
        ))}
      </div>
      <button
        type="button"
        data-testid="mobile-params-trigger"
        className={`mobile-params-trigger-btn ${hasParamWarning ? 'has-warning' : ''}`}
        aria-label={`打开参数设置：${summary?.fullText || '参数'}`}
        onClick={() => onOpenParams?.('')}
      >
        <SlidersHorizontal size={14} aria-hidden="true" />
        <span>{isTablet ? '全部参数' : '参数'}</span>
        {hasParamWarning && <span className="mobile-params-warn-dot" aria-hidden="true" />}
      </button>
    </div>
  )

  const actionRow = (
    <div className="mobile-tool-action-row">
      <button
        type="button"
        className="mobile-cost-pill"
        data-testid="mobile-cost-summary"
        title="点击查看或调整参数与费用明细"
        onClick={() => onOpenParams?.('')}
      >
        <span className="mobile-cost-pill-label">预估费用</span>
        <span className={`mobile-cost-pill-value ${costTone === 'warn' ? 'is-warn' : costTone === 'muted' ? 'is-muted' : ''}`}>
          {costAmount}
        </span>
      </button>
      <button
        type="button"
        data-testid="mobile-generate-button"
        disabled={generateDisabled}
        title={generateTitle || ''}
        onClick={generate}
        className="btn btn-primary mobile-generate-btn"
      >
        <Play size={15} aria-hidden="true" />
        <span>{generateText}</span>
      </button>
    </div>
  )

  if (isTablet) {
    return (
      <div
        ref={shellRef}
        className="mobile-tool-shell is-stream is-tablet-stream"
        data-kind={mode}
        data-layout="tablet"
        data-testid="mobile-tool-shell"
        data-composing="false"
      >
        <div className="mts-tcard" data-testid="mobile-input-dock" role="group" aria-label={`${STREAM_KIND_LABELS[mode]}输入卡`}>
          <div className="mts-tcard-main">
            <div className="mts-dock-prompt mts-tcard-prompt" data-testid="mobile-dock-prompt">
              {promptSection}
            </div>
            {refsSection && <div className="mts-dock-refs mts-tcard-refs">{refsSection}</div>}
          </div>
          {inlineBanner}
          {actionError}
          <div className="mts-dock-bar mts-tcard-bar">
            {quickParamsBar}
            {actionRow}
          </div>
        </div>
        {stream}
      </div>
    )
  }

  return (
    <div
      ref={shellRef}
      className={`mobile-tool-shell is-stream ${composing ? 'is-composing' : ''} ${dockCollapsed ? 'is-dock-collapsed' : ''}`}
      data-kind={mode}
      data-layout="phone"
      data-testid="mobile-tool-shell"
      data-composing={composing ? 'true' : 'false'}
      data-dock-collapsed={dockCollapsed ? 'true' : 'false'}
      onKeyDown={onShellKeyDown}
    >
      {stream}

      <div
        className="mts-dock"
        data-testid="mobile-input-dock"
        role="group"
        aria-label={`${STREAM_KIND_LABELS[mode]}输入坞`}
        onPointerDownCapture={onDockPointerDown}
        title={dockCollapsed ? '点按展开输入坞' : undefined}
      >
        {composing && (
          <header className="mts-compose-head">
            <button type="button" className="mts-icon-btn" data-testid="mobile-compose-close" aria-label="收起编辑" onClick={leaveCompose}>
              <ChevronDown size={20} aria-hidden="true" />
            </button>
            <span className="mts-compose-title">编辑{STREAM_KIND_LABELS[mode]}提示词</span>
          </header>
        )}

        <div className="mts-dock-scroll">
          {refsSection && <div className="mts-dock-refs">{refsSection}</div>}
          <div className="mts-dock-prompt" data-testid="mobile-dock-prompt" onFocusCapture={onPromptFocus}>
            {promptSection}
          </div>
          {inlineBanner}
        </div>

        <div className="mts-dock-bar">
          {quickParamsBar}
          {actionError}
          {actionRow}
        </div>
      </div>
    </div>
  )
}
