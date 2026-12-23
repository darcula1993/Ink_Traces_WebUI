/** First `max` UTF-16 units of a name. Never ends in half an emoji: a lone surrogate cannot be stored. */
export const cutText = (value, max) => String(value || '').slice(0, max).replace(/[\uD800-\uDBFF]$/, '')
