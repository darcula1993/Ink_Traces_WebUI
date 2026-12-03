import React from 'react'

export default function ToggleSwitch({ checked, onChange, label, disabled = false }) {
  const isChecked = Boolean(checked)

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isChecked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => onChange(!isChecked)}
      className={`liquid-toggle relative h-5 w-9 shrink-0 rounded-full border transition-colors ${
        isChecked
          ? 'border-accent/60 bg-accent/25'
          : 'border-line-strong bg-surface-2'
      } disabled:cursor-not-allowed disabled:opacity-40`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-[3px] top-[3px] size-3 rounded-full transition-transform ${
          isChecked ? 'translate-x-4 bg-accent' : 'translate-x-0 bg-fg-3'
        }`}
      />
    </button>
  )
}
