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
const drafts = new Map()
const draftStores = new Map()
const invalidRooms = new Set()
const emptyCard = () => ({ title: '', body: '', tags: '' })
let snapshot = null
let snapshotDevice = ''
let scope = 'inbox'
let selectedRoom = null
let busy = false
let online = false
let connectionText = '正在连接已配对的电脑…'
let stateRead = null
let nearbyRead = null
let roomQrKey = ''
let loadedQr = false
let feedKey = ''
let feedSignal = ''
let draftListSignal = ''
let nearbySignal = ''
let roomLinksSignal = ''
let participantsSignal = ''
let installRead = null
let installRequests = []
let installsLoaded = false
let installStatus = ''
let composerDraft = null
let shownAttachment = null
let packDraft = null
let previewHost = ''

function selectedDevice() {
  return window.__DSH_EXTENSION__?.device?.deviceId || ''
}

function hostName(state = snapshot, device = state ? snapshotDevice : selectedDevice()) {
  return state?.defaultHostName || state?.hostName || device || '已配对的电脑'
}

function hostKey(state = snapshot, device = snapshotDevice) {
  return state ? JSON.stringify([device, state.hostId || hostName(state, device)]) : ''
}

function draftDevice(state = snapshot, device = snapshotDevice) {
  return device ? `device:${device}` : hostKey(state, device)
}

function roomKey(state = snapshot) {
  const room = state?.room
  if (!room) return ''
  return room.id || JSON.stringify([room.code, room.expiresAt || room.joinUrl])
}

function roomIdentity() {
  const room = snapshot?.room
  return room && { device: draftDevice(), id: roomKey(), name: room.name || `邻座 ${room.code}`, stable: Boolean(room.id) }
}

function draftKey(device, room) {
  return JSON.stringify([device, room?.id || ''])
}

function draftFor(room = scope === 'room' ? selectedRoom : null) {
  const device = room?.device || draftDevice()
  if (!device) return null
  const key = draftKey(device, room)
  if (!drafts.has(key)) drafts.set(key, newDraft(device, room))
  return drafts.get(key)
}

function newDraft(device, room) {
  return { device, room, text: '', attachment: null, card: emptyCard(), names: [], code: '', error: '' }
}

function cardAttachment(values) {
  return { kind: 'card', label: values.title.trim(), values }
}

function storedText(value, maxLength) {
  return typeof value === 'string' ? value.slice(0, maxLength) : ''
}

function readStoredCard(value) {
  return {
    title: storedText(value?.title, 120), body: storedText(value?.body, 20000), tags: storedText(value?.tags, 250),
  }
}

function recordableDrafts(device) {
  const records = []
  for (const draft of drafts.values()) {
    if (draft.device !== device || (draft.room && !draft.room.stable)) continue
    const { room, text, card, attachment } = draft
    const prompt = attachment?.kind === 'card' ? attachment.values : null
    if (!text && !hasCardDraft(card) && !prompt) continue
    records.push({
      room: room && { id: room.id, name: room.name }, text,
      card: hasCardDraft(card) ? card : null,
      attachedCard: prompt === card ? true : prompt,
    })
  }
  return JSON.stringify(records)
}

async function storageKey(deviceId) {
  if (/^[A-Za-z0-9_.-]{1,100}$/.test(deviceId)) return `drafts.v1.device-${deviceId}`
  const digest = await globalThis.crypto?.subtle?.digest('SHA-256', new TextEncoder().encode(deviceId))
  if (!digest) return ''
  return `drafts.v1.hash-${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

async function restoreDrafts(deviceId) {
  const storage = window.__dshExtension?.storage
  if (!deviceId || typeof storage?.get !== 'function' || typeof storage?.set !== 'function') return
  const device = `device:${deviceId}`
  if (draftStores.has(device)) return draftStores.get(device).ready
  const store = { storage, key: '', previous: '', dirty: false, write: null, failed: false }
  draftStores.set(device, store)
  store.ready = (async () => {
    try {
      const key = await storageKey(deviceId)
      if (!key) return
      const raw = await storage.get(key)
      const records = raw == null ? [] : JSON.parse(raw)
      if (!Array.isArray(records)) throw new Error('草稿格式无法读取。')
      for (const record of records) {
        if (!record || (record.room && (typeof record.room.id !== 'string' || !record.room.id || record.room.id.length > 128))) continue
        const room = record.room ? { device, id: record.room.id, name: storedText(record.room.name, 120) || '原房间', stable: true } : null
        const key = draftKey(device, room)
        if (drafts.has(key)) continue
        const draft = newDraft(device, room)
        draft.text = storedText(record.text, 2000)
        draft.card = readStoredCard(record.card)
        const attached = record.attachedCard === true ? draft.card : readStoredCard(record.attachedCard)
        if (attached.title.trim() && attached.body.trim()) draft.attachment = cardAttachment(attached)
        if (hasDraftContent(draft)) drafts.set(key, draft)
      }
      store.previous = recordableDrafts(device)
      store.key = key
    } catch {
      store.failed = true
    }
  })()
  return store.ready
}

function renderDraftRetention() {
  const store = draftStores.get(draftDevice())
  let text = '草稿保留在当前页面。退出前请先处理需要保留的内容，退出后文件需重新选择。'
  if (store?.failed) text = '手机上的草稿存储暂不可用。退出前请先处理需要保留的内容，退出后文件需重新选择。'
  else if (store?.key && scope === 'room' && !selectedRoom?.stable) {
    text = '旧版房间草稿保留在当前页面。退出前请先处理需要保留的内容，退出后文件需重新选择。'
  } else if (store?.key) {
    text = store.write ? '正在保存留言和提示词草稿。保存完成后可在重新选择这台电脑时继续编辑。'
      : '留言和提示词草稿保存在本机。重新选择这台电脑时可以继续编辑，退出后文件需重新选择。'
  }
  const hint = byId('draft-retention')
  if (hint.textContent !== text) hint.textContent = text
}

function persistDrafts(device) {
  const store = draftStores.get(device)
  if (!store?.key) return
  store.dirty = true
  if (store.write) return store.write
  // Serialize writes for one paired device so older input or clears cannot win a race.
  store.write = (async () => {
    while (store.dirty) {
      store.dirty = false
      const next = recordableDrafts(device)
      if (next === store.previous && !store.failed) continue
      try {
        await store.storage.set(store.key, next)
        store.previous = next
        store.failed = false
      } catch {
        if (!store.failed && device === draftDevice()) {
          message('无法更新手机上保存的草稿。退出前请处理需要保留的内容。', true)
        }
        store.failed = true
      }
    }
  })().finally(() => {
    store.write = null
    renderDraftRetention()
  })
  renderDraftRetention()
  return store.write
}

function hasCardDraft(card) {
  return Object.values(card).some(Boolean)
}

function hasDraftContent(draft) {
  return Boolean(draft && (draft.text || draft.attachment || hasCardDraft(draft.card) || draft.names.length))
}

function currentRoom(room) {
  return Boolean(room && room.device === draftDevice() && room.id === roomKey() && !invalidRooms.has(draftKey(room.device, room)))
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

function showMessage(node, text = '', error = false) {
  if (node.textContent !== text) node.textContent = text
  node.hidden = !text
  node.dataset.error = String(error)
}

function message(text = '', error = false) {
  const node = byId(byId('sheet').open ? 'sheet-status' : 'message')
  showMessage(node, text, error)
  if (error && node.id === 'sheet-status') node.scrollIntoView({ block: 'nearest' })
}

function openSheet(id, title) {
  const sheet = byId('sheet')
  for (const panel of sheet.querySelectorAll('[data-sheet-panel]')) panel.hidden = panel.id !== id
  sheet.dataset.panel = id
  byId('sheet-title').textContent = title
  showMessage(byId('sheet-status'))
  if (!sheet.open) sheet.showModal()
  sheet.scrollTop = 0
  byId('sheet-close').focus({ preventScroll: true })
  updateControls()
  if (catalogConfig[id]) void loadCatalog(id)
}

function isSheet(id) {
  const sheet = byId('sheet')
  return sheet.open && sheet.dataset.panel === id
}

function closeSheet() {
  const sheet = byId('sheet')
  if (sheet.open) sheet.close()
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

function roomAvailable(room = roomIdentity()) {
  return currentRoom(room) && Boolean(!snapshot.hostId || snapshot.room.id)
}

function destination(place = scope, room = selectedRoom) {
  if (!snapshot || (place === 'room' && !roomAvailable(room))) return null
  const hostId = snapshot.hostId
  if (place === 'inbox' && !hostId) return null
  const target = hostId ? { hostId, scope: place } : null
  if (target && place === 'room') target.roomId = snapshot.room.id
  const label = place === 'room' ? `房间「${room.name}」` : `「${hostName()}」的收件箱`
  return Object.freeze({ target: target && Object.freeze(target), host: hostKey(), room: place === 'room' ? room : null, label })
}

function guardHost(host) {
  if (host !== hostKey() || selectedDevice() !== snapshotDevice) throw apiError(errors['host-changed'], { code: 'host-changed' })
  if (!online) throw apiError(connectionText, { disconnected: true })
}

function guardDestination(chosen) {
  guardHost(chosen.host)
  if (chosen.room && !roomAvailable(chosen.room)) throw apiError(errors['room-changed'], { code: 'room-changed' })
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
  const draft = draftFor()
  const selectedPacks = Boolean(byId('pack-list').querySelector('input:checked'))
  byId('sheet-close').disabled = busy
  byId('destination-switch').disabled = busy
  byId('join-room').disabled = busy
  byId('device-info').disabled = busy
  byId('to-inbox').disabled = busy || !snapshot?.hostId
  byId('to-room').disabled = busy || !roomAvailable()
  byId('open-room-panel').disabled = !canAct
  byId('move-to-inbox').disabled = busy || !snapshot?.hostId
  byId('composer-fields').disabled = busy || !draft || (scope === 'inbox' && !chosen)
  byId('attachment-button').disabled = !chosen
  byId('draft-attachments').querySelectorAll('button').forEach((el) => { el.disabled = busy })
  byId('send').disabled = !canAct || !chosen || !(draft?.text.trim() || draft?.attachment)
  byId('pack-controls').disabled = busy || !packDraft
  byId('receive-pack-controls').disabled = busy || !canManage
  byId('receive-pack').querySelector('[type="submit"]').disabled = !canAct
  byId('room-controls').disabled = !canAct
  byId('invite-room').disabled = !canAct
  byId('room-settings').disabled = !canAct
  byId('match').querySelector('[type="submit"]').disabled = busy
  byId('refresh').disabled = busy || Boolean(stateRead)
  byId('upload').disabled = busy || !chosen || typeof window.__dshExtension?.pickFiles !== 'function'
  byId('share-pack').disabled = !chosen || !selectedPacks
  byId('export-pack').disabled = !canAct || !canManage || !selectedPacks
  byId('items').querySelectorAll('button, select').forEach((el) => { el.disabled = !canAct })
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
  const room = roomAvailable() ? snapshot.room : null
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
    byId('room-settings-group').open = false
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
  const inbox = chosen?.target?.scope === 'inbox' || (!chosen && scope === 'inbox')
  if (!hasFeature('manage')) {
    if (inbox) return '升级电脑上的邻座后，可在电脑收件箱收发更大的文件。'
    if (action === '下载') return '在同一台电脑的邻座中找到这条文件记录并保存。'
    return '可在房间访客页上传，文件会发给房主。'
  }
  const entry = '打开同一台电脑的邻座，也可在 App 里打开「电脑插件 → 邻座」（需配对设备有管理权限）。'
  const place = inbox ? '电脑收件箱' : snapshot?.room?.name || '当前房间'
  if (action === '下载') return `${entry}在「${place}」找到这条记录，点「保存文件」。`
  const sendLabel = inbox ? '发到收件箱' : '发到房间'
  const steps = `选择「${place}」，点「添加附件 → 文件」，选好后点「${sendLabel}」。`
  const limit = inbox ? '收件箱单个文件最多 2 GiB。' : snapshot?.room?.relay?.state === 'up'
    ? '启用远程访客链接时，房间单个文件最多 95 MiB。电脑收件箱单个文件最多 2 GiB。' : ''
  return `${entry}${steps}${limit}`
}

function selectDestination(place, room = null) {
  if (busy) return
  scope = place
  selectedRoom = room
  closeSheet()
  message()
  renderState()
  if (place === 'inbox') void refreshInstallRequests()
}

function renderDestinations() {
  const room = roomIdentity()
  const active = roomAvailable(room)
  const inbox = scope === 'inbox'
  const selected = selectedRoom
  const audience = inbox ? '房间访客看不到' : '房间访客可见'
  document.documentElement.dataset.destination = scope
  document.documentElement.dataset.connection = online ? 'online' : 'offline'
  byId('destination-name').textContent = inbox ? '电脑收件箱' : selected?.name || '当前房间'
  byId('audience').textContent = audience
  byId('audience').hidden = !inbox && !roomAvailable(selected)
  byId('composer-target').textContent = byId('audience').hidden ? '' : audience
  byId('send').textContent = inbox ? '发到收件箱' : '发到房间'
  byId('room-context').hidden = inbox || !roomAvailable(selected)
  byId('room-context').textContent = active ? `房间码 ${snapshot.room.code} · ${snapshot.room.onlineCount ?? 0} 人在线` : ''
  byId('invite-room').hidden = byId('room-context').hidden || !guestUrl(snapshot?.room?.joinUrl)
  byId('room-settings').hidden = byId('room-context').hidden
  const pending = installRequests.filter(({ status }) => status === 'pending').length
  byId('install-inbox').hidden = !hasFeature('manage') || (inbox ? pending === 0 : !installRequests.length)
  byId('install-inbox').textContent = pending ? `安装请求（${pending} 条待确认）` : '查看安装请求'
  byId('to-inbox').setAttribute('aria-pressed', String(inbox))
  byId('inbox-option-hint').textContent = snapshot && !snapshot.hostId ? '升级电脑上的邻座后可用' : '房间访客看不到'
  byId('to-room').setAttribute('aria-pressed', String(!inbox && roomAvailable(selected)))
  byId('room-option-name').textContent = active ? room.name : '当前房间'
  byId('room-option-hint').textContent = active ? '房间访客可见' : snapshot ? '这台电脑没有开放的房间' : '正在读取房间…'
  byId('open-room-panel').hidden = !online || active
  const unsent = [...drafts.values()].filter((draft) => draft.room && draft.device === draftDevice() && !currentRoom(draft.room) && hasDraftContent(draft))
  const signal = JSON.stringify(unsent.map(({ room: old }) => [old.id, old.name]))
  if (signal === draftListSignal) return
  draftListSignal = signal
  byId('room-drafts').replaceChildren(...unsent.map(({ room: old }) => {
    const action = button('', () => selectDestination('room', old))
    action.className = 'choice'
    action.append(element('strong', old.name), element('small', '内容未发送 · 查看草稿'))
    return action
  }))
}

function resizeComposer() {
  const textarea = byId('compose-text')
  textarea.style.height = 'auto'
  textarea.style.height = `${textarea.scrollHeight}px`
}

function renderComposer() {
  const draft = draftFor()
  const textarea = byId('compose-text')
  const switched = composerDraft !== draft
  if (switched || textarea.value !== (draft?.text || '')) {
    composerDraft = draft
    textarea.value = draft?.text || ''
    resizeComposer()
  }
  const roomInvalid = scope === 'room' && !roomAvailable(selectedRoom)
  byId('unsent-room').hidden = !roomInvalid
  const unsent = hasDraftContent(draft)
  byId('unsent-title').textContent = unsent ? '内容未发送' : '此房间已关闭'
  byId('unsent-detail').textContent = unsent ? '房间已关闭或更换，原房间草稿已保留。' : '可切回电脑收件箱，或选择当前房间。'
  byId('move-to-inbox').textContent = unsent ? '改发收件箱' : '去收件箱'
  byId('move-to-inbox').hidden = !snapshot?.hostId
  showMessage(byId('compose-error'), draft?.error || '', true)
  const attachment = draft?.attachment || null
  if (!switched && shownAttachment === attachment) return
  shownAttachment = attachment
  const list = byId('draft-attachments')
  list.hidden = !attachment
  const labels = attachment?.kind === 'file' ? attachment.files.map(({ name, size }) => `${name} · ${bytesText(size)}`) : attachment ? [attachment.label] : []
  list.replaceChildren(...labels.map((label, index) => {
    const row = element('li')
    const remove = button('移除', () => {
      if (busy || draft.attachment !== attachment) return
      if (attachment.kind === 'file' && attachment.files.length > 1) {
        draft.attachment = { ...attachment, files: attachment.files.filter((_, at) => at !== index) }
      } else {
        draft.attachment = null
        if (attachment.kind === 'card' && draft.card === attachment.values) draft.card = emptyCard()
      }
      void persistDrafts(draft.device)
      draft.error = ''
      renderComposer()
      updateControls()
    })
    remove.setAttribute('aria-label', `移除 ${label}`)
    row.append(element('span', label), remove)
    return row
  }))
}

function moveDraftToInbox() {
  if (busy || !snapshot?.hostId || scope !== 'room' || roomAvailable(selectedRoom)) return
  const draft = draftFor()
  const inbox = draftFor(null)
  if (hasDraftContent(draft)) {
    const text = [inbox.text, draft.text].filter(Boolean).join('\n\n')
    if (text.length > 2000 || (inbox.attachment && draft.attachment) ||
      (hasCardDraft(inbox.card) && hasCardDraft(draft.card)) || (inbox.names.length && draft.names.length)) {
      draft.error = '收件箱已有草稿，两份内容暂时无法合并。可先处理收件箱草稿，再回来移动。'
      renderComposer()
      return
    }
    inbox.text = text
    inbox.attachment ||= draft.attachment
    if (hasCardDraft(draft.card)) inbox.card = draft.card
    if (draft.names.length) inbox.names = draft.names
    inbox.error = ''
    drafts.delete(draftKey(draft.device, draft.room))
    void persistDrafts(inbox.device)
  }
  selectDestination('inbox')
}

function renderState() {
  const chosen = destination()
  const directed = Boolean(snapshot?.hostId)
  byId('host-name').textContent = hostName()
  byId('device-info').setAttribute('aria-label', `查看所选电脑 ${hostName()}`)
  byId('device-label').textContent = `App 所选电脑 · ${hostName()}`
  renderDraftRetention()
  byId('status').hidden = online
  if (byId('status').textContent !== connectionText) byId('status').textContent = connectionText
  byId('upgrade').hidden = !snapshot || directed
  byId('upload-unavailable').hidden = typeof window.__dshExtension?.pickFiles === 'function'
  byId('upload-limit').textContent = `每个文件最多 ${directed ? 8 : 1} MiB`
  byId('select-skill').hidden = !directed
  byId('select-pack').hidden = !directed
  byId('paste-code').hidden = !hasFeature('manage')
  byId('export-pack').hidden = !hasFeature('manage')
  byId('pack-output').hidden = !hasFeature('manage') || !byId('exported-pack').value
  byId('paste-pack').hidden = !navigator.clipboard?.readText
  byId('large-file-instructions').textContent = largeFileInstructions(chosen)
  renderDestinations()
  renderRoom()
  renderFeed(chosen)
  renderComposer()
  updateControls()
}

function applyState(current, device) {
  const differentHost = snapshot && hostKey() !== hostKey(current, device)
  const differentDevice = snapshot && draftDevice() !== draftDevice(current, device)
  const hostField = byId('open-host-name')
  const useDefault = !snapshot || differentHost || hostField.value === hostField.defaultValue
  const defaultName = hostName(current, device).slice(0, 40)
  if (hostField.defaultValue !== defaultName) hostField.defaultValue = defaultName
  if (useDefault && hostField.value !== defaultName) hostField.value = defaultName
  if (differentHost) {
    byId('open').reset()
    for (const id of Object.keys(catalogConfig)) clearCatalog(id)
    byId('match-result').replaceChildren()
    byId('nearby').replaceChildren()
    nearbySignal = ''
    if (!isSheet('device-panel')) closeSheet()
  }
  if (differentDevice) {
    scope = 'inbox'
    selectedRoom = null
  }
  if (differentHost || current.features?.manage !== snapshot?.features?.manage) {
    byId('exported-pack').value = ''
    byId('received-pack-preview').replaceChildren()
    previewHost = ''
    installRead = null
    installRequests = []
    installsLoaded = false
    installStatus = ''
  }
  const roomChanged = roomKey() && roomKey() !== roomKey(current)
  const editingSelectedRoom = scope === 'room' && selectedRoom?.id === roomKey() &&
    ['attachments', 'card-panel', 'skills', 'plugins', 'packs'].some(isSheet)
  if (roomChanged && (isSheet('room-panel') || editingSelectedRoom)) {
    closeSheet()
    if (!editingSelectedRoom) message('原房间已关闭或更换。')
  }
  snapshot = current
  snapshotDevice = device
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
  const device = selectedDevice()
  const restored = restoreDrafts(device)
  stateRead = request('state').then(async (current) => {
    await restored
    if (device !== selectedDevice()) {
      disconnect(errors['host-changed'])
      return
    }
    if (manual) for (const id of Object.keys(catalogConfig)) clearCatalog(id)
    applyState(current, device)
  }, (error) => disconnect(error.message)).finally(() => {
    stateRead = null
    updateControls()
    if (online && isSheet('nearby-panel')) void refreshNearby()
    for (const id of Object.keys(catalogConfig)) if (online && isSheet(id)) void loadCatalog(id)
    if (manual || !installsLoaded || scope === 'inbox' || installRequests.some((item) => ['pending', 'running'].includes(item.status))) {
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

async function perform(run, writes = false, options = {}) {
  if (busy || (!online && !options.local)) return
  busy = true
  message()
  if (options.draft) options.draft.error = ''
  renderComposer()
  updateControls()
  try {
    const changed = await run()
    if (writes && changed !== false) await refreshAfterChange()
  } catch (error) {
    if (error.code === 'skill-not-found') clearCatalog('skills')
    if (error.code === 'plugin-not-found') clearCatalog('plugins')
    if (error.code === 'plugin-list-changed') clearCatalog('packs')
    if (error.disconnected) disconnect(error.message)
    if (options.room && ['room-changed', 'no-room'].includes(error.code)) {
      invalidRooms.add(draftKey(options.room.device, options.room))
    }
    const detail = writes && error.transient ? '请刷新确认是否已完成，再决定是否重试。' : ''
    const text = error.message + detail
    if (options.draft) options.draft.error = text
    else message(text, true)
    renderState()
    if (writes || invalidTargets.has(error.code)) await refreshAfterChange()
  } finally {
    busy = false
    renderComposer()
    updateControls()
  }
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
    if (isSheet('receive-pack-panel')) closeSheet()
    message(entry.status === 'running' ? '电脑正在处理这条安装申请。' : '安装申请已提交，请在同一台电脑的「邻座 → 电脑收件箱」确认。')
  }, true, { room: chosen.room })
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
  const row = element('li', undefined, 'entry')
  row.dataset.itemId = item.id
  row.dataset.kind = item.kind
  const title = item.title || item.name || kinds[item.kind] || '分享'
  if (item.kind !== 'note') row.append(element('strong', title))
  row.append(element('p', itemMeta(item), 'entry-meta'))
  const preview = item.text || item.preview
  if (preview) row.append(element('p', preview, 'item-text'))
  const pathFields = { id: item.id, ...chosen.target }
  const canManage = hasFeature('manage') && chosen.target
  const binary = ['file', 'skill', 'plugin'].includes(item.kind)
  const actions = element('div', undefined, 'item-actions')
  const detail = element('div', undefined, 'item-detail')
  if (chosen.target && (['card', 'pack'].includes(item.kind) || (item.kind === 'note' && item.truncated))) {
    const fullDetail = element('div')
    fullDetail.hidden = true
    const label = item.kind === 'note' ? '查看全文' : '查看'
    const view = button(label, () => {
      if (fullDetail.childElementCount) {
        fullDetail.hidden = !fullDetail.hidden
        view.textContent = fullDetail.hidden ? label : '收起'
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
      }, false, { room: chosen.room })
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
      }, false, { room: chosen.room })))
    }
  }
  if (canManage && item.kind === 'card') {
    actions.append(button('导入提示词库', () => void perform(async () => {
      guardDestination(chosen)
      const { duplicate } = await request('item-action', { target: chosen.target, id: item.id, action: 'import' })
      message(duplicate ? '提示词已在这台电脑的提示词库中。' : '已导入这台电脑的提示词库。')
    }, true, { room: chosen.room })))
  }
  if (canManage && item.kind === 'pack') {
    const packPreview = element('div')
    const previewButton = button('预览安装', () => void perform(() => showPackPreview(chosen, { id: item.id }, packPreview), false, { room: chosen.room }))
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
  const inbox = chosen?.target?.scope === 'inbox'
  const source = chosen && (inbox ? snapshot.inbox : snapshot.room)
  const items = source?.items || []
  const installs = inbox && hasFeature('manage') ? installRequests : []
  const entries = [
    ...[...items].reverse().map((item) => ({ id: `item:${item.id}`, at: item.at, item })),
    ...[...installs].reverse().map((install) => ({ id: `install:${install.id}`, at: install.createdAt, install })),
  ]
  entries.sort((a, b) => Number(a.at || 0) - Number(b.at || 0))
  const key = JSON.stringify([chosen?.host, chosen?.room?.id, hasFeature('manage'), typeof window.__dshExtension?.saveFile === 'function'])
  const signal = JSON.stringify([key, items.map(({ id }) => id), installs])
  let empty = '电脑收件箱没有分享记录。'
  if (!snapshot) empty = online ? '正在读取分享记录…' : '连接电脑后可查看分享记录。'
  else if (scope === 'room') empty = chosen ? '房间里还没有分享内容。' : '此房间已关闭。'
  else if (!chosen) empty = '更新电脑上的邻座后即可查看收件箱。'
  byId('feed-empty').textContent = empty
  byId('feed-empty').hidden = entries.length > 0
  byId('install-load-status').textContent = inbox && online ? installStatus : ''
  if (signal === feedSignal) return
  const list = byId('items')
  const scroll = document.scrollingElement
  const changedDestination = key !== feedKey
  const followsLatest = scroll && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 48
  const lastId = list.lastElementChild?.dataset.entryId
  if (changedDestination) list.replaceChildren()
  feedKey = key
  feedSignal = signal
  const ids = new Set(entries.map(({ id }) => id))
  const rows = new Map()
  for (const row of [...list.children]) {
    if (ids.has(row.dataset.entryId)) rows.set(row.dataset.entryId, row)
    else row.remove()
  }
  let next = list.firstElementChild
  for (const { id, item, install } of entries) {
    let row = rows.get(id)
    const state = install && JSON.stringify(install)
    if (!row || (install && row.dataset.entryState !== state)) {
      const replacement = install ? renderInstallRequest(install) : renderItem(item, chosen)
      replacement.dataset.entryId = id
      if (install) replacement.dataset.entryState = state
      if (row) {
        const detailsOpen = row.querySelector('details')?.open
        const details = replacement.querySelector('details')
        if (details) details.open = Boolean(detailsOpen)
        row.replaceWith(replacement)
        if (next === row) next = replacement
      }
      row = replacement
    }
    if (row !== next) list.insertBefore(row, next)
    next = row.nextElementSibling
  }
  if (scroll && entries.length && (changedDestination || (followsLatest && lastId !== entries.at(-1).id))) {
    requestAnimationFrame(() => {
      if (feedKey === key && !document.activeElement?.matches('input, textarea, select')) scroll.scrollTop = scroll.scrollHeight
    })
  }
}

function rememberInstallRequest(entry) {
  installRead = null
  installRequests = [entry, ...installRequests.filter(({ id }) => id !== entry.id)]
  installStatus = ''
  renderInstallRequests()
}

function renderInstallRequest(entry) {
  const row = element('li', undefined, 'entry')
  row.dataset.installId = entry.id
  row.dataset.installStatus = entry.status
  const title = entry.title || kinds[entry.kind] || '安装申请'
  const when = entry.createdAt ? new Date(entry.createdAt).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
  row.append(element('strong', title), element('p', ['安装请求', installStatuses[entry.status] || '状态待更新', when].filter(Boolean).join(' · '), 'entry-meta'))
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
    row.append(element('p', '在同一台电脑的「邻座 → 电脑收件箱」确认，也可从 App 的「电脑插件」打开这台电脑的邻座。待确认的申请保留 30 分钟。'))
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
  renderDestinations()
  renderFeed(destination())
  updateControls()
}

async function refreshInstallRequests() {
  if (!online || !hasFeature('manage') || installRead) return
  const host = hostKey()
  const hostId = snapshot.hostId
  const reading = request(query('install-requests', { hostId }))
  installRead = reading
  if (!installsLoaded) {
    installStatus = '正在读取安装请求…'
    renderInstallRequests()
  }
  try {
    const { requests } = await reading
    if (installRead !== reading || host !== hostKey() || selectedDevice() !== snapshotDevice || !online) return
    installRequests = requests
    installsLoaded = true
    installStatus = ''
  } catch (error) {
    if (installRead !== reading || host !== hostKey() || selectedDevice() !== snapshotDevice || !online) return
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
    row.append(button('加入待发送内容', () => {
      const draft = draftFor()
      if (!draft || busy || !destination()) return
      const kind = id === 'skills' ? 'skill' : 'plugin'
      void stageAttachment(draft, { kind, label: name, values: { name: id === 'skills' ? entry.id : name } })
    }))
  }
  return row
}

async function loadCatalog(id) {
  if (catalogs.has(id)) return
  const list = byId(catalogConfig[id].list)
  if (!online) {
    list.replaceChildren(element('li', '连接电脑后可读取列表。'))
    return
  }
  const host = hostKey()
  const marker = {}
  catalogs.set(id, marker)
  const config = catalogConfig[id]
  if (!list.childElementCount) list.replaceChildren(element('li', '正在读取所选电脑上的内容…'))
  updateControls()
  try {
    const data = await request(config.path)
    if (catalogs.get(id) !== marker || host !== hostKey() || selectedDevice() !== snapshotDevice) return
    const selectedNames = new Set(packDraft?.names)
    const entries = data.skills || data.entries || []
    if (entries.length) list.replaceChildren(...entries.map((entry) => catalogRow(id, entry, selectedNames)))
    else list.replaceChildren(element('li', data.available === false ? errors['plugin-manager-unavailable'] : config.empty))
  } catch (error) {
    if (catalogs.get(id) !== marker || host !== hostKey() || selectedDevice() !== snapshotDevice) return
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

async function uploadRetry(path, data, chosen) {
  guardDestination(chosen)
  try {
    return await request(path, data)
  } catch (error) {
    if (!error.transient) throw error
    guardDestination(chosen)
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
      const { received } = await uploadRetry('upload-part', { uploadId, offset, base64: base64.slice(start, start + partChars) }, chosen)
      if (received !== Math.min(size, offset + partBytes)) throw apiError(errors['upload-offset'], { code: 'upload-offset' })
      uploadProgress(label, size, received)
    }
    uploadProgress(`正在保存 ${label}`, size)
    finishStarted = true
    await uploadRetry('upload-finish', { uploadId }, chosen)
  } catch (error) {
    if (uploadId && chosen.host === hostKey() && selectedDevice() === snapshotDevice && (!finishStarted || !error.transient)) {
      await request('upload-cancel', { uploadId }).catch(() => {})
    }
    throw error
  }
}

async function stageAttachment(draft, attachment) {
  const previous = draft.attachment
  if (previous?.kind === 'file' && attachment.kind === 'file') {
    attachment.files = [...previous.files, ...attachment.files]
  } else if (previous && previous.kind !== attachment.kind) {
    if (!(await confirmAction('替换当前待发送的附件？', '替换'))) return false
  }
  draft.attachment = attachment
  draft.error = ''
  void persistDrafts(draft.device)
  if (draft === draftFor()) {
    closeSheet()
    renderComposer()
    updateControls()
  } else message('附件已保留在原发送位置的草稿。')
  return true
}

async function pickAttachments(chosen, draft) {
  const files = await window.__dshExtension.pickFiles({ multiple: true })
  const limit = chosen.target ? nativeFileLimit : MiB
  if (!files.length) {
    message(`没有选到可发送的文件。每个文件最多 ${limit / MiB} MiB。上传大文件的指引在附件菜单。`)
    return false
  }
  const allowed = files.filter((file) => file.size <= limit)
  const skipped = files.length - allowed.length
  if (allowed.length && !(await stageAttachment(draft, { kind: 'file', files: allowed }))) return false
  if (skipped) message(`${skipped} 个文件超过 ${limit / MiB} MiB。${largeFileInstructions(chosen)}`, !allowed.length)
  return false
}

async function sendDraft(chosen, draft) {
  guardDestination(chosen)
  if (draft.attachment?.kind === 'plugin' && !(await confirmAction(`把「${draft.attachment.label}」打包发送到${chosen.label}？`, '发送'))) return false
  let sent = 0
  try {
    if (draft.text.trim()) {
      await send(chosen, 'note', { text: draft.text })
      draft.text = ''
      sent += 1
      await persistDrafts(draft.device)
    }
    const attachment = draft.attachment
    if (attachment?.kind === 'file') {
      for (const [index, file] of attachment.files.entries()) {
        const label = `${file.name}（${index + 1}/${attachment.files.length}）`
        try {
          uploadProgress(`正在上传 ${label}`, file.size)
          await uploadFile(chosen, file, label)
        } catch (error) {
          error.message = `${file.name}：${error.message}`
          throw error
        }
        const remaining = attachment.files.slice(index + 1)
        draft.attachment = remaining.length ? { ...attachment, files: remaining } : null
        sent += 1
        renderComposer()
      }
    } else if (attachment) {
      await send(chosen, attachment.kind, attachment.values)
      if (attachment.kind === 'card' && draft.card === attachment.values) draft.card = emptyCard()
      if (attachment.kind === 'pack' && draft.names === attachment.values.names) draft.names = []
      draft.attachment = null
      await persistDrafts(draft.device)
    }
  } catch (error) {
    if (sent) error.message = `已发送 ${sent} 项，剩余草稿已保留。${error.message}`
    throw error
  } finally {
    byId('upload-status').hidden = true
    renderComposer()
  }
  const failedToClear = draftStores.get(draft.device)?.failed
  message(`已发送到${chosen.label}。${failedToClear ? '手机上保存的草稿未能更新，重新打开时请核对。' : ''}`, failedToClear)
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

byId('sheet-close').addEventListener('click', closeSheet)
byId('sheet').addEventListener('cancel', (event) => {
  if (busy) event.preventDefault()
})
byId('destination-switch').addEventListener('click', () => openSheet('destinations', '发送到'))
byId('device-info').addEventListener('click', () => openSheet('device-panel', '所选电脑'))
byId('refresh').addEventListener('click', () => void refresh(true))
byId('to-inbox').addEventListener('click', () => {
  if (snapshot?.hostId) selectDestination('inbox')
})
byId('to-room').addEventListener('click', () => {
  const room = roomIdentity()
  if (roomAvailable(room)) selectDestination('room', room)
})
byId('move-to-inbox').addEventListener('click', moveDraftToInbox)
byId('install-inbox').addEventListener('click', () => {
  if (scope !== 'inbox') selectDestination('inbox')
  const items = byId('items')
  const firstRequest = items.querySelector('[data-install-status="pending"]') || items.querySelector('[data-install-id]')
  requestAnimationFrame(() => firstRequest?.scrollIntoView({ block: 'center' }))
})

byId('compose-text').addEventListener('input', () => {
  const draft = draftFor()
  if (!draft) return
  draft.text = byId('compose-text').value
  void persistDrafts(draft.device)
  resizeComposer()
  updateControls()
})
bindForm('composer', () => {
  const chosen = destination()
  const draft = draftFor()
  if (!chosen || !(draft?.text.trim() || draft?.attachment)) return
  void perform(() => sendDraft(chosen, draft), true, { room: chosen.room, draft })
})
byId('attachment-button').addEventListener('click', () => {
  byId('card-option-hint').textContent = hasCardDraft(draftFor().card) ? '继续编辑提示词草稿' : '写一张提示词卡片'
  openSheet('attachments', '添加附件')
})
byId('upload').addEventListener('click', () => {
  const chosen = destination()
  const draft = draftFor()
  if (chosen && draft) void perform(() => pickAttachments(chosen, draft), false, { local: true })
})
byId('open-large-file-help').addEventListener('click', () => openSheet('large-file-help', '上传大文件'))
byId('new-card').addEventListener('click', () => {
  const draft = draftFor()
  if (!draft || !destination()) return
  const form = byId('card')
  for (const [name, value] of Object.entries(draft.card)) form.elements.namedItem(name).value = value
  openSheet('card-panel', '提示词')
})
byId('card').addEventListener('input', (event) => {
  const draft = draftFor()
  if (!draft) return
  draft.card = Object.fromEntries(new FormData(event.currentTarget))
  void persistDrafts(draft.device)
})
bindForm('card', (form) => {
  const draft = draftFor()
  const values = Object.fromEntries(new FormData(form))
  if (!draft || busy || !destination()) return
  if (!values.title.trim() || !values.body.trim()) return message('请填写提示词标题和正文。', true)
  draft.card = values
  void stageAttachment(draft, cardAttachment(values))
})

byId('select-skill').addEventListener('click', () => openSheet('skills', '电脑上的技能'))
byId('select-plugin').addEventListener('click', () => openSheet('plugins', '电脑上的本地插件'))
byId('select-pack').addEventListener('click', () => {
  packDraft = draftFor()
  if (!packDraft) return
  const names = new Set(packDraft.names)
  byId('pack-list').querySelectorAll('input[name="names"]').forEach((input) => { input.checked = names.has(input.value) })
  openSheet('packs', '插件组合')
})

function selectedPackNames() {
  const names = [...new Set(new FormData(byId('pack')).getAll('names'))]
  if (names.length <= 120) return names
  message('每次最多选择 120 个插件。', true)
  return []
}

byId('pack').addEventListener('change', () => {
  if (packDraft) packDraft.names = [...new Set(new FormData(byId('pack')).getAll('names'))]
  updateControls()
})
bindForm('pack', () => {
  if (busy || !packDraft || !destination()) return
  const names = selectedPackNames()
  if (!names.length) return
  packDraft.names = names
  const label = `插件组合 · ${names.length} 个插件`
  void stageAttachment(packDraft, { kind: 'pack', label, values: { names } })
})
byId('export-pack').addEventListener('click', () => {
  if (!hasFeature('manage')) return
  const names = selectedPackNames()
  if (!names.length) return
  const host = hostKey()
  const hostId = snapshot.hostId
  void perform(async () => {
    guardHost(host)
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
byId('paste-code').addEventListener('click', () => {
  const inbox = draftFor(null)
  if (!inbox || !hasFeature('manage')) return
  if (previewHost !== hostKey() || receivedCode.value !== inbox.code) receivedPackPreview.replaceChildren()
  receivedCode.value = inbox.code
  openSheet('receive-pack-panel', '接收插件码')
})
receivedCode.addEventListener('input', () => {
  const inbox = draftFor(null)
  if (inbox) inbox.code = receivedCode.value
  receivedPackPreview.replaceChildren()
})
byId('paste-pack').addEventListener('click', async () => {
  const inbox = draftFor(null)
  if (!inbox) return
  const original = receivedCode.value
  try {
    const code = (await navigator.clipboard.readText()).trim()
    if (inbox !== draftFor(null) || receivedCode.value !== original || !isSheet('receive-pack-panel')) return
    if (code.length > receivedCode.maxLength) return message('插件码过长，请核对复制的内容。', true)
    if (!code) return message('剪贴板没有文本。')
    inbox.code = code
    receivedCode.value = code
    receivedPackPreview.replaceChildren()
    receivedCode.focus()
  } catch {
    if (!isSheet('receive-pack-panel')) return
    receivedCode.focus()
    message('请长按插件码输入框，使用系统菜单粘贴。')
  }
})
bindForm('receive-pack', () => {
  const chosen = destination('inbox')
  const code = receivedCode.value.trim()
  if (!chosen || !code || !hasFeature('manage')) return
  if (code.length > receivedCode.maxLength) return message('插件码过长，请核对复制的内容。', true)
  void perform(async () => {
    await showPackPreview(chosen, { code }, receivedPackPreview, () => receivedCode.value.trim() === code)
    previewHost = chosen.host
  })
})

byId('join-room').addEventListener('click', () => {
  openSheet('nearby-panel', '加入房间')
  if (online) void refreshNearby()
})
byId('open-room-panel').addEventListener('click', () => openSheet('room-panel', '开房'))
byId('invite-room').addEventListener('click', () => {
  byId('room-settings-group').open = false
  openSheet('room-panel', '邀请访客')
})
byId('room-settings').addEventListener('click', () => {
  const settings = byId('room-settings-group')
  settings.open = true
  openSheet('room-panel', '房间设置')
  settings.scrollIntoView({ block: 'nearest' })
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
    closeSheet()
    message('已开房，可从发送去向进入。')
  }, true)
})
byId('close').addEventListener('click', () => {
  const chosen = destination('room', roomIdentity())
  if (!chosen) return
  const hostId = snapshot?.hostId
  const roomId = snapshot?.room?.id
  void perform(async () => {
    if (!(await confirmAction('关闭房间后访客链接将失效。确定关房？', '关房', true))) return false
    guardDestination(chosen)
    await request('close', { hostId, roomId })
    invalidRooms.add(draftKey(chosen.room.device, chosen.room))
    closeSheet()
    message('房间已关闭。')
  }, true, { room: chosen.room })
})
byId('room-relay').addEventListener('click', () => {
  const chosen = destination('room', roomIdentity())
  if (!chosen?.target || !hasFeature('roomDetails')) return
  const enabled = !relayActive(snapshot.room.relay?.state)
  void perform(async () => {
    if (enabled && !(await confirmAction(relayExposure, '启用远程访客链接'))) return false
    guardDestination(chosen)
    await request('room-relay', { target: chosen.target, enabled })
  }, true, { room: chosen.room })
})
byId('invite').addEventListener('click', () => void inviteGuests())
byId('copy-room-link').addEventListener('click', () => void copyText(byId('join-url')))
byId('show-qr').addEventListener('click', () => {
  const chosen = destination('room', roomIdentity())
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
  }, false, { room: chosen.room })
})

bindForm('match', (form) => {
  const code = form.elements.namedItem('code').value.trim()
  const result = byId('match-result')
  const host = hostKey()
  result.replaceChildren()
  void perform(async () => {
    if (/^\d{4}$/.test(code)) {
      guardHost(host)
      const match = await request(query('match-room', { code }))
      guardHost(host)
      const link = match.found && guestLink(match.name ? `进入 ${match.name}` : '进入房间', match.joinUrl)
      if (link) result.append(link)
      else result.textContent = '所选电脑附近没有找到这个房间，请核对房间码。'
    } else {
      const link = guestLink('打开访客页', code)
      if (link) result.append(link)
      else result.textContent = '请输入 4 位房间码或完整的邻座访客链接。'
    }
  }, false, { local: true })
})

const viewport = window.visualViewport
if (viewport) {
  const updateKeyboardInset = () => {
    const editable = document.activeElement?.matches('textarea:not([readonly]), input:not([readonly], [type=checkbox])')
    const overlap = editable && viewport.scale === 1 ? Math.max(0, document.documentElement.clientHeight - viewport.height - viewport.offsetTop) : 0
    document.documentElement.style.setProperty('--keyboard-overlap', `${overlap}px`)
  }
  viewport.addEventListener('resize', updateKeyboardInset)
  viewport.addEventListener('scroll', updateKeyboardInset)
  document.addEventListener('focusin', updateKeyboardInset)
  document.addEventListener('focusout', () => requestAnimationFrame(updateKeyboardInset))
}

renderState()
if (typeof window.__dshHostFetch === 'function' || document.readyState === 'complete') void refresh()
else window.addEventListener('load', () => void refresh(), { once: true })
setInterval(() => { if (!busy && !document.hidden) void refresh() }, 5000)
document.addEventListener('visibilitychange', () => { if (!busy && !document.hidden) void refresh() })
