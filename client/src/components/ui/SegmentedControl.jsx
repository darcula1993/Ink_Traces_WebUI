import React from 'react'
import useSlidingIndicator from './slidingIndicator.js'

export default function SegmentedControl({ value, options, onChange, label, className = '' }) {
  const slide = useSlidingIndicator()
  return (
    <div ref={slide} className={`liquid-segmented inline-flex p-0.5 ${className}`.trim()} role="group" aria-label={label}>
      {options.map(({ value: optionValue, label: optionLabel, icon: Icon }) => {
        const active = value === optionValue
        return (
          <button
            key={optionValue}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(optionValue)}
            className={`segment-button inline-flex min-h-8 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors ${
              active ? 'segment-button-active text-fg-1' : 'text-fg-2 hover:text-fg-1'
            }`}
          >
            {Icon && <Icon size={13} />}
            {optionLabel}
          </button>
        )
      })}
    </div>
  )
}
