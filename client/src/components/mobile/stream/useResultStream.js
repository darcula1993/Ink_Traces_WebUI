// MOB-M2-STREAM-20261203: data of the phone creation stream — this tool's tasks, server-sorted
// (newest first) with in-flight tasks pinned on top (their own `active=true` query). Polls only
// in-flight ids; a task turning terminal reloads the lists so it settles at its server position.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { ACTIVE_STATUSES, mergeTaskStatus } from '../../gallery/taskModel.js'
import { notifyLibraryChanged } from '../../../lib/librarySync.js'
import { mergeStreamTasks, STREAM_PAGE_SIZE, STREAM_POLL_DELAY, toStreamItems } from './streamModel.js'

export default function useResultStream({ mode, refreshToken }) {
  const [active, setActive] = useState([])
  const [recent, setRecent] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const seqRef = useRef(0)
  const listRef = useRef({ active: [], recent: [] })
  listRef.current = { active, recent }

  const reload = useCallback(async ({ quiet = false } = {}) => {
    const seq = ++seqRef.current
    if (!quiet) setLoading(true)
    try {
      const keep = Math.max(STREAM_PAGE_SIZE, Math.min(100, listRef.current.recent.length))
      const [activeResp, recentResp] = await Promise.all([
        axios.get('/api/tasks', { params: { type: mode, sort: 'newest', active: true, limit: 100, offset: 0 } }),
        axios.get('/api/tasks', { params: { type: mode, sort: 'newest', limit: keep, offset: 0 } }),
      ])
      if (seq !== seqRef.current) return
      setActive(activeResp.data?.tasks || [])
      setRecent(recentResp.data?.tasks || [])
      setTotal(Number(recentResp.data?.total) || 0)
      setError('')
    } catch (requestError) {
      if (seq === seqRef.current) setError(requestError.response?.data?.error || '结果加载失败')
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [mode])

  const loadMore = useCallback(async () => {
    if (loadingMore) return
    const offset = listRef.current.recent.length
    if (offset >= total) return
    setLoadingMore(true)
    const seq = seqRef.current
    try {
      const response = await axios.get('/api/tasks', { params: { type: mode, sort: 'newest', limit: STREAM_PAGE_SIZE, offset } })
      if (seq !== seqRef.current) return
      const page = response.data?.tasks || []
      setRecent(previous => {
        const known = new Set(previous.map(task => Number(task.id)))
        return [...previous, ...page.filter(task => !known.has(Number(task.id)))]
      })
      setTotal(Number(response.data?.total) || 0)
    } catch (requestError) {
      setError(requestError.response?.data?.error || '更多结果加载失败')
    } finally {
      setLoadingMore(false)
    }
  }, [loadingMore, mode, total])

  useEffect(() => {
    setActive([])
    setRecent([])
    setTotal(0)
    reload()
  }, [reload])

  const tokenRef = useRef(refreshToken)
  useEffect(() => {
    if (tokenRef.current === refreshToken) return
    tokenRef.current = refreshToken
    reload({ quiet: true })
  }, [refreshToken, reload])

  const merged = useMemo(() => mergeStreamTasks(active, recent), [active, recent])
  const activeIds = useMemo(() => merged.filter(task => ACTIVE_STATUSES.has(task.status || 'pending')).map(task => Number(task.id)), [merged])
  const activeKey = activeIds.join(',')

  useEffect(() => {
    if (!activeKey) return undefined
    let disposed = false
    const timer = window.setTimeout(async () => {
      if (document.hidden) { if (!disposed) reload({ quiet: true }); return }
      try {
        const response = await axios.get('/api/tasks/status', { params: { ids: activeKey } })
        if (disposed) return
        const updates = new Map((response.data?.tasks || []).map(task => [Number(task.id), task]))
        const missing = new Set((response.data?.missing_ids || []).map(Number))
        const apply = list => list.filter(task => !missing.has(Number(task.id))).map(task => {
          const update = updates.get(Number(task.id))
          return update ? mergeTaskStatus(task, update) : task
        })
        const settled = [...updates.values()].some(task => !ACTIVE_STATUSES.has(task.status))
        if (settled || missing.size) {
          if ([...updates.values()].some(task => task.status === 'succeeded')) notifyLibraryChanged({ source: 'mobile_stream_succeeded', mode })
          reload({ quiet: true })
        } else {
          setActive(apply)
          setRecent(apply)
        }
      } catch {
        if (!disposed) reload({ quiet: true })
      }
    }, STREAM_POLL_DELAY)
    return () => { disposed = true; window.clearTimeout(timer) }
  }, [activeKey, active, mode, reload])

  const items = useMemo(() => toStreamItems(merged), [merged])

  const patchTask = useCallback((taskId, patch) => {
    const update = list => list.map(task => Number(task.id) === Number(taskId) ? { ...task, ...patch } : task)
    setActive(update)
    setRecent(update)
  }, [])
  const dropTask = useCallback(taskId => {
    const keep = list => list.filter(task => Number(task.id) !== Number(taskId))
    setActive(keep)
    setRecent(keep)
    setTotal(previous => Math.max(0, previous - 1))
  }, [])

  return {
    items,
    loading,
    loadingMore,
    error,
    hasMore: recent.length < total,
    reload,
    loadMore,
    patchTask,
    dropTask,
  }
}
