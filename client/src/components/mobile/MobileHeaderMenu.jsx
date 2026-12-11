import React, { useEffect } from 'react'
import { ChevronLeft } from 'lucide-react'
import { CREATION_TYPES, isCreationMode, shellPageTitle } from './mobileShellTabs.js'
import { MOBILE_HEADER_SLOT_EVENT, MOBILE_HEADER_SLOT_ID } from './MobileHeaderSlot.jsx'

// MOB-M1-SHELL-20261203 + MOBILE-APP-V3: single top header bar for the phone/tablet shell.
//  - 创作: pure centered 3-segment switch 图片 / 视频 / 音频 (type dot in the reference port colour)
//  - pushed pages (图层工作台): back button + title + right-side action slot
//  - other pages (画布 / 素材 / 任务 / 我的): page title + right-side action slot (MobileHeaderSlot portal)

export function CreateTypeSwitch({ value, onChange, className = '' }) {
  return (
    <div className={`shell-type-switch ${className}`.trim()} role="tablist" aria-label="生成类型" data-testid="shell-type-switch">
      {CREATION_TYPES.map(type => {
        const selected = value === type.value
        return (
          <button
            key={type.value}
            type="button"
            role="tab"
            aria-selected={selected}
            data-testid={`shell-type-${type.value}`}
            className={`shell-type-option ${selected ? 'is-active' : ''}`}
            onClick={() => { if (!selected) onChange?.(type.value) }}
          >
            <span className={`shell-type-dot is-${type.value}`} aria-hidden="true" />
            <span>{type.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export default function MobileHeaderMenu({ appMode, onChangeCreationType, onBack, backLabel = '返回' }) {
  const creation = isCreationMode(appMode)

  useEffect(() => {
    if (creation || typeof window === 'undefined') return
    window.dispatchEvent(new Event(MOBILE_HEADER_SLOT_EVENT))
  }, [appMode, creation])

  if (creation) {
    return (
      <div className="shell-header-row is-create">
        <CreateTypeSwitch value={appMode} onChange={onChangeCreationType} />
      </div>
    )
  }
  const pushed = appMode === 'layer' && onBack
  return (
    <div className={`shell-header-row ${pushed ? 'is-pushed' : ''}`}>
      {pushed && (
        <button type="button" className="mobile-header-btn shell-header-back" data-testid="shell-header-back" aria-label={backLabel} title={backLabel} onClick={onBack}>
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
      )}
      <h1 className="shell-header-title" data-testid="shell-header-title">{shellPageTitle(appMode)}</h1>
      <div id={MOBILE_HEADER_SLOT_ID} className="shell-header-slot" />
    </div>
  )
}
