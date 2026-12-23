import React, { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { Check, ChevronLeft, Copy, Eye, EyeOff, KeyRound, Plus, ShieldCheck } from 'lucide-react'
import './agentTokens.css'

const endpoint = '/api/agent-tokens'
const permissions = [
  ['tasks:read', '查询本令牌的任务'],
  ['results:download', '下载本令牌的结果和字幕'],
  ['assets:read', '查找和引用全局素材与角色卡'],
  ['assets:upload', '上传文件到全局素材库'],
  ['generate:image', '生成图片'],
  ['generate:video', '生成视频'],
  ['generate:audio', '生成音频'],
]
const labels = Object.fromEntries(permissions)
const date = value => new Date(value).toLocaleDateString('zh-CN')
const isPaid = scopes => scopes.some(s => s.startsWith('generate:'))

function Secret({ value, onDone }) {
  const [visible, setVisible] = useState(false)
  const [message, setMessage] = useState('')
  const field = useRef(null)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setMessage('已复制')
    } catch {
      setVisible(true)
      field.current?.select()
      setMessage('请手动复制选中的令牌')
    }
  }
  return <div className="agent-secret">
    <ShieldCheck size={28} />
    <h3>令牌已创建</h3>
    <p>请立即保存到调用端的私密文件。离开后无法再次查看，遗失后可撤销并重新创建。</p>
    <div className="agent-secret-field">
      <input ref={field} type={visible ? 'text' : 'password'} value={value} readOnly aria-label="新令牌" autoComplete="off" spellCheck={false} onFocus={event => event.target.select()} />
      <button type="button" className="btn btn-icon" aria-label={visible ? '隐藏令牌' : '显示令牌'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={16} /> : <Eye size={16} />}</button>
    </div>
    <div className="agent-actions">
      <button autoFocus type="button" className="btn btn-secondary" onClick={copy}><Copy size={16} />复制令牌</button>
      <button type="button" className="btn btn-primary" onClick={onDone}><Check size={16} />已保存</button>
    </div>
    <p role="status">{message}</p>
  </div>
}

function CreateToken({ busy, onSubmit, onCancel }) {
  const [name, setName] = useState('')
  const [days, setDays] = useState('30')
  const [maxTasks, setMaxTasks] = useState('1')
  const [scopes, setScopes] = useState(['tasks:read'])
  const paid = isPaid(scopes)
  function submit(event) {
    event.preventDefault()
    onSubmit({ name: name.trim(), scopes, expires_in_days: Number(days), max_tasks: paid && maxTasks ? Number(maxTasks) : null })
  }
  return <form className="agent-create" onSubmit={submit}>
    <h3>新建令牌</h3>
    <div className="agent-fields">
      <label>名称<input autoFocus required maxLength={48} placeholder="例如 Codex · 开发机" value={name} onChange={event => setName(event.target.value)} /></label>
      <label>有效天数<input required type="number" min="1" max="365" value={days} onChange={event => setDays(event.target.value)} /></label>
    </div>
    <fieldset>
      <legend>访问权限</legend>
      {permissions.slice(0, 4).map(([scope, label]) => <label key={scope}>
        <input type="checkbox" checked={scopes.includes(scope)} disabled={scope === 'tasks:read'}
          onChange={event => setScopes(event.target.checked ? [...scopes, scope] : scopes.filter(s => s !== scope))} />
        {label}
      </label>)}
    </fieldset>
    <fieldset>
      <legend>付费生成</legend>
      <div className="agent-options">
        {permissions.slice(4).map(([scope, label]) => <label key={scope}>
          <input type="checkbox" checked={scopes.includes(scope)}
            onChange={event => setScopes(event.target.checked ? [...scopes, scope] : scopes.filter(s => s !== scope))} />
          {label}
        </label>)}
      </div>
      {paid && <>
        <label className="agent-limit">累计任务上限<input type="number" min="1" max="100000" placeholder="不限" value={maxTasks} onChange={event => setMaxTasks(event.target.value)} /></label>
        <p>允许使用对应类型的已启用接口，费用未知时也可能扣费。留空不限次数，失败或删除的任务也计入上限。</p>
      </>}
    </fieldset>
    <div className="agent-actions">
      <button className="btn btn-secondary" disabled={busy} type="button" onClick={onCancel}>取消</button>
      <button className="btn btn-primary" disabled={busy || !name.trim()} type="submit">{paid ? '授权并创建' : '创建令牌'}</button>
    </div>
  </form>
}

export default function AgentTokens({ onBack, busy, setBusy }) {
  const [tokens, setTokens] = useState(null)
  const [secret, setSecret] = useState('')
  const [creating, setCreating] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const add = useRef(null)
  const scroll = useRef(null)
  useEffect(() => {
    const controller = new AbortController()
    axios.get(endpoint, { signal: controller.signal }).then(({ data }) => setTokens(data.tokens))
      .catch(e => {
        if (!controller.signal.aborted) setError(e.response?.data?.code === 'login_disabled'
          ? '请先启用平台登录保护，再创建 Agent 令牌。' : '令牌列表加载失败，请确认已登录并重新打开。')
      })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
    if (tokens && !secret && !creating) add.current?.focus()
  }, [creating, secret, Boolean(tokens)])
  async function change(body, id) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      if (id) {
        await axios.delete(endpoint + '/' + id, { data: {} })
        setTokens(current => current.map(item => item.id === id ? { ...item, revoked_at: new Date().toISOString() } : item))
        setConfirm(null)
      } else {
        const { data } = await axios.post(endpoint, body)
        setTokens(current => [data.token, ...current])
        setCreating(false)
        setSecret(data.secret)
      }
    } catch {
      setError('未确认操作结果，请重新打开列表核对。')
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  return <>
    <header className="ps-header">
      <div><h2 id="provider-settings-title"><KeyRound size={20} />Agent 令牌</h2><p>每个客户端使用独立令牌，可随时撤销。</p></div>
      <button type="button" disabled={busy} className="btn btn-outlined" onClick={onBack}><ChevronLeft size={16} />返回接口管理</button>
    </header>
    <div ref={scroll} className="agent-scroll">
      <div className="agent-panel">
        {error && <p className="ps-error" role="alert">{error}</p>}
        {!tokens && !error && <p role="status">读取中…</p>}
        {secret ? <Secret value={secret} onDone={() => setSecret('')} /> : creating
          ? <CreateToken busy={busy} onSubmit={body => change(body)} onCancel={() => { setCreating(false); setError('') }} />
          : tokens && <>
            <div className="agent-toolbar">
              <h3>已授权 {tokens.filter(t => !t.revoked_at && !t.expired).length}</h3>
              <button ref={add} type="button" className="btn btn-primary" disabled={busy} onClick={() => { setCreating(true); setConfirm(null); setError('') }}><Plus size={16} />新建令牌</button>
            </div>
            {!tokens.length && <div className="agent-empty">
              <KeyRound size={26} /><h3>连接你的编程助手</h3>
              <p>为 Codex 或 Claude Code 选择需要的权限。默认仅允许查询本令牌提交的任务，生成权限需单独开启。</p>
            </div>}
            {tokens.map(item => <article className="agent-row" key={item.id}>
              <div>
                <h4>{item.name}</h4>
                <p>{item.revoked_at ? '已撤销' : item.expired ? '已过期' : date(item.expires_at) + ' 到期'} · {item.last_used_at ? date(item.last_used_at) + ' 使用过' : '尚未使用'} · 已提交 {item.submitted}{item.max_tasks ? ' / ' + item.max_tasks : ''} 个任务</p>
                <p>{item.scopes.map(scope => labels[scope]).join(' · ')}</p>
              </div>
              {!item.revoked_at && !item.expired && (confirm === item.id
                ? <div className="agent-revoke" role="group" aria-label="撤销确认">
                  <p>立即停止新请求，已提交的任务会继续执行。</p>
                  <div className="agent-actions">
                    <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setConfirm(null)}>取消</button>
                    <button type="button" className="btn btn-danger" disabled={busy} onClick={() => change(null, item.id)}>确认撤销</button>
                  </div>
                </div>
                : <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setConfirm(item.id)}>撤销</button>)}
            </article>)}
          </>}
      </div>
    </div>
  </>
}
