import React from 'react'
import { Play, SlidersHorizontal, Sparkles, Images as ImagesIcon } from 'lucide-react'

export default function MobileToolShell({
  activeTab = 'create',
  onTabChange,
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
  onGenerate,
  resultsView = null,
}) {
  const fallbackChips = (summary?.chips || []).map((chip, index) => ({
    id: `summary-${index}`,
    label: chip,
    primary: index === 0,
    onClick: () => onOpenParams?.(''),
  }))
  const railItems = Array.isArray(quickParams) && quickParams.length > 0 ? quickParams : fallbackChips

  return (
    <div className="mobile-tool-shell">
      <div className="mobile-tool-tabs-bar">
        <div className="mobile-tool-tabs" role="tablist" aria-label="创作与结果视图">
          <button
            type="button"
            role="tab"
            data-testid="mobile-tool-tab-create"
            aria-selected={activeTab === 'create'}
            className={`mobile-tool-tab ${activeTab === 'create' ? 'is-active' : ''}`}
            onClick={() => onTabChange?.('create')}
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>创作</span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="mobile-tool-tab-results"
            aria-selected={activeTab === 'results'}
            className={`mobile-tool-tab ${activeTab === 'results' ? 'is-active' : ''}`}
            onClick={() => onTabChange?.('results')}
          >
            <ImagesIcon size={13} aria-hidden="true" />
            <span>结果</span>
          </button>
        </div>
      </div>

      {activeTab === 'create' ? (
        <div className="mobile-tool-create" role="tabpanel" aria-label="创作表单">
          <div className="mobile-tool-create-scroll">
            {/* 1. 提示词置顶为主角 */}
            {promptSection}

            {/* 2. 紧凑横向参考素材条紧贴提示词下方 */}
            {refsSection}

            {/* 3. 一键核心参数快捷胶囊栏 + 固定右侧「参数」入口 */}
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
                <span>参数</span>
                {hasParamWarning && <span className="mobile-params-warn-dot" aria-hidden="true" />}
              </button>
            </div>

            {inlineBanner}
          </div>

          <div className="mobile-tool-action-bar">
            {actionError}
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
                onClick={onGenerate}
                className="btn btn-primary mobile-generate-btn"
              >
                <Play size={15} fill="currentColor" aria-hidden="true" />
                <span>开始生成</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        resultsView
      )}
    </div>
  )
}
