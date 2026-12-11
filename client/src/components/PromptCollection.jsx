import React, { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { Check, Copy, Edit2, Search, Trash2, X } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import askConfirm from './ui/askConfirm'
import { PromptEmptyArt } from './art/ShellEmptyArt'

function PromptCollection({ onSelectPrompt }) {
  const [prompts, setPrompts] = useState([])
  const [editingId, setEditingId] = useState(null)
  const [editingText, setEditingText] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [activeFeedbackId, setActiveFeedbackId] = useState(null)
  const [copiedId, setCopiedId] = useState(null)
  const feedbackTimerRef = useRef(0)
  const copyTimerRef = useRef(0)

  const flashNotice = (text, tone = 'info') => {
    setNotice({ text, tone })
    window.clearTimeout(feedbackTimerRef.current)
    feedbackTimerRef.current = window.setTimeout(() => setNotice(null), 2600)
  }

  useEffect(() => () => {
    window.clearTimeout(feedbackTimerRef.current)
    window.clearTimeout(copyTimerRef.current)
  }, [])

  const loadPrompts = async () => {
    try {
      setLoading(true)
      setError(null)
      const response = await axios.get('/api/prompts')
      if (response.data.success) setPrompts(response.data.prompts)
      else setError('提示词同步失败')
    } catch (requestError) {
      setError('无法加载提示词库')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadPrompts() }, [])

  const visiblePrompts = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return needle ? prompts.filter(prompt => prompt.text.toLowerCase().includes(needle)) : prompts
  }, [prompts, query])

  const startEditing = (id, text) => {
    setError(null)
    setEditingId(id)
    setEditingText(text)
  }

  const cancelEditing = () => {
    setEditingId(null)
    setEditingText('')
  }

  const saveEdit = async () => {
    if (!editingText.trim()) return
    try {
      setLoading(true)
      setError(null)
      const response = await axios.put(`/api/prompts/${editingId}`, { text: editingText.trim() })
      if (!response.data.success) throw new Error('Update failed')
      await loadPrompts()
      cancelEditing()
      flashNotice('已保存提示词')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '保存提示词失败，请重试')
    } finally {
      setLoading(false)
    }
  }

  const deletePrompt = async (id) => {
    if (!await askConfirm({ title: '删除提示词', message: '删除这条提示词？', confirmLabel: '删除', danger: true })) return
    try {
      setLoading(true)
      setError(null)
      const response = await axios.delete(`/api/prompts/${id}`)
      if (!response.data.success) throw new Error('Delete failed')
      await loadPrompts()
      flashNotice('已删除提示词')
    } catch (requestError) {
      setError(requestError.response?.data?.error || '删除提示词失败，请重试')
    } finally {
      setLoading(false)
    }
  }

  const selectPrompt = prompt => {
    onSelectPrompt?.(prompt.text)
    setActiveFeedbackId(prompt.id)
    flashNotice('已选用提示词')
    window.clearTimeout(copyTimerRef.current)
    copyTimerRef.current = window.setTimeout(() => setActiveFeedbackId(null), 1800)
  }

  const copyPromptText = (event, prompt) => {
    event.stopPropagation()
    Promise.resolve(navigator.clipboard?.writeText(prompt.text || '')).then(() => {
      setCopiedId(prompt.id)
      flashNotice('已复制到剪贴板')
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1800)
    }).catch(() => {
      setError('复制失败，请手动选择文本复制')
    })
  }

  return (
    <div className="drawer-content flex h-full flex-col">
      <div className="shrink-0 border-b border-line p-3">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
          <input
            value={query}
            onChange={event => setQuery(event.target.value)}
            aria-label="搜索提示词"
            placeholder="搜索提示词"
            className="prompt-collection-search h-9 w-full rounded-md border border-line bg-surface-0 pl-9 pr-3 text-sm text-fg-1 outline-none placeholder:text-fg-3 focus:border-fg-2"
          />
        </div>
        {error && (
          <div role="alert" className="mt-2 flex items-center justify-between gap-2 rounded border border-danger/25 bg-danger/10 px-3 py-2 text-xs text-danger">
            <span>{error}</span>
            <button type="button" onClick={loadPrompts} className="shrink-0 font-medium hover:text-fg-1">重试</button>
          </div>
        )}
        {notice && !error && (
          <div role="status" aria-live="polite" className="mt-2 flex items-center gap-1.5 rounded border border-line-strong bg-surface-2 px-3 py-1.5 text-xs text-fg-1">
            <Check size={13} aria-hidden="true" />
            <span>{notice.text}</span>
          </div>
        )}
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3 custom-scrollbar">
        {loading && prompts.length === 0 ? (
          <div className="flex h-32 items-center justify-center">
            <div className="size-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
          </div>
        ) : visiblePrompts.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center text-center text-fg-3">
            <PromptEmptyArt isSearch={Boolean(query.trim())} className="mb-2.5" />
            <p className="text-sm">{query ? '没有匹配的提示词' : '提示词库为空'}</p>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {visiblePrompts.map(prompt => (
              <motion.article
                key={prompt.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98 }}
                className="overflow-hidden rounded-md border border-line bg-surface-2/55 transition-colors hover:border-line-strong hover:bg-surface-2"
              >
                {editingId === prompt.id ? (
                  <div className="p-3">
                    <textarea
                      value={editingText}
                      onChange={event => setEditingText(event.target.value)}
                      aria-label="编辑提示词"
                      rows={5}
                      className="prompt-collection-textarea w-full resize-none rounded-md border border-line bg-surface-0 p-2.5 text-sm leading-5 text-fg-1 outline-none focus:border-fg-2"
                      autoFocus
                    />
                    <div className="mt-2 flex justify-end gap-1">
                      <button type="button" aria-label="取消编辑" title="取消" onClick={cancelEditing} className="btn btn-icon prompt-collection-action"><X size={14} /></button>
                      <button type="button" aria-label="保存提示词" title="保存" onClick={saveEdit} disabled={loading || !editingText.trim()} className="btn btn-icon is-active prompt-collection-action"><Check size={14} /></button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => selectPrompt(prompt)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          selectPrompt(prompt)
                        }
                      }}
                      className="prompt-collection-card-body cursor-pointer px-3 py-3 focus-visible:outline-2 focus-visible:outline-fg-2"
                    >
                      <p className="prompt-collection-text line-clamp-4 text-sm leading-5 text-fg-1">{prompt.text}</p>
                    </div>
                    <div className="flex items-center border-t border-line/70 px-2 py-1.5">
                      <time className="px-1 text-xs text-fg-3">
                        {new Date(prompt.createdAt).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })}
                      </time>
                      {activeFeedbackId === prompt.id && (
                        <span className="ml-2 inline-flex items-center gap-1 text-xs text-fg-1">
                          <Check size={12} aria-hidden="true" />已选用
                        </span>
                      )}
                      <div className="ml-auto flex items-center gap-1">
                        <button
                          type="button"
                          aria-label="复制提示词"
                          title={copiedId === prompt.id ? '已复制' : '复制'}
                          onClick={event => copyPromptText(event, prompt)}
                          disabled={loading}
                          className="btn btn-icon prompt-collection-action"
                        >
                          {copiedId === prompt.id ? <Check size={14} /> : <Copy size={14} />}
                        </button>
                        <button type="button" aria-label="编辑提示词" title="编辑" onClick={() => startEditing(prompt.id, prompt.text)} disabled={loading} className="btn btn-icon prompt-collection-action"><Edit2 size={14} /></button>
                        <button type="button" aria-label="删除提示词" title="删除" onClick={() => deletePrompt(prompt.id)} disabled={loading} className="btn btn-icon btn-danger prompt-collection-action"><Trash2 size={14} /></button>
                      </div>
                    </div>
                  </>
                )}
              </motion.article>
            ))}
          </AnimatePresence>
        )}
      </div>

      <div className="prompt-collection-footer shrink-0 border-t border-line px-3 py-2 text-xs text-fg-3">
        {query ? `${visiblePrompts.length} 条匹配` : `共 ${prompts.length} 条提示词`}
      </div>
    </div>
  )
}

export default PromptCollection
