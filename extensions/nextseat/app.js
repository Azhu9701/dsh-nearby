'use strict'

const prefix = '/api/dsh-nearby/mobile/'
const byId = (id) => document.getElementById(id)
const MiB = 1024 * 1024
const nativeFileLimit = 8 * MiB
const kinds = { file: '文件', note: '留言', card: '提示词', skill: '技能包', plugin: '本地插件包', pack: '插件组合' }
const packActions = { install: '安装', enable: '启用', 'manual-update': '需手动更新', skip: '已安装' }
const installStatuses = { pending: '待确认', running: '处理中', succeeded: '已完成', failed: '失败', rejected: '已拒绝', cancelled: '已取消' }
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
  'invalid-pack': '无法读取此插件码。请重新复制完整的插件码。',
  'nothing-to-install': '这串插件码里没有可以安装或启用的插件。',
  'install-plan-changed': '电脑上的插件状态已变更，请重新预览并申请。',
  'archive-invalid': '压缩包无法按所选类型安装，请确认是有效的技能或本地插件包。',
  'install-unavailable': '暂时无法在这台电脑上申请安装。请在电脑端检查邻座与插件管理。',
  'install-expired': '这条安装申请已过期，请重新申请。',
  'install-not-pending': '申请已被处理，无法取消。',
  'install-busy': '安装正在处理中，请稍后查看安装请求。',
  'relay-unavailable': '这台电脑暂时无法启用远程访客链接。',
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
let roomLinksSignal = ''
let participantsSignal = ''
let installRead = null
let installRequests = []
let installsLoaded = false
let installStatus = ''
let installSignal = ''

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

function hasFeature(feature) {
  return Boolean(snapshot?.hostId && snapshot.features?.[feature] === true)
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
    throw apiError(errors[error?.code] || '无法连接所选电脑，请检查 App 的配对连接。', { code: error?.code, disconnected, transient: disconnected })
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

function destination(place = scope) {
  if (!online || !place || (place === 'room' && !roomAvailable())) return null
  const hostId = snapshot.hostId
  if (place === 'inbox' && !hostId) return null
  const target = hostId ? { hostId, scope: place } : null
  if (target && place === 'room') target.roomId = snapshot.room.id
  const label = place === 'room' ? `房间「${snapshot.room.name || snapshot.room.code}」` : `「${hostName()}」的收件箱`
  return Object.freeze({ target: target && Object.freeze(target), host: hostKey(), room: place === 'room' ? roomKey() : '', label })
}

function guardHost(host) {
  if (!online) throw apiError(connectionText, { disconnected: true })
  if (host !== hostKey()) throw apiError(errors['host-changed'], { code: 'host-changed' })
}

function guardDestination(chosen) {
  guardHost(chosen.host)
  if (chosen.room && chosen.room !== roomKey()) throw apiError(errors['room-changed'], { code: 'room-changed' })
}

function confirmAction(text, label, danger = false) {
  const dialog = byId('confirmation')
  const action = byId('confirmation-action')
  if (typeof dialog.showModal !== 'function') return Promise.resolve(window.confirm(text))
  byId('confirmation-text').textContent = text
  action.textContent = label
  action.className = danger ? 'danger' : 'primary'
  dialog.returnValue = ''
  dialog.showModal()
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true })
  })
}

function updateControls() {
  const canAct = online && !busy
  const chosen = destination()
  const canManage = hasFeature('manage')
  const selectedPacks = Boolean(byId('pack-list').querySelector('input:checked'))
  byId('destinations').disabled = !canAct || !snapshot?.hostId
  byId('composer').disabled = !canAct || !chosen
  byId('pack-controls').disabled = !canAct || (!chosen && !canManage)
  byId('receive-pack-controls').disabled = !canAct || !canManage
  byId('room-controls').disabled = !canAct
  byId('nearby-controls').disabled = !canAct
  byId('refresh').disabled = busy || Boolean(stateRead)
  byId('upload').disabled = typeof window.__dshExtension?.pickFiles !== 'function'
  byId('share-pack').disabled = !chosen || !selectedPacks
  byId('export-pack').disabled = !canManage || !selectedPacks
  byId('items').querySelectorAll('button, select').forEach((el) => { el.disabled = !canAct })
  byId('install-requests').querySelectorAll('button').forEach((el) => { el.disabled = !canAct })
}

function relayActive(state) {
  return state === 'up' || state === 'starting'
}

function renderRoomLinks(room, active) {
  const variants = hasFeature('roomDetails') && Array.isArray(room?.urls) ? room.urls : []
  const urls = new Set(active ? [active] : [])
  const alternatives = []
  for (const entry of variants) {
    const url = !entry?.local && guestUrl(entry?.url)
    if (!url || urls.has(url)) continue
    urls.add(url)
    const type = ['relay', 'tunnel'].includes(entry.iface) ? '远程访客链接' : '局域网链接'
    alternatives.push({ url, label: type === '局域网链接' && entry.iface ? `${type} · ${entry.iface}` : type })
  }
  const signal = JSON.stringify([hostKey(), roomKey(), alternatives])
  if (signal === roomLinksSignal) return
  roomLinksSignal = signal
  const panel = byId('room-other-links')
  panel.hidden = !alternatives.length
  byId('room-links').replaceChildren(...alternatives.map(({ url, label }) => {
    const row = element('li')
    const field = element('label', label, 'link-field')
    const input = element('input')
    input.readOnly = true
    input.value = url
    field.append(input)
    const actions = element('div', undefined, 'links')
    const copy = button('复制链接', () => void copyText(input))
    copy.setAttribute('aria-label', `复制${label}`)
    actions.append(guestLink('打开访客页', url), copy)
    row.append(field, actions)
    return row
  }))
}

function renderParticipants(room) {
  const panel = byId('room-participants')
  const participants = Array.isArray(room?.participants) ? room.participants : []
  panel.hidden = !hasFeature('roomDetails') || !room
  if (panel.hidden) return
  const signal = JSON.stringify([roomKey(), participants])
  if (signal === participantsSignal) return
  participantsSignal = signal
  byId('participants-summary').textContent = participants.length ? `访客（${participants.length} 人来过）` : '访客'
  const list = byId('participants-list')
  if (!participants.length) {
    list.replaceChildren(element('li', '还没有访客加入。', 'empty'))
    return
  }
  list.replaceChildren(...participants.map((guest) => {
    const row = element('li', undefined, 'split')
    row.append(element('span', guest.name || '访客'), element('small', guest.online ? '在线' : '已离开'))
    return row
  }))
}

function renderRoom() {
  const room = snapshot?.room
  const detailed = hasFeature('roomDetails')
  byId('room-loading').hidden = online
  byId('room-loading').textContent = snapshot ? '连接恢复后可管理房间。' : connectionText
  byId('room-options').hidden = !detailed
  byId('room-options').disabled = !detailed
  byId('open-room-name').maxLength = detailed ? 60 : 48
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
  const url = guestUrl(room?.joinUrl)
  renderRoomLinks(room, url)
  renderParticipants(room)
  if (!room) return
  byId('room-name').textContent = room.name || `邻座 ${room.code}`
  const expires = new Date(room.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const info = [room.code && `房间码 ${room.code}`, `${room.onlineCount ?? 0} 人在线`, `${expires} 关闭`]
  if (detailed) info.push(room.hostName && `主持人 ${room.hostName}`, Number.isFinite(room.itemCount) && `${room.itemCount} 项`, bytesText(room.totalBytes))
  byId('room-info').textContent = info.filter(Boolean).join(' · ')
  const link = byId('room-link')
  link.hidden = !url
  if (url) link.href = url
  else link.removeAttribute('href')
  const relay = room.relay?.state
  link.textContent = relay === 'up' ? '打开远程访客页' : '打开局域网访客页'
  const activeField = byId('join-url')
  if (activeField.value !== url) activeField.value = url
  for (const id of ['link-label', 'show-qr', 'invite', 'copy-room-link']) byId(id).hidden = !url
  const relayButton = byId('room-relay')
  relayButton.hidden = !detailed || !room.id
  relayButton.textContent = relayActive(relay) ? '关闭远程访客链接'
    : ['failed', 'closed'].includes(relay) ? '重试远程访客链接' : '启用远程访客链接'
  const hasLanLink = Boolean(url || !byId('room-other-links').hidden)
  let relayText = hasLanLink ? '访客链接适用于房间所在的局域网。' : '电脑当前没有手机可以打开的访客链接。'
  if (relay === 'up' && url) relayText = '远程访客链接已就绪。'
  else if (relay === 'starting') relayText = `正在准备远程访客链接。${hasLanLink ? '目前可使用局域网链接。' : ''}`
  else if (relay === 'stopping') relayText = '正在关闭远程访客链接。'
  else if (['failed', 'closed'].includes(relay)) relayText = `远程访客链接不可用。${hasLanLink ? '可使用局域网链接，或重试生成远程链接。' : '请重试，或检查电脑端的远程连接配置。'}`
  if (byId('relay-state').textContent !== relayText) byId('relay-state').textContent = relayText
}

function largeFileInstructions(chosen, action = '上传') {
  const inbox = !chosen || chosen.target?.scope === 'inbox'
  if (!hasFeature('manage')) {
    if (!inbox && action === '上传') return '可在房间访客页上传，文件会发给房主。'
    if (!inbox) return '请在同一台电脑的「邻座 → 房间里的东西」保存文件。'
    if (action === '下载') return '请在同一台电脑的「邻座 → 远程收件箱 → 查看收件」下载。'
    return '升级电脑上的邻座后，可在「远程收件箱」上传大文件。'
  }
  const entry = '在 App 打开「电脑插件 → 邻座」（需要配对设备的管理权限），也可直接打开同一台电脑上的邻座。'
  if (inbox) {
    const control = action === '下载' ? '查看收件' : '发文件到收件箱'
    return `${entry}选择「远程收件箱 → ${control}」。收件箱单个文件最多 2 GiB。`
  }
  if (action === '下载') {
    return `${entry}在「房间里的东西」找到对应文件，选择保存或下载包。`
  }
  const relayLimit = snapshot.room?.relay?.state === 'up'
    ? '远程访客链接启用时，房间单个文件最多 95 MiB。更大的文件可发到「远程收件箱」，单个文件最多 2 GiB。' : ''
  return `${entry}选择「放到房间里 → 选文件放进去」。${relayLimit}`
}

function renderState() {
  const room = snapshot?.room
  const directed = Boolean(snapshot?.hostId)
  const legacy = Boolean(snapshot && !directed)
  const canManage = hasFeature('manage')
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
  byId('export-pack').hidden = !canManage
  byId('pack-output').hidden = !canManage || !byId('exported-pack').value
  byId('receive-pack-panel').hidden = !canManage
  byId('paste-pack').hidden = !navigator.clipboard?.readText
  byId('install-panel').hidden = !canManage
  const chosen = destination()
  byId('large-file-help').hidden = !chosen && !canManage
  byId('large-file-instructions').textContent = largeFileInstructions(chosen)
  byId('audience').textContent = online && !chosen
    ? (legacy ? '请先在访客房间管理中开房。' : '请选择接收位置后再发送。') : ''
  renderRoom()
  renderFeed(chosen)
  renderInstallRequests()
  updateControls()
  if (online) {
    for (const id of Object.keys(catalogConfig)) {
      if (byId(id).open && !byId(id).hidden) void loadCatalog(id)
    }
  }
}

function applyState(current) {
  const differentHost = snapshot && hostKey(snapshot) !== hostKey(current)
  const hostField = byId('open-host-name')
  const useDefault = !snapshot || differentHost || hostField.value === hostField.defaultValue
  const defaultName = hostName(current).slice(0, 40)
  if (hostField.defaultValue !== defaultName) hostField.defaultValue = defaultName
  if (useDefault && hostField.value !== defaultName) hostField.value = defaultName
  if (differentHost) {
    scope = ''
    byId('open').reset()
    for (const id of Object.keys(catalogConfig)) clearCatalog(id)
    byId('match-result').replaceChildren()
    byId('nearby').replaceChildren()
    nearbySignal = ''
  } else if (snapshot && current.hostId && scope === 'room' && roomKey() !== roomKey(current)) {
    scope = ''
  }
  if (differentHost || current.features?.manage !== snapshot?.features?.manage) {
    byId('exported-pack').value = ''
    byId('received-code').value = ''
    byId('received-pack-preview').replaceChildren()
    installRead = null
    installRequests = []
    installsLoaded = false
    installStatus = ''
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

function refresh(manual = false) {
  if (stateRead) return stateRead
  stateRead = request('state').then((current) => {
    if (manual) catalogs.clear()
    applyState(current)
  }, (error) => disconnect(error.message)).finally(() => {
    stateRead = null
    updateControls()
    if (online && byId('nearby-panel').open) void refreshNearby()
    if (manual || !installsLoaded || byId('install-panel').open || installRequests.some((item) => ['pending', 'running'].includes(item.status))) {
      void refreshInstallRequests()
    }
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
  const text = area.value
  if (!text) return
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      message('已复制。')
      return
    }
  } catch {
    // 使用文本框选区继续处理 WebView 剪贴板权限。
  }
  if (!area.isConnected || area.value !== text) return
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
  message('请在文本框中长按，使用系统菜单复制。')
}

async function inviteGuests() {
  const link = byId('join-url')
  if (!link.value) return
  const invite = { title: byId('room-name').textContent, url: link.value }
  try {
    if (navigator.share && (!navigator.canShare || navigator.canShare(invite))) {
      await navigator.share(invite)
      return
    }
  } catch (error) {
    if (error.name === 'AbortError') return
  }
  await copyText(link)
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

function packPreviewList(rows) {
  const list = element('ul', undefined, 'pack-preview-list')
  for (const entry of rows) {
    const row = element('li')
    row.append(element('strong', [entry.name, entry.version].filter(Boolean).join('@')))
    const action = packActions[entry.action]
    row.append(element('p', [action, entry.note].filter(Boolean).join(' · ')))
    list.append(row)
  }
  return list
}

async function showPackPreview(chosen, source, node, isCurrent = () => true) {
  guardDestination(chosen)
  node.replaceChildren()
  const { rows } = await request('pack-preview', { target: chosen.target, ...source })
  guardDestination(chosen)
  if (!isCurrent()) return
  if (!rows.length) {
    node.append(element('p', '插件码没有可预览的插件。'))
    return
  }
  node.append(packPreviewList(rows))
  if (rows.some(({ action }) => ['install', 'enable'].includes(action))) {
    node.append(button('申请安装', () => {
      if (isCurrent()) requestInstallation(chosen, 'pack', source)
    }))
  } else node.append(element('p', '这些插件目前没有可安装或启用的项目。'))
}

function requestInstallation(chosen, kind, source) {
  void perform(async () => {
    guardDestination(chosen)
    const { request: entry } = await request('install-request', { target: chosen.target, kind, ...source })
    guardHost(chosen.host)
    rememberInstallRequest(entry)
    byId('install-panel').open = true
    message(entry.status === 'running' ? '电脑正在处理这条安装申请。' : '待确认。请打开「电脑插件 → 邻座 → 安装请求」。')
  }, true)
}

function renderZipInstallation(item, chosen) {
  const picker = element('details', undefined, 'subpanel')
  const form = element('form')
  const label = element('label', '压缩包类型')
  const select = element('select')
  select.required = true
  const options = [['', '请选择类型'], ['skill', '技能包'], ['plugin', '本地插件包']]
  for (const [value, text] of options) {
    const option = element('option', text)
    option.value = value
    select.append(option)
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (['skill', 'plugin'].includes(select.value)) requestInstallation(chosen, select.value, { id: item.id })
  })
  label.append(select)
  const submit = element('button', '申请安装')
  submit.type = 'submit'
  form.append(label, submit)
  picker.append(element('summary', '申请安装这个 ZIP 文件'), form)
  return picker
}

function renderItem(item, chosen) {
  const row = element('li')
  row.dataset.itemId = item.id
  const title = item.title || item.name || kinds[item.kind] || '分享'
  row.append(element('strong', title), element('p', itemMeta(item)))
  const preview = item.text || item.preview
  if (preview) row.append(element('p', preview))
  const pathFields = { id: item.id, ...chosen.target }
  const canManage = hasFeature('manage') && chosen.target
  const binary = ['file', 'skill', 'plugin'].includes(item.kind)
  const actions = element('div', undefined, 'item-actions')
  const detail = element('div', undefined, 'item-detail')
  if (chosen.target && ['card', 'pack', 'note'].includes(item.kind)) {
    const fullDetail = element('div')
    fullDetail.hidden = true
    const view = button('查看', () => {
      if (fullDetail.childElementCount) {
        fullDetail.hidden = !fullDetail.hidden
        view.textContent = fullDetail.hidden ? '查看' : '收起'
        view.setAttribute('aria-expanded', String(!fullDetail.hidden))
        return
      }
      void perform(async () => {
        guardDestination(chosen)
        const { item: full } = await request(query('item', pathFields))
        guardDestination(chosen)
        fillDetail(fullDetail, full)
        fullDetail.hidden = false
        view.textContent = '收起'
        view.setAttribute('aria-expanded', 'true')
      })
    })
    view.setAttribute('aria-expanded', 'false')
    actions.append(view)
    detail.append(fullDetail)
  }
  if (binary) {
    const size = bytesText(item.size)
    if (item.size > nativeFileLimit) {
      row.append(element('p', `${size} · 超过手机扩展的 8 MiB 保存上限。${largeFileInstructions(chosen, '下载')}`))
    } else if (typeof window.__dshExtension?.saveFile !== 'function') {
      row.append(element('p', `当前 App 版本不支持保存文件。${largeFileInstructions(chosen, '下载')}`))
    } else {
      actions.append(button(size ? `保存文件 · ${size}` : '保存文件', () => void perform(async () => {
        guardDestination(chosen)
        const { name, base64 } = await request(query('download', pathFields))
        guardDestination(chosen)
        const { saved } = await window.__dshExtension.saveFile({ name, base64, mimeType: 'application/octet-stream' })
        if (saved) message('文件已保存。')
      })))
    }
  }
  if (canManage && item.kind === 'card') {
    actions.append(button('导入提示词库', () => void perform(async () => {
      guardDestination(chosen)
      const { duplicate } = await request('item-action', { target: chosen.target, id: item.id, action: 'import' })
      message(duplicate ? '提示词已在这台电脑的提示词库中。' : '已导入这台电脑的提示词库。')
    }, true)))
  }
  if (canManage && item.kind === 'pack') {
    const packPreview = element('div')
    const previewButton = button('预览安装', () => void perform(() => showPackPreview(chosen, { id: item.id }, packPreview)))
    actions.append(previewButton)
    detail.append(packPreview)
  }
  if (canManage && ['skill', 'plugin'].includes(item.kind)) {
    actions.append(button('申请安装', () => requestInstallation(chosen, item.kind, { id: item.id })))
  }
  if (canManage && item.kind === 'file' && /\.zip$/i.test(item.name || title)) detail.append(renderZipInstallation(item, chosen))
  if (canManage && chosen.target.scope === 'inbox') {
    const remove = button('从收件箱移除', () => void perform(async () => {
      if (!(await confirmAction(`从这台电脑的收件箱移除「${title}」？`, '移除', true))) return false
      guardDestination(chosen)
      await request('item-action', { target: chosen.target, id: item.id, action: 'remove' })
      message('已从收件箱移除。')
    }, true))
    remove.className = 'danger'
    actions.append(remove)
  }
  if (actions.childElementCount) row.append(actions)
  if (detail.childElementCount) row.append(detail)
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
  const key = JSON.stringify([chosen.host, chosen.room, hasFeature('manage'), typeof window.__dshExtension?.saveFile === 'function'])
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

function rememberInstallRequest(entry) {
  installRead = null
  installRequests = [entry, ...installRequests.filter(({ id }) => id !== entry.id)]
  installStatus = ''
  renderInstallRequests()
}

function renderInstallRequest(entry) {
  const row = element('li')
  const title = entry.title || kinds[entry.kind] || '安装申请'
  const when = entry.createdAt ? new Date(entry.createdAt).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
  row.append(element('strong', title), element('p', [installStatuses[entry.status] || '状态待更新', when].filter(Boolean).join(' · ')))
  if (entry.details) {
    const info = [entry.details.version, bytesText(entry.details.size)].filter(Boolean).join(' · ')
    if (info) row.append(element('p', info))
    if (entry.details.description) row.append(element('p', entry.details.description))
    if (entry.details.rows?.length) {
      const details = element('details', undefined, 'subpanel')
      details.append(element('summary', '查看插件清单'), packPreviewList(entry.details.rows))
      row.append(details)
    }
  }
  if (entry.result) {
    const { installed, failed, error, restart, application } = entry.result
    if (Number.isFinite(installed) && installed > 0) row.append(element('p', `已处理 ${installed} 项`))
    if (failed || error) {
      const explanation = errors[error] || error
      const problem = [failed && `未完成 ${failed}`, explanation].filter(Boolean).join(' · ')
      row.append(element('p', problem, 'danger'))
    } else if (entry.status === 'failed') row.append(element('p', '请到电脑上的邻座查看失败原因。', 'danger'))
    if (restart || application === 'restart-required') row.append(element('p', '重启这台电脑上的 DSH 后生效。'))
  }
  if (entry.status === 'pending') {
    const host = hostKey()
    const hostId = snapshot.hostId
    row.append(button('取消申请', () => void perform(async () => {
      try {
        guardHost(host)
        const result = await request('install-cancel', { hostId, id: entry.id })
        guardHost(host)
        rememberInstallRequest(result.request || { ...entry, status: 'cancelled' })
        message('已取消申请。')
      } finally {
        void refreshInstallRequests()
      }
    }, true)))
  }
  return row
}

function renderInstallRequests() {
  if (!hasFeature('manage')) return
  const pending = installRequests.filter(({ status }) => status === 'pending').length
  const heading = pending ? `安装请求 · ${pending} 条待确认` : '安装请求'
  if (byId('install-summary').textContent !== heading) byId('install-summary').textContent = heading
  const status = online ? installStatus : '电脑连接已断开，恢复后会更新状态。'
  if (byId('install-load-status').textContent !== status) byId('install-load-status').textContent = status
  const signal = JSON.stringify([hostKey(), installRequests, installsLoaded])
  if (signal === installSignal) return
  const list = byId('install-requests')
  installSignal = signal
  if (installRequests.length) list.replaceChildren(...installRequests.map(renderInstallRequest))
  else if (installsLoaded) list.replaceChildren(element('li', '暂无安装请求。', 'empty'))
  else list.replaceChildren()
  updateControls()
}

async function refreshInstallRequests() {
  if (!online || !hasFeature('manage') || installRead) return
  const hostId = snapshot.hostId
  const reading = request(query('install-requests', { hostId }))
  installRead = reading
  if (!installsLoaded) {
    installStatus = '正在读取安装请求…'
    renderInstallRequests()
  }
  try {
    const { requests } = await reading
    if (installRead !== reading || snapshot.hostId !== hostId || !online) return
    installRequests = requests
    installsLoaded = true
    installStatus = ''
  } catch (error) {
    if (installRead !== reading || snapshot.hostId !== hostId || !online) return
    installStatus = installsLoaded ? `${error.message} 当前显示上次获取的状态。` : error.message
  } finally {
    if (installRead === reading) {
      installRead = null
      renderInstallRequests()
    }
  }
}

function clearCatalog(id) {
  catalogs.delete(id)
  byId(catalogConfig[id].list).replaceChildren()
}

function catalogRow(id, entry, selectedNames) {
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
    input.checked = selectedNames.has(name)
    label.append(input, heading)
    row.append(label)
  } else row.append(heading)
  if (meta.some(Boolean)) row.append(element('p', meta.filter(Boolean).join(' · ')))
  if (description && description !== title) row.append(element('p', description))
  if (id !== 'packs') {
    row.append(button('分享', () => withDestination(async (chosen) => {
      if (id === 'plugins' && !(await confirmAction(`把「${name}」打包发送到${chosen.label}？`, '分享'))) return false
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
  if (!list.childElementCount) list.replaceChildren(element('li', '正在读取所选电脑上的内容…'))
  updateControls()
  try {
    const data = await request(config.path)
    if (catalogs.get(id) !== marker) return
    const selectedNames = new Set([...list.querySelectorAll('input[name="names"]:checked')].map((input) => input.value))
    const entries = data.skills || data.entries || []
    if (entries.length) list.replaceChildren(...entries.map((entry) => catalogRow(id, entry, selectedNames)))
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
  const limit = chosen.target ? nativeFileLimit : MiB
  if (!Number.isSafeInteger(size) || size < 0 || typeof base64 !== 'string' || base64.length !== Math.ceil(size / 3) * 4) {
    throw new Error('App 返回的文件内容不完整，请重新选取文件。')
  }
  if (size > limit) throw new Error(`本入口每个文件最多 ${limit / MiB} MiB。${largeFileInstructions(chosen, '上传')}`)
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
    byId('large-file-help').open = true
    message('没有收到可上传的文件。超过 8 MiB 的文件可按下方指引上传。')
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
    const { peers, enabled } = await nearbyRead
    if (!online || host !== hostKey()) return
    const devices = (peers || []).map((peer) => ({
      name: peer.name || '附近设备', code: peer.room?.code,
      room: peer.room?.name, url: guestUrl(peer.room?.joinUrl),
    }))
    const signal = JSON.stringify([enabled, devices])
    if (nearbySignal === signal) return
    nearbySignal = signal
    const list = byId('nearby')
    if (!devices.length) {
      const text = enabled === false ? '所选电脑的附近设备发现未开启。' : '所选电脑附近暂未发现设备。'
      list.replaceChildren(element('li', text, 'empty'))
      return
    }
    list.replaceChildren(...devices.map(({ name, code, room, url }) => {
      const row = element('li')
      row.append(element('strong', name))
      const link = guestLink('打开访客页', url)
      const status = code ? [room, `房间码 ${code}`, !link && '暂无可打开的链接'].filter(Boolean).join(' · ') : '未开房'
      row.append(element('p', status))
      if (link) row.append(link)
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
byId('refresh').addEventListener('click', () => void refresh(true))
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
function selectedPackNames() {
  const names = [...new Set(new FormData(byId('pack')).getAll('names'))]
  if (names.length <= 120) return names
  message('每次最多选择 120 个插件。', true)
  return []
}

byId('pack').addEventListener('change', updateControls)
bindForm('pack', (form) => {
  const names = selectedPackNames()
  if (!names.length) return
  withDestination(async (chosen) => {
    await send(chosen, 'pack', { names })
    form.reset()
  })
})
byId('export-pack').addEventListener('click', () => {
  if (!hasFeature('manage')) return
  const names = selectedPackNames()
  if (!names.length) return
  const host = hostKey()
  const hostId = snapshot.hostId
  void perform(async () => {
    const generated = await request('pack-export', { hostId, names })
    guardHost(host)
    byId('exported-pack').value = generated.code
    byId('exported-pack-summary').textContent = `${generated.count} 个插件 · ${generated.names.join('、')}`
    byId('pack-output').hidden = false
    message('插件码已生成，可以复制。')
  })
})
byId('copy-exported-pack').addEventListener('click', () => void copyText(byId('exported-pack')))
const receivedCode = byId('received-code')
const receivedPackPreview = byId('received-pack-preview')
receivedCode.addEventListener('input', () => receivedPackPreview.replaceChildren())
byId('paste-pack').addEventListener('click', async () => {
  const host = hostKey()
  const original = receivedCode.value
  try {
    const code = (await navigator.clipboard.readText()).trim()
    if (host !== hostKey() || receivedCode.value !== original) return
    if (code.length > receivedCode.maxLength) return message('插件码过长，请核对复制的内容。', true)
    if (!code) return message('剪贴板没有文本。')
    receivedCode.value = code
    receivedPackPreview.replaceChildren()
    receivedCode.focus()
  } catch {
    receivedCode.focus()
    message('请长按插件码输入框，使用系统菜单粘贴。')
  }
})
bindForm('receive-pack', () => {
  const chosen = destination('inbox')
  const code = receivedCode.value.trim()
  if (!chosen || !code || !hasFeature('manage')) return
  if (code.length > receivedCode.maxLength) return message('插件码过长，请核对复制的内容。', true)
  void perform(() => showPackPreview(chosen, { code }, receivedPackPreview, () => receivedCode.value.trim() === code))
})
byId('install-panel').addEventListener('toggle', () => {
  if (byId('install-panel').open) void refreshInstallRequests()
})

const relayExposure = '启用后，持有链接的人可以从互联网进入房间并看到分享内容。确定启用？'
bindForm('open', (form) => {
  const { value: name } = form.elements.namedItem('name')
  const { checked: relay } = form.elements.namedItem('relay')
  const host = hostKey()
  const hostId = snapshot?.hostId
  const options = { name: name.trim(), relay, hostId }
  if (hasFeature('roomDetails')) {
    const minutes = Number(form.elements.namedItem('minutes').value)
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480) return message('请填写 5 到 480 分钟。', true)
    options.hostName = form.elements.namedItem('hostName').value.trim() || byId('open-host-name').defaultValue
    options.minutes = minutes
  }
  void perform(async () => {
    if (relay && !(await confirmAction(relayExposure, '开房并启用'))) return false
    guardHost(host)
    await request('open', options)
    form.reset()
    message('访客房间已开启。')
  }, true)
})
byId('close').addEventListener('click', () => {
  const chosen = destination('room')
  if (!chosen) return
  const hostId = snapshot?.hostId
  const roomId = snapshot?.room?.id
  void perform(async () => {
    if (!(await confirmAction('关闭房间后访客链接将失效。确定关房？', '关房', true))) return false
    guardDestination(chosen)
    await request('close', { hostId, roomId })
    message('房间已关闭。')
  }, true)
})
byId('room-relay').addEventListener('click', () => {
  const chosen = destination('room')
  if (!chosen?.target || !hasFeature('roomDetails')) return
  const enabled = !relayActive(snapshot.room.relay?.state)
  void perform(async () => {
    if (enabled && !(await confirmAction(relayExposure, '启用远程访客链接'))) return false
    guardDestination(chosen)
    await request('room-relay', { target: chosen.target, enabled })
  }, true)
})
byId('invite').addEventListener('click', () => void inviteGuests())
byId('copy-room-link').addEventListener('click', () => void copyText(byId('join-url')))
byId('show-qr').addEventListener('click', () => {
  const chosen = destination('room')
  if (!chosen) return
  const room = snapshot.room
  const key = roomQrKey
  void perform(async () => {
    const img = byId('qr')
    if (img.hidden && !loadedQr) {
      const path = chosen.target ? query('qr', { hostId: chosen.target.hostId, roomId: chosen.target.roomId }) : 'qr'
      const { dataUrl, code } = await request(path)
      guardDestination(chosen)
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
