import React from 'react'

// Receives the formatted display amount. Never approximate a range or turn an unknown cost into zero.
export default function MobileCostButton({
  amount = '—', tone, inline = false, testId, title, label, onClick,
}) {
  const rangeAt = inline ? -1 : amount.indexOf('~')
  return (
    <button
      type="button"
      className={`mobile-cost-pill${inline ? '' : ' is-stacked'}`}
      data-testid={testId}
      title={title}
      aria-label={label}
      aria-haspopup="dialog"
      onClick={onClick}
    >
      {amount !== '费用待估' && <span className="mobile-cost-pill-label">预估</span>}
      <span className={`mobile-cost-pill-value ${tone === 'warn' ? 'is-warn' : tone === 'muted' ? 'is-muted' : ''}`}>
        {rangeAt > 0 ? (
          <><span>{amount.slice(0, rangeAt)}</span><span>{amount.slice(rangeAt)}</span></>
        ) : amount}
      </span>
    </button>
  )
}
