'use strict'

const prefix = '/api/dsh-nearby/mobile/'
const byId = (id) => document.getElementById(id)
const MiB = 1024 * 1024
const kinds = { file: '文件', note: '留言', card: '提示词', skill: '技能包', plugin: '本地插件包', pack: '插件组合' }
const errors = {
  'permission-denied': '这台手机没有写入权限，请在所选电脑的移动端设备设置中检查。',
  'service-unknown': '所选电脑还没有登记邻座服务，请检查电脑上的邻座和移动端插件。',
  'service-unavailable': '所选电脑的邻座服务暂时不可用。',
  'bad-target': '请刷新后重新选择接收位置。',
  'host-changed': '电脑端的邻座连接已更新，请重新选择接收位置。',
  'room-changed': '所选房间已更换或关闭，请重新选择接收位置。',
  'no-room': '房间已关闭，请刷新。',
  'inbox-full': '电脑收件箱已满，请在电脑上清理后重试。',
  'room-full': '房间里的内容已达上限。',
  'room-already-open': '这台电脑已有访客房间，刷新后即可管理。',
  'room-opening': '这台电脑正在开房，请稍候。',
  'empty-note': '请输入留言。',
  'empty-card': '请输入提示词正文。',
  'not-found': '这条内容已移除，请刷新列表。',
  'file-changed': '文件已更改，请刷新列表。',
  'skill-not-found': '所选技能已移除，请重新打开技能列表。',
  'plugin-not-found': '所选本地插件已移除，请重新打开插件列表。',
  'plugin-list-changed': '电脑上的插件列表已变更，请重新勾选要分享的插件。',
  'plugin-manager-unavailable': '电脑上的插件管理暂不可用。',
  'upload-busy': '电脑正忙，请稍后再选文件。',
  'upload-expired': '这次上传已失效，请重新选取文件。',
  'upload-offset': '文件分段校验失败，请重新选取文件。',
  'upload-incomplete': '文件传输未完成，请重新选取文件。',
  'too-large': '内容超过手机扩展的传输上限。',
  'message-too-large': '内容超过 App 的传输上限。',
  'response-too-large': '电脑返回的内容超过 App 的接收上限。',
  'bad-request': '电脑无法处理这次请求，请检查填写的内容。',
  'request-failed': '这次请求失败，请检查电脑端邻座的状态。',
  timeout: '连接所选电脑超时，请检查配对连接。',
}
const invalidTargets = new Set(['bad-target', 'host-changed', 'room-changed', 'no-room'])
const transientStatus = new Set([408, 502, 503, 504])
const permanentBridgeErrors = new Set(['message-too-large', 'response-too-large', 'permission-denied', 'path-not-allowed', 'service-unknown'])
const catalogConfig = {
  skills: { path: 'skills', list: 'skill-list', empty: '电脑上没有可分享的技能。' },
  plugins: { path: 'local-plugins', list: 'plugin-list', empty: '电脑上没有以目录方式安装的插件。' },
  packs: { path: 'plugins', list: 'pack-list', empty: '电脑上没有可组合分享的插件。' },
}
const catalogs = new Map()
let snapshot = null
let scope = 'inbox'
let busy = false
let online = false
let connectionText = '正在连接已配对的电脑…'
let stateRead = null
let nearbyRead = null
let roomQrKey = ''
let loadedQr = false
let feedKey = ''
let feedSignal = ''
let nearbySignal = ''

function selectedDevice() {
  return window.__DSH_EXTENSION__?.device?.deviceId || ''
}

function hostName(state = snapshot) {
  return state?.defaultHostName || state?.hostName || selectedDevice() || '已配对的电脑'
}

function hostKey(state = snapshot) {
  return state?.hostId || (state ? `legacy:${hostName(state)}` : '')
}

function roomKey(state = snapshot) {
  return state?.room?.id || state?.room?.joinUrl || state?.room?.code || ''
}

function apiError(text, properties = {}) {
  return Object.assign(new Error(text), properties)
}

async function request(path, data) {
  if (typeof window.__dshHostFetch !== 'function') throw apiError('请从 DSH App 的扩展页打开邻座。', { disconnected: true })
  const options = data === undefined ? { method: 'GET' } : {
    method: 'POST', body: JSON.stringify(data), contentType: 'application/json',
    headers: { 'content-type': 'application/json' },
  }
  let response
  try {
    response = await window.__dshHostFetch('dsh-nearby', prefix + path, options)
  } catch (error) {
    const disconnected = !permanentBridgeErrors.has(error?.code)
    throw apiError(errors[error?.code] || '无法连接所选电脑，请检查 App 的配对连接。', { disconnected, transient: disconnected })
  }
  const result = await response.json().catch(() => null)
  if (response.ok && result?.ok) return result
  const code = result?.error || result?.code
  const disconnected = response.status === 401 || code === 'service-unknown' || code === 'service-unavailable' ||
    (response.status === 0 && !permanentBridgeErrors.has(code))
  const transient = (transientStatus.has(response.status) && code !== 'plugin-manager-unavailable') ||
    (disconnected && response.status === 0)
  let text = errors[code] || result?.detail || result?.message || '这次请求失败，请刷新后再试。'
  if (typeof code === 'string' && /[\u3400-\u9fff]/.test(code)) text = code
  if (response.status === 401) text = '电脑端会话已失效，请重新连接已配对的电脑。'
  else if (response.status === 0 && !errors[code]) text = '无法连接所选电脑，请检查 App 的配对连接。'
  throw apiError(text, { code, disconnected, transient })
}

function message(text = '', error = false) {
  const node = byId('message')
  node.textContent = text
  node.hidden = !text
  node.dataset.error = String(error)
}

function element(tag, text, className) {
  const el = document.createElement(tag)
  if (text !== undefined) el.textContent = text
  if (className) el.className = className
  return el
}

function button(text, run) {
  const el = element('button', text)
  el.type = 'button'
  el.addEventListener('click', run)
  return el
}

function guestUrl(raw) {
  try {
    const url = new URL(raw)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      /^\/r\/\d{4}\/?$/.test(url.pathname) && url.searchParams.get('k')) return url.href
  } catch {
    // 无效链接不能成为打开访客页的入口。
  }
  return ''
}

function guestLink(text, url) {
  const href = guestUrl(url)
  if (!href) return null
  const link = element('a', text)
  link.href = href
  link.rel = 'noopener noreferrer'
  return link
}

function query(path, fields) {
  return `${path}?${new URLSearchParams(fields)}`
}

function roomAvailable() {
  return Boolean(snapshot?.room && (!snapshot.hostId || snapshot.room.id))
}

function destination() {
  if (!online || !scope || (scope === 'room' && !roomAvailable())) return null
  const hostId = snapshot.hostId
  if (scope === 'inbox' && !hostId) return null
  const target = hostId ? { hostId, scope } : null
  if (target && scope === 'room') target.roomId = snapshot.room.id
  const label = scope === 'room' ? `房间「${snapshot.room.name || snapshot.room.code}」` : `「${hostName()}」的收件箱`
  return Object.freeze({ target: target && Object.freeze(target), host: hostKey(), room: scope === 'room' ? roomKey() : '', label })
}

function guardDestination(chosen) {
  if (!online) throw apiError(connectionText, { disconnected: true })
  if (chosen.host !== hostKey()) throw apiError(errors['host-changed'], { code: 'host-changed' })
  if (chosen.room && chosen.room !== roomKey()) throw apiError(errors['room-changed'], { code: 'room-changed' })
}

function updateControls() {
  const canAct = online && !busy
  const chosen = destination()
  byId('destinations').disabled = !canAct || !snapshot?.hostId
  byId('composer').disabled = !canAct || !chosen
  byId('room-controls').disabled = !canAct
  byId('nearby-controls').disabled = !canAct
  byId('refresh').disabled = busy || Boolean(stateRead)
  byId('upload').disabled = typeof window.__dshExtension?.pickFiles !== 'function'
  byId('share-pack').disabled = !byId('pack-list').querySelector('input:checked')
  byId('items').querySelectorAll('button').forEach((el) => { el.disabled = !canAct })
}

function renderRoom() {
  const room = snapshot?.room
  byId('room-loading').hidden = online
  byId('room-loading').textContent = snapshot ? '连接恢复后可管理房间。' : connectionText
  byId('open').hidden = !online || Boolean(room)
  byId('room').hidden = !online || !room
  const qrKey = room ? JSON.stringify([hostKey(), roomKey(), room.joinUrl]) : ''
  if (roomQrKey !== qrKey) {
    roomQrKey = qrKey
    loadedQr = false
    byId('qr').hidden = true
    byId('qr').removeAttribute('src')
    byId('show-qr').setAttribute('aria-expanded', 'false')
  }
  if (!room) return
  byId('room-name').textContent = room.name
  const expires = new Date(room.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  byId('room-info').textContent = `房间码 ${room.code} · ${room.onlineCount} 人在线 · ${expires} 关闭`
  const url = guestUrl(room.joinUrl)
  const link = byId('room-link')
  link.hidden = !url
  if (url) link.href = url
  else link.removeAttribute('href')
  const relay = room.relay?.state
  link.textContent = relay === 'up' ? '打开远程访客页' : '打开局域网访客页'
  byId('join-url').value = url
  byId('link-label').hidden = !url
  byId('show-qr').disabled = !url
  let relayText = '访客链接适用于房间所在的局域网。'
  if (relay === 'up' && url) relayText = '远程访客链接已就绪。'
  else if (relay === 'starting') relayText = url ? '正在准备远程访客链接，目前可使用局域网链接。' : '正在准备远程访客链接。'
  else if (!url) relayText = '电脑当前没有手机可以打开的访客链接。'
  else if (relay === 'failed') relayText = '远程访客链接不可用，目前使用局域网链接。'
  byId('relay-state').textContent = relayText
}

function renderState() {
  const room = snapshot?.room
  const directed = Boolean(snapshot?.hostId)
  const legacy = Boolean(snapshot && !directed)
  byId('host-name').textContent = hostName()
  const identity = snapshot?.defaultHostName || snapshot?.hostName ? ' · 主机名' : selectedDevice() ? ' · 设备 ID' : ''
  byId('device-label').textContent = `App 所选电脑${identity}`
  if (byId('status').textContent !== connectionText) byId('status').textContent = connectionText
  byId('upgrade').hidden = !legacy
  byId('inbox-option').hidden = legacy
  byId('to-inbox').checked = scope === 'inbox'
  byId('to-room').checked = scope === 'room'
  byId('to-room').disabled = !roomAvailable()
  byId('room-option-name').textContent = room ? `房间「${room.name || room.code}」` : '当前房间'
  byId('room-option-hint').textContent = room ? `房间访客可见 · 房间码 ${room.code}` : '开房后可选，房间访客可见'
  byId('upload-limit').textContent = typeof window.__dshExtension?.pickFiles === 'function'
    ? (legacy ? '每个文件最多 1 MiB' : 'App 会跳过超过 8 MiB 的文件。')
    : '当前 App 版本不支持选取文件。'
  byId('skills').hidden = !directed
  byId('packs').hidden = !directed
  const chosen = destination()
  byId('audience').textContent = online && !chosen
    ? (legacy ? '请先在访客房间管理中开房。' : '请选择接收位置后再发送。') : ''
  renderRoom()
  renderFeed(chosen)
  updateControls()
  if (online) {
    for (const id of Object.keys(catalogConfig)) {
      if (byId(id).open && !byId(id).hidden) void loadCatalog(id)
    }
  }
}

function applyState(current) {
  const differentHost = snapshot && hostKey(snapshot) !== hostKey(current)
  if (differentHost) {
    scope = ''
    for (const id of Object.keys(catalogConfig)) clearCatalog(id)
    byId('match-result').replaceChildren()
    byId('nearby').replaceChildren()
    nearbySignal = ''
  } else if (snapshot && current.hostId && scope === 'room' && roomKey() !== roomKey(current)) {
    scope = ''
  }
  if (!current.hostId) scope = current.room ? 'room' : 'inbox'
  snapshot = current
  online = true
  connectionText = '已连接'
  renderState()
}

function disconnect(text) {
  online = false
  connectionText = text
  byId('nearby').replaceChildren()
  byId('match-result').replaceChildren()
  nearbySignal = ''
  renderState()
}

function refresh() {
  if (stateRead) return stateRead
  stateRead = request('state').then(applyState, (error) => disconnect(error.message)).finally(() => {
    stateRead = null
    updateControls()
    if (online && byId('nearby-panel').open) void refreshNearby()
  })
  updateControls()
  return stateRead
}

async function refreshAfterChange() {
  if (stateRead) await stateRead
  await refresh()
}

async function perform(run, writes = false) {
  if (busy || !online) return
  busy = true
  message()
  updateControls()
  try {
    const changed = await run()
    if (writes && changed !== false) await refreshAfterChange()
  } catch (error) {
    if (error.code === 'skill-not-found') clearCatalog('skills')
    if (error.code === 'plugin-not-found') clearCatalog('plugins')
    if (error.code === 'plugin-list-changed') clearCatalog('packs')
    if (error.disconnected) disconnect(error.message)
    if (invalidTargets.has(error.code)) {
      if (snapshot?.hostId && (scope === 'room' || ['host-changed', 'bad-target'].includes(error.code))) scope = ''
      renderState()
    }
    const detail = writes && error.transient ? '请刷新确认是否已完成，再决定是否重试。' : ''
    message(error.message + detail, true)
    if (writes || invalidTargets.has(error.code)) await refreshAfterChange()
  } finally {
    busy = false
    updateControls()
  }
}

function withDestination(run) {
  const chosen = destination()
  if (chosen) void perform(() => run(chosen), true)
}

async function legacyTargetGuard(chosen) {
  await refreshAfterChange()
  guardDestination(chosen)
}

async function send(chosen, kind, values) {
  if (chosen.target) {
    guardDestination(chosen)
    await request('send', { target: chosen.target, kind, ...values })
  } else {
    await legacyTargetGuard(chosen)
    const path = { note: 'note', card: 'share-card', plugin: 'share-local-plugin' }[kind]
    await request(path, values)
  }
  message(`已发送到${chosen.label}。`)
}

function bytesText(size) {
  if (!Number.isFinite(size)) return ''
  if (size >= MiB) return `${(size / MiB).toFixed(1)} MiB`
  if (size >= 1024) return `${Math.ceil(size / 1024)} KiB`
  return `${size} B`
}

function itemMeta(item) {
  const date = item.at ? new Date(item.at).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
  const direction = { 'to-host': '访客发给电脑', 'to-guests': '发给访客', 'to-all': '房间留言', 'to-inbox': '' }[item.dir]
  return [kinds[item.kind], item.from, direction, date].filter(Boolean).join(' · ')
}

async function copyText(area) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(area.value)
      message('已复制。')
      return
    }
  } catch {
    // 使用文本框选区继续处理 WebView 剪贴板权限。
  }
  area.focus()
  area.select()
  try {
    if (document.execCommand?.('copy')) {
      message('已复制。')
      return
    }
  } catch {
    // 保留选区，让用户使用系统菜单完成复制。
  }
  message('已选中文本，可从系统菜单复制。')
}

function fillDetail(node, item) {
  const text = item.card?.body || item.pack?.code || item.text || ''
  const labelText = { card: '提示词正文', pack: '插件码', note: '留言全文' }[item.kind]
  if (!text) {
    node.replaceChildren(element('p', '这条内容没有可显示的正文。'))
    return
  }
  const label = element('label', labelText)
  const area = element('textarea')
  area.readOnly = true
  area.rows = item.kind === 'note' ? 4 : 7
  area.value = text
  label.append(area)
  node.replaceChildren(label, button(`复制${labelText}`, () => void copyText(area)))
  const metadata = item.card
    ? [item.card.author, ...(item.card.tags || [])].filter(Boolean).join(' · ')
    : item.pack?.names?.join(' · ')
  if (metadata) node.prepend(element('p', metadata))
}

function renderItem(item, chosen) {
  const row = element('li')
  row.dataset.itemId = item.id
  row.append(element('strong', item.title || kinds[item.kind] || '分享'), element('p', itemMeta(item)))
  const preview = item.text || item.preview
  if (preview) row.append(element('p', preview))
  const pathFields = { id: item.id, ...chosen.target }
  const actions = element('div', undefined, 'item-actions')
  if (chosen.target && ['card', 'pack', 'note'].includes(item.kind)) {
    const detail = element('div', undefined, 'item-detail')
    detail.hidden = true
    const view = button('查看', () => {
      if (!detail.hidden || detail.childElementCount) {
        detail.hidden = !detail.hidden
        view.textContent = detail.hidden ? '查看' : '收起'
        view.setAttribute('aria-expanded', String(!detail.hidden))
        return
      }
      void perform(async () => {
        guardDestination(chosen)
        const { item: full } = await request(query('item', pathFields))
        guardDestination(chosen)
        fillDetail(detail, full)
        detail.hidden = false
        view.textContent = '收起'
        view.setAttribute('aria-expanded', 'true')
      })
    })
    view.setAttribute('aria-expanded', 'false')
    actions.append(view)
    row.append(actions, detail)
  }
  if (['file', 'skill', 'plugin'].includes(item.kind)) {
    const size = bytesText(item.size)
    if (item.size > 8 * MiB) {
      const location = chosen.target?.scope === 'inbox' ? '电脑收件箱' : '电脑或房间访客页'
      row.append(element('p', `${size} · 超过 App 保存上限，请从${location}获取。`))
    } else if (typeof window.__dshExtension?.saveFile !== 'function') row.append(element('p', '当前 App 版本不支持保存文件。'))
    else {
      actions.append(button(size ? `保存文件 · ${size}` : '保存文件', () => void perform(async () => {
        guardDestination(chosen)
        const { name, base64 } = await request(query('download', pathFields))
        const { saved } = await window.__dshExtension.saveFile({ name, base64, mimeType: 'application/octet-stream' })
        if (saved) message('文件已保存。')
      })))
      row.append(actions)
    }
  }
  return row
}

function renderFeed(chosen) {
  byId('feed').hidden = !chosen
  if (!chosen) return
  const inbox = chosen.target?.scope === 'inbox'
  const source = inbox ? snapshot.inbox : snapshot.room
  const items = source?.items || []
  const count = source?.itemCount ?? items.length
  byId('feed-title').textContent = inbox ? `电脑收件箱（${count}）` : `房间内容（${count}）`
  const key = JSON.stringify([chosen.host, chosen.room])
  const ids = new Set(items.map((item) => item.id))
  const signal = JSON.stringify([key, [...ids]])
  if (signal === feedSignal) return
  const list = byId('items')
  if (key !== feedKey) list.replaceChildren()
  feedKey = key
  feedSignal = signal
  if (!items.length) {
    list.replaceChildren(element('li', inbox ? '收件箱暂无内容。' : '房间暂无内容。'))
    return
  }
  const rows = new Map()
  for (const row of [...list.children]) {
    if (ids.has(row.dataset.itemId)) rows.set(row.dataset.itemId, row)
    else row.remove()
  }
  let next = list.firstElementChild
  for (const item of items) {
    const row = rows.get(item.id) || renderItem(item, chosen)
    if (row !== next) list.insertBefore(row, next)
    next = row.nextElementSibling
  }
}

function clearCatalog(id) {
  catalogs.delete(id)
  byId(catalogConfig[id].list).replaceChildren()
}

function catalogRow(id, entry) {
  const row = element('li')
  const { name, version, description, title, files, bytes } = entry
  const meta = id === 'skills' ? [Number.isFinite(files) && `${files} 个文件`, bytesText(bytes)]
    : [title !== name && title, version]
  const heading = element('strong', name)
  if (id === 'packs') {
    const label = element('label', undefined, 'check')
    const input = element('input')
    input.type = 'checkbox'
    input.name = 'names'
    input.value = name
    label.append(input, heading)
    row.append(label)
  } else row.append(heading)
  if (meta.some(Boolean)) row.append(element('p', meta.filter(Boolean).join(' · ')))
  if (description && description !== title) row.append(element('p', description))
  if (id !== 'packs') {
    row.append(button('分享', () => withDestination((chosen) => {
      if (id === 'plugins' && !window.confirm(`把「${name}」打包发送到${chosen.label}？`)) return false
      const kind = id === 'skills' ? 'skill' : 'plugin'
      return send(chosen, kind, { name: id === 'skills' ? entry.id : name })
    })))
  }
  return row
}

async function loadCatalog(id) {
  if (!online || catalogs.has(id)) return
  const marker = {}
  catalogs.set(id, marker)
  const config = catalogConfig[id]
  const list = byId(config.list)
  list.replaceChildren(element('li', '正在读取所选电脑上的内容…'))
  updateControls()
  try {
    const data = await request(config.path)
    if (catalogs.get(id) !== marker) return
    const entries = data.skills || data.entries || []
    if (entries.length) list.replaceChildren(...entries.map((entry) => catalogRow(id, entry)))
    else list.replaceChildren(element('li', data.available === false ? errors['plugin-manager-unavailable'] : config.empty))
  } catch (error) {
    if (catalogs.get(id) !== marker) return
    const row = element('li', error.message)
    row.append(button('重试', () => {
      clearCatalog(id)
      void loadCatalog(id)
    }))
    list.replaceChildren(row)
    if (error.disconnected) disconnect(error.message)
  } finally {
    updateControls()
  }
}

function uploadProgress(text, size, received) {
  byId('upload-status').hidden = false
  const label = byId('upload-label')
  if (label.textContent !== text) label.textContent = text
  const progress = byId('upload-progress')
  progress.max = size || 1
  if (received === undefined) progress.removeAttribute('value')
  else progress.value = received
}

async function uploadRetry(path, data) {
  try {
    return await request(path, data)
  } catch (error) {
    if (!error.transient) throw error
    return request(path, data)
  }
}

async function uploadFile(chosen, file, label) {
  const { name, size, base64 } = file
  const limit = chosen.target ? 8 : 1
  if (!Number.isSafeInteger(size) || size < 0 || typeof base64 !== 'string' || base64.length !== Math.ceil(size / 3) * 4) {
    throw new Error('App 返回的文件内容不完整，请重新选取文件。')
  }
  if (size > limit * MiB) throw new Error(`每个文件最多 ${limit} MiB。`)
  guardDestination(chosen)
  if (!chosen.target) {
    await legacyTargetGuard(chosen)
    await request('upload', { name, base64 })
    return
  }
  const { uploadId, partBytes } = await request('upload-start', { target: chosen.target, name, size })
  let finishStarted = false
  try {
    if (!uploadId || !Number.isSafeInteger(partBytes) || partBytes <= 0 || partBytes > MiB || partBytes % 3) {
      throw new Error('电脑返回的分段大小无效，请检查电脑端邻座的版本。')
    }
    const partChars = partBytes / 3 * 4
    for (let offset = 0; offset < size; offset += partBytes) {
      const start = offset / 3 * 4
      const { received } = await uploadRetry('upload-part', { uploadId, offset, base64: base64.slice(start, start + partChars) })
      if (received !== Math.min(size, offset + partBytes)) throw apiError(errors['upload-offset'], { code: 'upload-offset' })
      uploadProgress(label, size, received)
    }
    uploadProgress(`正在保存 ${label}`, size)
    finishStarted = true
    await uploadRetry('upload-finish', { uploadId })
  } catch (error) {
    if (uploadId && (!finishStarted || !error.transient)) await request('upload-cancel', { uploadId }).catch(() => {})
    throw error
  }
}

async function upload(chosen) {
  const files = await window.__dshExtension.pickFiles({ multiple: true })
  if (!files.length) {
    message('没有收到可上传的文件。')
    return false
  }
  let finished = 0
  try {
    for (const file of files) {
      const label = `${file.name}（${finished + 1}/${files.length}）`
      try {
        uploadProgress(`正在上传 ${label}`, file.size)
        await uploadFile(chosen, file, label)
        finished += 1
      } catch (error) {
        error.message = `${file.name}：${error.message}${finished ? ` 已发送 ${finished} 个文件。` : ''}`
        throw error
      }
    }
  } finally {
    byId('upload-status').hidden = true
  }
  message(`已将 ${finished} 个文件发送到${chosen.label}。`)
}

async function refreshNearby() {
  if (nearbyRead) return
  const host = hostKey()
  nearbyRead = request('nearby')
  try {
    const { peers } = await nearbyRead
    if (!online || host !== hostKey()) return
    const links = (peers || []).flatMap((peer) => {
      const room = peer.room
      const url = guestUrl(room?.joinUrl)
      return url ? [{ text: `${room.code} · ${room.name || peer.name}`, url }] : []
    })
    const signal = JSON.stringify(links)
    if (nearbySignal === signal) return
    nearbySignal = signal
    byId('nearby').replaceChildren(...links.map(({ text, url }) => {
      const row = element('li')
      row.append(guestLink(text, url))
      return row
    }))
  } catch (error) {
    if (!online || host !== hostKey()) return
    nearbySignal = ''
    byId('nearby').replaceChildren(element('li', error.message))
  } finally {
    nearbyRead = null
  }
}

function bindForm(id, run) {
  const form = byId(id)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    run(form)
  })
}

byId('destinations').addEventListener('change', (event) => {
  if (!online || busy) return
  scope = event.target.value
  message()
  renderState()
})
byId('refresh').addEventListener('click', () => void refresh())
byId('upload').addEventListener('click', () => withDestination(upload))

for (const kind of ['note', 'card']) {
  bindForm(kind, (form) => {
    const values = Object.fromEntries(new FormData(form))
    withDestination(async (chosen) => {
      await send(chosen, kind, values)
      form.reset()
    })
  })
}
for (const id of Object.keys(catalogConfig)) {
  byId(id).addEventListener('toggle', () => { if (byId(id).open) void loadCatalog(id) })
}
byId('pack').addEventListener('change', updateControls)
bindForm('pack', (form) => {
  const names = [...new Set(new FormData(form).getAll('names'))]
  if (!names.length) return
  if (names.length > 120) return message('每次最多选择 120 个插件。', true)
  withDestination(async (chosen) => {
    await send(chosen, 'pack', { names })
    form.reset()
  })
})

bindForm('open', (form) => {
  const { value: name } = form.elements.namedItem('name')
  const { checked: relay } = form.elements.namedItem('relay')
  const hostId = snapshot?.hostId
  void perform(async () => {
    await request('open', { name, relay, hostId })
    form.reset()
    message('访客房间已开启。')
  }, true)
})
byId('close').addEventListener('click', () => {
  const hostId = snapshot?.hostId
  const roomId = snapshot?.room?.id
  void perform(async () => {
    if (!window.confirm('关闭房间后访客链接将失效。确定关房？')) return false
    await request('close', { hostId, roomId })
    message('房间已关闭。')
  }, true)
})
byId('show-qr').addEventListener('click', () => {
  const hostId = snapshot?.hostId
  const room = snapshot?.room
  const key = roomQrKey
  void perform(async () => {
    const img = byId('qr')
    if (img.hidden && !loadedQr) {
      const path = hostId && room.id ? query('qr', { hostId, roomId: room.id }) : 'qr'
      const { dataUrl, code } = await request(path)
      if (key !== roomQrKey || code !== room.code) throw apiError(errors['room-changed'], { code: 'room-changed' })
      if (!/^data:image\/(?:png|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) throw new Error('电脑返回的二维码无效。')
      img.src = dataUrl
      loadedQr = true
    }
    img.hidden = !img.hidden
    byId('show-qr').setAttribute('aria-expanded', String(!img.hidden))
  })
})

byId('nearby-panel').addEventListener('toggle', () => {
  if (online && byId('nearby-panel').open) void refreshNearby()
})
bindForm('match', (form) => {
  const code = form.elements.namedItem('code').value.trim()
  const result = byId('match-result')
  result.replaceChildren()
  void perform(async () => {
    if (/^\d{4}$/.test(code)) {
      const match = await request(query('match-room', { code }))
      const link = match.found && guestLink(match.name ? `进入 ${match.name}` : '进入房间', match.joinUrl)
      if (link) result.append(link)
      else result.textContent = '所选电脑附近没有找到这个房间，请核对房间码。'
    } else {
      const link = guestLink('打开访客页', code)
      if (link) result.append(link)
      else result.textContent = '请输入 4 位房间码或完整的邻座访客链接。'
    }
  })
})

renderState()
if (typeof window.__dshHostFetch === 'function' || document.readyState === 'complete') void refresh()
else window.addEventListener('load', () => void refresh(), { once: true })
setInterval(() => { if (!busy && !document.hidden) void refresh() }, 5000)
document.addEventListener('visibilitychange', () => { if (!busy && !document.hidden) void refresh() })
