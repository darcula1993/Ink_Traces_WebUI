import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AtSign, ChevronDown, ChevronUp, Library, Play, Save, Settings, SlidersHorizontal, Sparkles } from 'lucide-react'
import { getMobileGenerateLabel } from './mobileShellHelpers.js'
import MobileCostButton from './MobileCostButton.jsx'
import MobileResultStream from './stream/MobileResultStream.jsx'
import useComposeViewport from './stream/useComposeViewport.js'
import { findGalleryProps, nextDockCollapsed, STREAM_KIND_LABELS, streamKind } from './stream/streamModel.js'
import './stream/mobileStream.css'

// MOB-M2-STREAM-20261203 + MOBILE-APP-V3 (scheme A, spec §4.1):
// One screen — result stream above, slim capsule input dock below.
// Idle prompt is a 2-line readable capsule with a quick @ character button; tapping it opens the
// full-screen compose state with a single 48px header bar (no duplicate prompt title row).
// Tablets (`layout="tablet"`) keep the top input card + 4-column stream below.
export default function MobileToolShell({
  summary,
  quickParams = null,
  hasParamWarning = false,
  onOpenParams,
  inlineBanner = null,
  refsSection = null,
  promptSection = null,
  promptCountText = '',
  onTriggerCharacterMention = null,
  onOpenPromptLibrary = null,
  onSavePrompt = null,
  savePromptDisabled = false,
  actionError = null,
  providerUnavailable = false,
  onOpenProviders = null,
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
  const promptRef = useRef(null)
  const isTablet = layout === 'tablet'
  const [composing, setComposing] = useState(false)
  const [dockCollapsed, setDockCollapsed] = useState(false)
  const lastScrollTop = useRef(0)
  const manualCollapse = useRef(false)
  const showDock = useCallback(() => {
    manualCollapse.current = false
    setDockCollapsed(false)
  }, [])
  const toggleDock = () => {
    manualCollapse.current = !dockCollapsed
    setDockCollapsed(!dockCollapsed)
  }
  const focusPrompt = () => {
    showDock()
    promptRef.current?.querySelector('textarea')?.focus({ preventScroll: true })
  }
  useComposeViewport(shellRef, composing && !isTablet)
  useEffect(() => { if (composing) showDock() }, [composing, showDock])
  const onStreamScroll = useCallback(top => {
    if (isTablet || composing) return
    const previousTop = lastScrollTop.current
    lastScrollTop.current = top
    if (manualCollapse.current) return
    setDockCollapsed(previous => nextDockCollapsed(previous, top, previousTop))
  }, [isTablet, composing])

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
  const hasComposeTools = Boolean(onTriggerCharacterMention || onOpenPromptLibrary || onSavePrompt)

  const leaveCompose = useCallback(() => {
    const active = document.activeElement
    if (active && shellRef.current?.contains(active)) active.blur?.()
    setComposing(false)
  }, [])

  const onPromptFocus = event => {
    if (isTablet) return
    if (event.target?.tagName === 'TEXTAREA') setComposing(true)
  }
  const onShellKeyDown = event => {
    if (!event.currentTarget.contains(event.target)) return
    if (composing && event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      leaveCompose()
    }
  }
  const generate = event => {
    onGenerate?.(event)
    if (composing) leaveCompose()
  }

  const resolvedActionError = actionError ? (
    providerUnavailable && onOpenProviders ? (
      <div className="mts-action-error-row" data-testid="mobile-provider-error-bar">
        <div className="mts-action-error-body">{actionError}</div>
        <button
          type="button"
          className="btn btn-secondary btn-sm mts-provider-fix-btn"
          data-testid={`mobile-${mode}-open-providers`}
          onClick={onOpenProviders}
        >
          <Settings size={14} aria-hidden="true" />
          <span>接口管理</span>
        </button>
      </div>
    ) : actionError
  ) : null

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
        onEdit={showDock}
        onFocusPrompt={focusPrompt}
        onOpenPromptLibrary={onOpenPromptLibrary}
        onToggleDock={isTablet ? undefined : toggleDock}
        collapsed={dockCollapsed}
      />
    </div>
  )

  const paramsButton = (
    <button
      type="button"
      data-testid="mobile-params-trigger"
      className={`mobile-params-trigger-btn ${hasParamWarning ? 'has-warning' : ''}`}
      aria-haspopup="dialog"
      aria-label={`打开参数设置：${summary?.fullText || '参数'}`}
      onClick={() => onOpenParams?.('')}
    >
      <SlidersHorizontal size={isTablet ? 16 : 19} aria-hidden="true" />
      <span>{isTablet ? '全部参数' : '设置'}</span>
      {hasParamWarning && <span className="mobile-params-warn-dot" aria-hidden="true" />}
    </button>
  )

  const quickParamsBar = isTablet && (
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
            data-param={item.id}
            data-testid={item.testId || `mobile-quick-param-${item.id}`}
            aria-label={item.ariaLabel || item.label}
            aria-pressed={item.isToggle ? Boolean(item.active) : undefined}
            className={`mobile-quick-pill ${item.primary ? 'is-primary' : ''} ${item.active ? 'is-active' : ''} ${item.isToggle ? 'is-toggle' : ''}`.trim()}
            onClick={item.onClick}
          >
            {item.icon && <span className="mobile-quick-pill-icon" aria-hidden="true">{item.icon}</span>}
            {(item.prefix || (mode === 'image' && item.id === 'resolution')) && (
              <span className="mobile-quick-pill-prefix">{item.prefix || '分辨率'}</span>
            )}
            <span className="mobile-quick-pill-label">{item.label}</span>
          </button>
        ))}
      </div>
      {paramsButton}
    </div>
  )

  const actionRow = (
    <div className="mobile-tool-action-row">
      {!isTablet && (
        <div className="mts-compose-actions" hidden={dockCollapsed}>
          {refsSection}
          {paramsButton}
        </div>
      )}
      <MobileCostButton
        amount={costAmount}
        tone={costTone}
        inline={isTablet}
        testId="mobile-cost-summary"
        title="点击查看或调整参数与费用明细"
        onClick={() => onOpenParams?.('')}
      />
      <button
        type="button"
        data-testid="mobile-generate-button"
        disabled={generateDisabled}
        title={generateTitle || ''}
        onClick={generate}
        className="btn btn-primary mobile-generate-btn"
      >
        {isTablet ? <Play size={15} aria-hidden="true" /> : <Sparkles size={17} aria-hidden="true" />}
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
            <div ref={promptRef} className="mts-dock-prompt mts-tcard-prompt" data-testid="mobile-dock-prompt">
              {promptSection}
            </div>
            {refsSection && <div className="mts-dock-refs mts-tcard-refs">{refsSection}</div>}
          </div>
          {inlineBanner}
          {resolvedActionError}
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
      className={`mobile-tool-shell is-stream ${composing ? 'is-composing' : ''} ${composing && hasComposeTools ? 'has-compose-tools' : ''} ${dockCollapsed ? 'is-dock-collapsed' : ''}`.trim()}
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
      >
        {dockCollapsed && (
          <button type="button" className="mts-icon-btn mts-expand-dock" data-testid="mobile-dock-expand" aria-label="展开创作区" onClick={showDock}>
            <ChevronUp size={20} aria-hidden="true" />
          </button>
        )}
        {composing && (
          <header className="mts-compose-head">
            <button type="button" className="mts-icon-btn" data-testid="mobile-compose-close" aria-label="收起编辑" onClick={leaveCompose}>
              <ChevronDown size={20} aria-hidden="true" />
            </button>
            <div className="mts-compose-heading">
              <span className="mts-compose-title">编辑{STREAM_KIND_LABELS[mode]}提示词</span>
              {promptCountText && <span className="mts-compose-count">{promptCountText}</span>}
            </div>
            {hasComposeTools && (
              <div className="mts-compose-tools">
                {onTriggerCharacterMention && (
                  <button
                    type="button"
                    className="mts-compose-tool-btn"
                    data-testid="mobile-compose-character-btn"
                    aria-label="@角色卡"
                    title="插入角色卡"
                    onMouseDown={event => event.preventDefault()}
                    onClick={onTriggerCharacterMention}
                  >
                    <AtSign size={14} aria-hidden="true" />
                    <span>角色卡</span>
                  </button>
                )}
                {onOpenPromptLibrary && (
                  <button
                    type="button"
                    className="mts-compose-tool-btn"
                    aria-label="打开提示词库"
                    title="提示词库"
                    onClick={onOpenPromptLibrary}
                  >
                    <Library size={14} aria-hidden="true" />
                    <span>词库</span>
                  </button>
                )}
                {onSavePrompt && (
                  <button
                    type="button"
                    className="mts-compose-tool-btn is-icon-only"
                    aria-label="保存到提示词库"
                    title="保存到提示词库"
                    disabled={savePromptDisabled}
                    onClick={onSavePrompt}
                  >
                    <Save size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </header>
        )}

        <div className="mts-dock-scroll">
          <div ref={promptRef} className="mts-dock-prompt" data-testid="mobile-dock-prompt" onFocusCapture={onPromptFocus}>
            <div className="mts-dock-prompt-inner">
              {promptSection}
            </div>
            {!composing && !dockCollapsed && onTriggerCharacterMention && (
              <button
                type="button"
                className="mts-prompt-at-btn"
                data-testid="mobile-dock-at-character"
                aria-label="@角色卡"
                title="插入角色卡"
                onMouseDown={event => event.preventDefault()}
                onClick={onTriggerCharacterMention}
              >
                <AtSign size={19} aria-hidden="true" />
              </button>
            )}
          </div>
          {inlineBanner}
        </div>

        <div className="mts-dock-bar">
          {!dockCollapsed && resolvedActionError}
          {actionRow}
        </div>
      </div>
    </div>
  )
}
