// Pure helpers for the Cupsy remote library page. A numeric id is a local record; a string id is the Cupsy
// asset id of something that exists only in the account (server/cupsy_library.py).
export const isRemoteOnly = asset => typeof asset?.id === 'string' && !/^\d+$/.test(asset.id)
export const needsImport = asset => asset?.local === false
// 'absent': every enabled account was read and none lists it, so Cupsy would reject the reference.
export const canReference = asset => asset?.status === 'active' && asset.remote_state !== 'absent'

export function splitDeleteIds(assets) {
  const external = assets.filter(isRemoteOnly).map(asset => asset.id)
  return { ids: assets.filter(asset => !isRemoteOnly(asset)).map(asset => asset.id), ...(external.length ? { external_ids: external } : {}) }
}

export function deleteMessage(assets) {
  const names = assets.slice(0, 3).map(asset => `「${asset.name || `Asset ${asset.id}`}」`).join('、')
  const accounts = [...new Set(assets.map(asset => asset.account).filter(Boolean))]
  const lost = assets.filter(needsImport).length
  return [
    `从 Cupsy ${accounts.length ? `账户「${accounts.join('」「')}」` : '账户'}永久删除${names}${assets.length > 3 ? `等 ${assets.length} 个素材` : ''}，无法撤销。`,
    lost ? `${assets.length === 1 ? '它' : `其中 ${lost} 个`}没有本机副本，删除后无法找回。` : '',
    '本地素材库和画布中的副本保留。',
  ].join('')
}

// 503 means the server never got to the item (a slow account used up the time, or other deletions were running).
export function deleteFailure(removed, failed) {
  const waiting = failed.filter(item => item.status === 503).length, refused = failed.length - waiting
  return `${[`${removed} 个已移除`, refused && `${refused} 个删除失败`, waiting && `${waiting} 个因 Cupsy 繁忙尚未处理`].filter(Boolean).join('，')}，请重试`
}

// What the page says about the live account. null: read completely, nothing to explain.
export function remoteNotice(remote) {
  if (!remote || remote.state === 'ok') return null
  if (remote.state === 'unconfigured') return { retry: false, text: '没有启用的 Cupsy 接口配置，这里只显示本机上传过的记录。' }
  if (remote.state === 'pending') return { retry: false, text: 'Cupsy 响应较慢，仍在读取账户素材，读到后会自动更新。' }
  const failed = (remote.accounts || []).filter(account => !account.ok)
  const reasons = failed.map(account => `「${account.label}」：${account.error}`).join('；')
  return { retry: true, text: `未能读取 Cupsy 账户${reasons}。${remote.state === 'partial' ? '该账户的素材可能不完整。' : '这里只显示本机上传过的记录。'}` }
}

// The server downloads in the background and answers `pending` meanwhile. Resolves with the final answer, or null when
// `active` turns false or `signal` aborts; rejects on failure or after `limit` ms.
export async function awaitReady(send, { signal, active = () => true, onWait, limit = 90000, interval = 1000 } = {}) {
  for (const until = Date.now() + limit; ;) {
    const { data } = await send()
    if (signal?.aborted || !active()) return null
    if (!data.pending) return data
    if (Date.now() > until) throw new Error('Cupsy 响应较慢，文件仍在后台读取，请稍后再试')
    onWait?.()
    await new Promise(resolve => setTimeout(resolve, interval))
    if (signal?.aborted || !active()) return null
  }
}
