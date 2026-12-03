import React from 'react'

// UI-W1-TASKS-20261203 (mobile #15): single-choice chips for the phone filter sheet (status / time),
// matching the parameter sheets' "no native select" rule. Arrow keys move between chips (roving tabindex).
export function ChipGroup({ label, options, value, onChange, testId }) {
  const activeIndex = Math.max(0, options.findIndex(option => option.value === value))
  const move = (event, index) => {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!delta) return
    event.preventDefault()
    const next = (index + delta + options.length) % options.length
    onChange(options[next].value)
    const buttons = event.currentTarget.parentElement?.querySelectorAll('[role="radio"]')
    buttons?.[next]?.focus()
  }
  return (
    <div className="task-filter-chip-field">
      <span className="task-filter-chip-label">{label}</span>
      <div className="task-filter-chip-row" role="radiogroup" aria-label={label} data-testid={testId}>
        {options.map((option, index) => {
          const checked = index === activeIndex
          return (
            <button
              key={option.value || 'all'}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              className={`task-filter-choice ${checked ? 'is-active' : ''}`}
              onClick={() => onChange(option.value)}
              onKeyDown={event => move(event, index)}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
