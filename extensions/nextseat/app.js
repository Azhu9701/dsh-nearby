'use strict'

const prefix = '/api/dsh-nearby/mobile/'
const byId = (id) => document.getElementById(id)
const kinds = { file: '文件', note: '留言', card: '提示词', skill: '技能包', plugin: '本地插件包', pack: '插件组合' }
const errors = {
  'permission-denied': '这台手机没有写入权限，请在电脑上的移动端设备设置中检查。',
  'service-unknown': '电脑还没有登记邻座服务，请检查邻座和移动端插件的版本。',
  'service-unavailable': '电脑端邻座服务暂时不可用。',
  'no-room': '房间已关闭，请刷新。',
  'message-too-large': '文件超过手机扩展的传输上限。',
}
let room = null
let queued = false
let busy = false
let qrFor = ''
let lastItems = ''
let lastNearby = ''

async function request(path, data) {
  if (typeof window.__dshHostFetch !== 'function') throw new Error('请从 DSH App 的扩展页打开邻座。')
  const options = data === undefined ? { method: 'GET' } : {
    method: 'POST', body: JSON.stringify(data), contentType: 'application/json',
    headers: { 'content-type': 'application/json' },
  }
  const response = await window.__dshHostFetch('dsh-nearby', prefix + path, options)
  const result = await response.json().catch(() => null)
  if (response.ok && result?.ok) return result
  const code = result?.error || result?.code
  if (response.status === 401) throw new Error('电脑端会话已失效，请重新连接已配对的电脑。')
  throw new Error(errors[code] || result?.detail || result?.message || code || '无法连接电脑端邻座，请检查配对连接。')
}

function message(text, error = false) {
  const node = byId('message')
  node.textContent = text
  node.hidden = !text
  node.dataset.error = String(error)
}

function setLink(anchor, url) {
  try {
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return false
    anchor.href = parsed.href
    return true
  } catch {
    return false
  }
}

function element(tag, text) {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}

function fileLabel(item) {
  return `${kinds[item.kind] || '分享'} · ${item.from || '房间成员'}`
}

function renderItems(items) {
  const signal = items.map(({ id }) => id).join(',')
  if (signal === lastItems && byId('items').childElementCount) return
  lastItems = signal
  byId('items').replaceChildren(...items.map((item) => {
    const row = document.createElement('li')
    row.append(element('strong', item.title || kinds[item.kind] || '分享'), element('p', fileLabel(item)))
    const text = item.text || item.preview
    if (text) row.append(element('p', text))
    if (['file', 'skill', 'plugin'].includes(item.kind)) {
      const size = item.size >= 1024 * 1024 ? `${(item.size / (1024 * 1024)).toFixed(1)} MiB` : `${Math.ceil(item.size / 1024)} KiB`
      const save = element('button', `保存 · ${size}`)
      save.disabled = item.size > 8 * 1024 * 1024
      if (save.disabled) row.append(element('p', '大文件可在访客页下载。'))
      else save.onclick = () => perform(save, async () => {
        if (!window.__dshExtension?.saveFile) throw new Error('当前 App 版本不支持保存文件。')
        const { name, base64 } = await request('download?id=' + encodeURIComponent(item.id))
        const { saved } = await window.__dshExtension.saveFile({ name, base64, mimeType: 'application/octet-stream' })
        if (saved) message('文件已保存。')
      })
      row.append(save)
    }
    return row
  }))
  if (!items.length) byId('items').append(element('li', '房间里还没有内容。'))
}

function renderRoom(next) {
  const reset = room?.joinUrl !== next?.joinUrl
  room = next
  byId('idle').hidden = Boolean(room)
  for (const id of ['room', 'share', 'feed']) byId(id).hidden = !room
  if (reset) {
    byId('qr').hidden = true
    byId('show-qr').setAttribute('aria-expanded', 'false')
    qrFor = ''
  }
  if (!room) return
  byId('room-name').textContent = room.name
  byId('room-info').textContent = `房间码 ${room.code} · ${room.onlineCount} 人在线 · ${new Date(room.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} 关闭`
  byId('join-url').value = room.joinUrl || ''
  byId('room-link').hidden = !setLink(byId('room-link'), room.joinUrl)
  byId('link-label').hidden = byId('room-link').hidden
  const state = room.relay?.state
  byId('relay-state').textContent = state === 'up' ? '远程访客链接已就绪。' : state === 'error'
    ? '远程链接不可用，请检查电脑上的邻座。' : state ? '正在准备远程访客链接…' : '访客链接适用于同一局域网。'
  renderItems(room.items)
}

async function refresh() {
  if (queued) return
  queued = true
  try {
    const current = await request('state')
    renderRoom(current.room)
    byId('status').textContent = `已连接 · ${current.defaultHostName}`
    const nearby = await request('nearby').catch(() => null)
    if (!nearby) return
    const peers = nearby.peers.filter((peer) => peer.room)
    const signal = JSON.stringify(peers.map(({ room: { joinUrl, name } }) => [joinUrl, name]))
    if (lastNearby === signal) return
    lastNearby = signal
    byId('nearby').replaceChildren(...peers.map((peer) => {
      const row = document.createElement('li')
      const link = element('a', `${peer.room.code} · ${peer.room.name || peer.name}`)
      if (setLink(link, peer.room.joinUrl)) row.append(link)
      return row
    }))
  } catch (error) {
    byId('status').textContent = error.message
  } finally {
    queued = false
  }
}

async function perform(button, run) {
  if (busy) return
  busy = true
  button.disabled = true
  message('')
  try {
    await run()
  } catch (error) {
    message(error.message, true)
  } finally {
    busy = false
    button.disabled = false
  }
}

function bindForm(id, run) {
  const form = byId(id)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    void perform(form.querySelector('button'), () => run(form))
  })
}

bindForm('open', async (form) => {
  const result = await request('open', { name: form.elements.namedItem('name').value, relay: form.elements.relay.checked })
  renderRoom(result.room)
})
byId('close').onclick = () => perform(byId('close'), async () => {
  if (window.confirm('关闭房间后，访客链接会失效。确定关房？')) {
    await request('close', {})
    renderRoom(null)
  }
})
byId('refresh').onclick = () => void refresh()
byId('show-qr').onclick = () => perform(byId('show-qr'), async () => {
  const img = byId('qr')
  if (img.hidden && qrFor !== room?.joinUrl) {
    const url = room?.joinUrl
    const { dataUrl } = await request('qr')
    if (url !== room?.joinUrl) return
    img.src = dataUrl
    qrFor = url
  }
  img.hidden = !img.hidden
  byId('show-qr').setAttribute('aria-expanded', String(!img.hidden))
})
for (const [id, path, success] of [['note', 'note', '留言已发送。'], ['card', 'share-card', '提示词已分享到房间。']]) {
  bindForm(id, async (form) => {
    await request(path, Object.fromEntries(new FormData(form)))
    form.reset()
    message(success)
    await refresh()
  })
}
byId('upload').onclick = () => perform(byId('upload'), async () => {
  if (!window.__dshExtension?.pickFiles) throw new Error('当前 App 版本不支持选文件。')
  const [file] = await window.__dshExtension.pickFiles({ multiple: false })
  if (!file) return
  if (file.size > 1024 * 1024) throw new Error('手机扩展单个文件最多上传 1 MiB，大文件可从访客页上传。')
  await request('upload', { name: file.name, base64: file.base64 })
  message('文件已分享到房间。')
  await refresh()
})
byId('plugins').addEventListener('toggle', async (event) => {
  if (!event.target.open) return
  const list = byId('plugin-list')
  list.replaceChildren(element('li', '正在读取电脑上的本地插件…'))
  try {
    const { entries, available } = await request('local-plugins')
    list.replaceChildren(...entries.map((plugin) => {
      const row = document.createElement('li')
      const button = element('button', '分享到房间')
      button.onclick = () => perform(button, async () => {
        if (!window.confirm(`把 ${plugin.name} 打包给房间里的访客？`)) return
        await request('share-local-plugin', { name: plugin.name })
        message('插件包已分享到房间。')
        await refresh()
      })
      row.append(element('p', `${plugin.name}${plugin.version ? ` · ${plugin.version}` : ''}`), button)
      return row
    }))
    if (!entries.length) list.append(element('li', available ? '没有目录安装的插件。' : '电脑端插件管理服务不可用。'))
  } catch (error) {
    list.replaceChildren(element('li', error.message))
  }
})
bindForm('match', async (form) => {
  const result = byId('match-result')
  result.replaceChildren()
  const code = form.elements.code.value.trim()
  const match = await request('match-room?code=' + encodeURIComponent(code))
  const link = element('a', match.name ? `进入 ${match.name}` : '进入房间')
  if (match.found && setLink(link, match.joinUrl)) result.append(link)
  else result.textContent = '电脑附近没找到这个房间，请核对房间码或粘贴完整链接。'
})

void refresh()
window.addEventListener('load', () => void refresh(), { once: true })
setInterval(() => { if (!busy && !document.hidden) void refresh() }, 5000)
