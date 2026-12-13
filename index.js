/**
 * 邻座 · NextSeat — host half.
 *
 * Rooms accept guests over the local network or an explicitly opened guest
 * link. Paired DSH devices can also use the host's remote inbox independently
 * of an open room.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createReadStream, createWriteStream, promises as fsp, readFileSync } from 'node:fs'
import { createSocket } from 'node:dgram'
import { createServer } from 'node:http'
import { connect as netConnect } from 'node:net'
import { createRequire } from 'node:module'
import { homedir, hostname, networkInterfaces } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { archiveDigest, readArchiveManifest, unpackArchive } from './archive.js'
import { createRemoteInbox } from './remote-inbox.js'
import { createLibraryStore } from './library-store.js'
import { createLibrarySessions } from './library-sessions.js'
import { createLibraryCollector } from './library-collector.js'
import { createLibraryRoutes } from './library-api.js'
import { createModelChat } from './model-chat.js'
import { cailemeLoginView, startCailemeLogin } from './caileme-login.js'
import { INVITE_PATH, claimModelInvite, createRemoteModelReceiver, inviteAddress } from './remote-model.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const requireCjs = createRequire(import.meta.url)
const qrcode = requireCjs('./vendor/qrcode.cjs')
const modelChat = createModelChat()

const DSH_DIR = join(homedir(), '.dsh')
const ROOT = join(DSH_DIR, 'storages', 'dsh_nearby')
const MAX_GUEST_FILE_BYTES = 2 * 1024 ** 3
const MAX_ARCHIVE_BYTES = 2 * 1024 ** 3
const MAX_RELAY_REQUEST_BYTES = 95 * 1024 ** 2
const CHUNK_BYTES = 32 * 1024 ** 2
// App 的 fetchOut 整条请求上限 2 MiB；base64 膨胀 4/3，切片取 1.25 MiB 原始字节
const MAX_JSON_CHUNK_BYTES = 1280 * 1024
const FILE_BUFFER_BYTES = 256 * 1024
const MAX_ITEMS = 300
const MAX_GUESTS = 200
const DEFAULT_TTL_MIN = 120
const MAX_CARD_BODY = 20000
const MAX_CARD_TITLE = 120
const MAX_TAGS = 10
const MAX_NOTE_CHARS = 2000
const ONLINE_WINDOW_MS = 45_000
const remoteInbox = createRemoteInbox(join(ROOT, 'remote-inbox'), MAX_ITEMS)
const libraryStore = createLibraryStore(join(ROOT, 'library'))

/** @type {null | Room} */
let room = null
// 关房后保留监听一小会儿，让还开着页面的访客刷新时能看到「房间已关闭」，
// 而不是浏览器的连接失败页。
const CLOSE_GRACE_MS = 60_000
const closing = new Set()
let guestHtmlCache = null
let chatHtmlCache = null
let inviteHtmlCache = null

/* 局域网自动发现：同一 Wi-Fi 下开着邻座的实例互相广播存在 */
const DISCOVERY_PORT = 53981
const DISCOVERY_INTERVAL_MS = 3500
const PEER_TTL_MS = 15000
const INSTANCE_ID = randomBytes(8).toString('hex')
const peers = new Map()
let discoSocket = null
let discoTimer = null
let discoLastBeacon = 0

/* ------------------------------------------------------------------ */
/* small helpers                                                       */
/* ------------------------------------------------------------------ */

function sendJson(res, status, body) {
  if (res.headersSent || res.destroyed) return
  if (status >= 400 && res.req?.complete === false) res.setHeader('connection', 'close')
  const data = Buffer.from(JSON.stringify(body))
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': data.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(data)
}

function sendHtml(res, html) {
  const data = Buffer.from(html)
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': data.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy':
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'",
  })
  res.end(data)
}

function readJsonBody(req, limit = 128 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error('body-too-large'), { code: 'BODY_TOO_LARGE' }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = chunks.length ? Buffer.concat(chunks).toString('utf8') : ''
        resolve(text.trim() ? JSON.parse(text) : {})
      } catch {
        reject(Object.assign(new Error('bad-json'), { code: 'BAD_JSON' }))
      }
    })
    req.on('error', reject)
  })
}

function isPrivateAddress(raw) {
  if (!raw) return false
  let a = String(raw)
  if (a.startsWith('::ffff:')) a = a.slice(7)
  if (a === '::1') return true
  if (a.includes(':')) {
    const l = a.toLowerCase()
    return (
      l.startsWith('fc') ||
      l.startsWith('fd') ||
      l.startsWith('fe8') ||
      l.startsWith('fe9') ||
      l.startsWith('fea') ||
      l.startsWith('feb')
    )
  }
  const p = a.split('.').map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  if (p[0] === 127) return true
  if (p[0] === 10) return true
  if (p[0] === 192 && p[1] === 168) return true
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true
  if (p[0] === 169 && p[1] === 254) return true
  return false
}

const IFACE_SKIP = /^(bridge|utun|awdl|llw|anpi|vmenet|vmnet|lo|gif|stf|tap|tun)/i

/**
 * The address a guest would actually reach: ask the routing table by
 * "connecting" a UDP socket (no packet is sent) and reading the local end.
 */
function primaryAddress() {
  return new Promise((resolve) => {
    let settled = false
    const sock = createSocket('udp4')
    const done = (v) => {
      if (settled) return
      settled = true
      try {
        sock.close()
      } catch {
        /* already closed */
      }
      resolve(v || '')
    }
    sock.once('error', () => done(''))
    sock.connect(53, '223.5.5.5', () => {
      try {
        done(sock.address().address)
      } catch {
        done('')
      }
    })
    const t = setTimeout(() => done(''), 400)
    t.unref?.()
  })
}

async function lanAddresses() {
  const primary = await primaryAddress()
  const out = []
  for (const [iface, list] of Object.entries(networkInterfaces())) {
    if (IFACE_SKIP.test(iface)) continue
    for (const ni of list || []) {
      if (ni.family !== 'IPv4' || ni.internal) continue
      if (!isPrivateAddress(ni.address)) continue
      if (out.some((x) => x.address === ni.address)) continue
      out.push({ iface, address: ni.address })
    }
  }
  if (primary && isPrivateAddress(primary) && !out.some((x) => x.address === primary)) {
    out.unshift({ iface: 'default', address: primary })
  }
  const score = (x) => (x.address.startsWith('192.168.') ? 0 : x.address.startsWith('10.') ? 1 : 2)
  out.sort((a, b) => {
    if (a.address === primary) return -1
    if (b.address === primary) return 1
    return score(a) - score(b)
  })
  return out.slice(0, 3)
}

function safeName(raw) {
  let n = String(raw || '').normalize('NFC')
  n = n
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/^\.+/, '')
    .trim()
  if (!n) n = 'file'
  if (n.length > 120) {
    const dot = n.lastIndexOf('.')
    const ext = dot > 0 && n.length - dot <= 12 ? n.slice(dot) : ''
    n = n.slice(0, 120 - ext.length) + ext
  }
  return n
}

function clamp(n, lo, hi) {
  const v = Number(n)
  if (!Number.isFinite(v)) return lo
  return Math.min(hi, Math.max(lo, Math.round(v)))
}

/** ChangeResult.error 里的标识符翻成一句人话。 */
const INSTALL_ERROR_TEXT = {
  'operation-error': '装不上（可能包名写错、网络不通，或这个版本不在插件市场里）',
  'incompatible-version': '这个插件要求的 DSH 版本和本机不一样',
  'unsupported-platform': '这个插件不支持这台机器',
  'unexpected-package': '这个包不是 DSH 插件',
  'not-found': '在插件市场里找不到这个包',
  'approval-required': '需要在插件页手动确认一次',
}
function errText(err) {
  if (!err) return ''
  if (typeof err === 'string') return INSTALL_ERROR_TEXT[err] || err
  if (err instanceof Error) return INSTALL_ERROR_TEXT[err.message] || err.message || err.name || 'error'
  if (typeof err === 'object') {
    for (const key of ['message', 'error', 'reason', 'detail', 'code']) {
      const v = err[key]
      if (typeof v === 'string' && v) return INSTALL_ERROR_TEXT[v] || v
      if (v instanceof Error && v.message) return INSTALL_ERROR_TEXT[v.message] || v.message
    }
    try {
      const s = JSON.stringify(err)
      if (s && s !== '{}') return s.slice(0, 300)
    } catch {
      /* ignore */
    }
    return '安装失败（DSH 没有给出原因）'
  }
  return String(err)
}

function defaultHostName() {
  const h = String(hostname() || '').split('.')[0]
  return h || '主持人'
}

function publicItem(it) {
  const card = it.card
  const skill = it.kind === 'skill' ? it.skill || {} : null
  const pack = it.kind === 'pack' ? it.pack || {} : null
  const plugin = it.kind === 'plugin' ? it.plugin || {} : null
  const noteText = it.kind === 'note' ? String(it.text || '') : ''
  return {
    id: it.id,
    kind: it.kind,
    dir: it.dir,
    title:
      it.kind === 'card'
        ? card.title
        : it.kind === 'note'
          ? ''
          : it.kind === 'skill'
            ? skill.name || it.name
            : it.kind === 'pack'
              ? '插件包 · ' + (pack.count || 0) + ' 个插件'
              : it.kind === 'plugin'
                ? plugin.name || it.name
                : it.name,
    name: it.name || '',
    size: it.size || 0,
    sha256: it.sha256 ? it.sha256.slice(0, 16) : '',
    at: it.at,
    from: it.from || '',
    tags: card ? card.tags : [],
    preview: card
      ? card.body.slice(0, 180)
      : it.kind === 'skill'
        ? String(skill.description || '').slice(0, 200)
        : it.kind === 'pack'
          ? (pack.names || []).slice(0, 12).join(' · ')
          : it.kind === 'plugin'
            ? String(plugin.description || '').slice(0, 200)
            : it.kind === 'library-share'
              ? describeLibraryShare(it.shared)
              : noteText.slice(0, 200),
    text: it.kind === 'note' ? noteText.slice(0, 400) : '',
    truncated: it.kind === 'note' ? noteText.length > 400 : false,
    skill,
    pack,
    plugin,
  }
}

function normalizeCard(input) {
  const card = input && typeof input === 'object' ? input : {}
  const title = String(card.title || '')
    .trim()
    .slice(0, MAX_CARD_TITLE)
  let tags = Array.isArray(card.tags) ? card.tags : String(card.tags || '').split(/[,，\s]+/)
  tags = tags
    .map((t) => String(t || '').trim())
    .filter(Boolean)
    .slice(0, MAX_TAGS)
    .map((t) => t.slice(0, 24))
  const body = String(card.body || '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, MAX_CARD_BODY)
  return { title: title || '未命名卡片', tags, body, author: String(card.author || '').trim().slice(0, 40) }
}

function touchGuest(r, id, name) {
  let gid = String(id || '').slice(0, 40)
  if (!gid) gid = 'g-' + randomBytes(4).toString('hex')
  let g = r.participants.get(gid)
  const nm = String(name || '').trim().slice(0, 24)
  if (!g) {
    g = { id: gid, name: nm || '访客', joinedAt: Date.now(), lastSeen: Date.now() }
    if (r.participants.size < MAX_GUESTS) r.participants.set(gid, g)
  } else {
    g.lastSeen = Date.now()
    if (nm) g.name = nm
  }
  return g
}

/* ------------------------------------------------------------------ */
/* room lifecycle                                                      */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* discovery (LAN broadcast, no dependency)                           */
/* ------------------------------------------------------------------ */

function broadcastTargets() {
  const out = new Set(['255.255.255.255'])
  const ifaces = networkInterfaces()
  for (const list of Object.values(ifaces)) {
    for (const ni of list || []) {
      if (ni.family !== 'IPv4' || ni.internal || !ni.netmask) continue
      const ip = ni.address.split('.').map(Number)
      const mask = ni.netmask.split('.').map(Number)
      if (ip.length !== 4 || mask.length !== 4) continue
      if (ip.some((n) => Number.isNaN(n)) || mask.some((n) => Number.isNaN(n))) continue
      out.add(ip.map((n, i) => ((n & mask[i]) | (~mask[i] & 255))).join('.'))
    }
  }
  return [...out]
}

function discoveryPayload() {
  return JSON.stringify({
    v: 1,
    kind: 'hello',
    id: INSTANCE_ID,
    name: defaultHostName(),
    host: hostname(),
    room: room
      ? {
          code: room.code,
          name: room.name || '',
          hostName: room.hostName || '',
          joinUrl: room.urls.find(({ iface }) => iface !== 'relay' && iface !== 'tunnel')?.url || '',
          expiresAt: room.expiresAt || 0,
        }
      : null,
  })
}

function prunePeers() {
  const now = Date.now()
  for (const [id, p] of peers) {
    if (now - p.lastSeen > PEER_TTL_MS) peers.delete(id)
  }
}

function beacon() {
  if (!discoSocket) return
  const payload = Buffer.from(discoveryPayload())
  discoLastBeacon = Date.now()
  for (const addr of broadcastTargets()) {
    try {
      discoSocket.send(payload, DISCOVERY_PORT, addr)
    } catch {
      /* one bad interface must not stop the rest */
    }
  }
  try {
    discoSocket.send(payload, DISCOVERY_PORT, '127.0.0.1')
  } catch {
    /* ignore */
  }
  prunePeers()
}

function onDiscoveryMessage(buf, rinfo) {
  if (!buf || buf.length > 4096) return
  if (!rinfo || !isPrivateAddress(rinfo.address)) return
  let msg
  try {
    msg = JSON.parse(buf.toString('utf8'))
  } catch {
    return
  }
  if (!msg || msg.v !== 1 || msg.kind !== 'hello' || typeof msg.id !== 'string') return
  if (msg.id === INSTANCE_ID || msg.id.length > 64) return
  if (!peers.has(msg.id) && peers.size >= 64) return

  let info = null
  if (msg.room && typeof msg.room === 'object') {
    let okUrl = ''
    try {
      const u = new URL(String(msg.room.joinUrl || ''))
      if (u.protocol === 'http:' && isPrivateAddress(u.hostname)) okUrl = u.toString()
    } catch {
      /* ignore bad url */
    }
    if (okUrl) {
      info = {
        code: String(msg.room.code || '').slice(0, 8),
        name: String(msg.room.name || '').slice(0, 60),
        hostName: String(msg.room.hostName || '').slice(0, 40),
        joinUrl: okUrl,
        expiresAt: Number(msg.room.expiresAt) || 0,
      }
      if (info.expiresAt && info.expiresAt < Date.now()) info = null
    }
  }

  peers.set(msg.id, {
    id: msg.id,
    name: String(msg.name || '').slice(0, 60),
    host: String(msg.host || '').slice(0, 60),
    ip: rinfo.address,
    room: info,
    lastSeen: Date.now(),
  })
}

function startDiscovery() {
  if (discoSocket) return
  let sock
  try {
    sock = createSocket({ type: 'udp4', reuseAddr: true })
  } catch {
    return
  }
  discoSocket = sock
  sock.on('error', () => {
    try {
      sock.close()
    } catch {
      /* ignore */
    }
    if (discoSocket === sock) discoSocket = null
  })
  sock.on('message', (buf, rinfo) => {
    try {
      onDiscoveryMessage(buf, rinfo)
    } catch {
      /* never crash the host on a bad datagram */
    }
  })
  sock.bind(DISCOVERY_PORT, () => {
    try {
      sock.setBroadcast(true)
    } catch {
      /* ignore */
    }
    beacon()
    discoTimer = setInterval(beacon, DISCOVERY_INTERVAL_MS)
    if (discoTimer.unref) discoTimer.unref()
  })
}

function stopDiscovery() {
  if (discoTimer) {
    clearInterval(discoTimer)
    discoTimer = null
  }
  if (discoSocket) {
    try {
      discoSocket.close()
    } catch {
      /* ignore */
    }
    discoSocket = null
  }
  peers.clear()
}

function nearbySnapshot() {
  prunePeers()
  const list = [...peers.values()]
    .sort((a, b) => (b.room ? 1 : 0) - (a.room ? 1 : 0) || b.lastSeen - a.lastSeen)
    .slice(0, 32)
    .map((p) => ({ id: p.id, name: p.name, host: p.host, ip: p.ip, room: p.room, lastSeen: p.lastSeen }))
  return {
    ok: true,
    enabled: !!discoSocket,
    port: DISCOVERY_PORT,
    self: { id: INSTANCE_ID, name: defaultHostName(), room: room ? { code: room.code } : null },
    peers: list,
  }
}

let openingRoom = false

async function openRoom(options = {}) {
  if (openingRoom) throw shareError('room-opening', 409)
  openingRoom = true
  try {
    return await createRoom(options)
  } finally {
    openingRoom = false
  }
}

async function createRoom({ hostName, name, minutes, relay = false }) {
  await closeRoom('reopen')

  const code = String(randomInt(1000, 10000))
  const token = randomBytes(16).toString('hex')
  const ttlMin = clamp(minutes || DEFAULT_TTL_MIN, 5, 480)
  const dir = join(ROOT, 'rooms', code)
  await fsp.mkdir(join(dir, 'files'), { recursive: true })
  await fsp.mkdir(join(dir, 'cards'), { recursive: true })

  const r = {
    id: randomBytes(12).toString('hex'),
    code,
    token,
    dir,
    hostName: String(hostName || defaultHostName()).trim().slice(0, 40) || defaultHostName(),
    name: String(name || '').trim().slice(0, 60),
    createdAt: Date.now(),
    expiresAt: Date.now() + ttlMin * 60_000,
    items: [],
    participants: new Map(),
    port: 0,
    urls: [],
    joinUrl: '',
    server: null,
    timer: null,
    qrCache: null,
    uploads: new Map(),
    transfer: new AbortController(),
  }

  // Bound idle sockets without interrupting an active large-file stream.
  const srv = createServer({ requestTimeout: 0, headersTimeout: 30_000 }, (req, res) => {
    handleGuest(r, req, res).catch(() => {
      try {
        sendJson(res, 500, { ok: false, error: 'server-error' })
      } catch {
        /* socket already gone */
      }
    })
  })
  srv.setTimeout(60_000)
  srv.on('clientError', (_err, socket) => {
    try {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
    } catch {
      /* ignore */
    }
  })

  await new Promise((resolve, reject) => {
    const onError = (err) => reject(err)
    srv.once('error', onError)
    srv.listen(0, '0.0.0.0', () => {
      srv.off('error', onError)
      resolve()
    })
  })

  const port = srv.address().port
  const urls = (await lanAddresses()).map(({ iface, address }) => ({
    iface,
    ip: address,
    url: `http://${address}:${port}/r/${code}?k=${token}`,
  }))
  if (!urls.length) {
    urls.push({ iface: 'loopback', ip: '127.0.0.1', url: `http://127.0.0.1:${port}/r/${code}?k=${token}`, local: true })
  }

  r.server = srv
  r.port = port
  r.urls = urls
  r.joinUrl = urls[0].url
  r.timer = setTimeout(() => {
    if (room === r) void closeRoom('expired')
  }, r.expiresAt - Date.now())
  r.timer.unref?.()

  room = r
  beacon()
  if (relay) void startRelay(r)
  return r
}

async function closeRoom(reason, { immediate = false } = {}) {
  const r = room
  if (!r) return
  room = null
  if (r.timer) clearTimeout(r.timer)
  stopRelay(r)
  r.transfer.abort()
  if (r.cailemeLogin) delete r.cailemeLogin.key
  void stopModelChat(r).catch(() => {})
  const uploads = [...r.uploads.values()]
  r.uploads.clear()
  void Promise.allSettled(uploads.map((upload) => fsp.rm(upload.tmp, { force: true })))
  void reason
  beacon()
  if (immediate) {
    await shutdownServer(r)
    return
  }
  closing.add(r)
  while (closing.size > 3) {
    // 反复开关房时最多保留 3 个宽限期监听，超出立刻收掉最早的
    const oldest = closing.values().next().value
    closing.delete(oldest)
    void shutdownServer(oldest)
  }
  const t = setTimeout(() => {
    closing.delete(r)
    void shutdownServer(r)
  }, CLOSE_GRACE_MS)
  t.unref?.()
  r.graceTimer = t
}

async function shutdownServer(r) {
  if (r.graceTimer) {
    clearTimeout(r.graceTimer)
    r.graceTimer = null
  }
  const srv = r.server
  if (!srv) return
  r.server = null
  await new Promise((resolve) => {
    try {
      srv.close(() => resolve())
      srv.closeAllConnections?.()
    } catch {
      resolve()
    }
    setTimeout(resolve, 1500).unref?.()
  })
}

async function shutdownAll() {
  const pending = [...closing]
  closing.clear()
  await Promise.all(pending.map((r) => shutdownServer(r)))
}

/* ------------------------------------------------------------------ */
/* public relay: ssh reverse tunnel + a tiny TCP forwarder on the VPS  */
/* ------------------------------------------------------------------ */

const RELAY_SCRIPT = `#!/usr/bin/env python3
import socket, sys, threading

listen, target = int(sys.argv[1]), int(sys.argv[2])


def pipe(src, dst):
    try:
        while True:
            data = src.recv(65536)
            if not data:
                break
            dst.sendall(data)
    except OSError:
        pass
    finally:
        try:
            dst.shutdown(socket.SHUT_WR)
        except OSError:
            pass


def handle(cli):
    try:
        up = socket.create_connection(("127.0.0.1", target), timeout=10)
    except OSError:
        cli.close()
        return
    up.settimeout(None)
    cli.settimeout(None)
    t = threading.Thread(target=pipe, args=(cli, up), daemon=True)
    t.start()
    pipe(up, cli)
    t.join(30)
    cli.close()
    up.close()


srv = socket.socket()
srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(("0.0.0.0", listen))
srv.listen(64)
while True:
    cli, _ = srv.accept()
    threading.Thread(target=handle, args=(cli,), daemon=True).start()
`

let relayCfg = null
let relayCfgAt = 0

function relayConfig() {
  if (relayCfg && Date.now() - relayCfgAt < 60_000) return relayCfg
  let file = {}
  try {
    file = JSON.parse(readFileSync(join(ROOT, 'config.json'), 'utf8')) || {}
  } catch {
    file = {}
  }
  const rc = file.relay || {}
  const tn = file.tunnel || {}
  const lo = clamp(rc.portMin || 39000, 1024, 65000)
  const hi = clamp(rc.portMax || 39999, lo + 1, 65534)
  relayCfg = {
    kind: process.env.DSH_NEARBY_TUNNEL || tn.kind || 'cloudflare',
    cloudflared: process.env.CLOUDFLARED_BIN || tn.cloudflared || 'cloudflared',
    sshHost: process.env.DSH_NEARBY_RELAY_SSH || rc.sshHost || '',
    publicHost: process.env.DSH_NEARBY_RELAY_HOST || rc.publicHost || '',
    portMin: lo,
    portMax: hi,
  }
  relayCfgAt = Date.now()
  return relayCfg
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function sshExec(cfg, cmd, input) {
  return new Promise((resolve) => {
    let done = false
    const finish = (ok, err) => {
      if (done) return
      done = true
      resolve({ ok, err: err || '' })
    }
    const p = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', cfg.sshHost, cmd], {
      stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'],
    })
    let err = ''
    p.stderr.on('data', (b) => {
      err = (err + b.toString()).slice(-400)
    })
    p.on('error', (e) => finish(false, e.message))
    p.on('close', (code) => finish(code === 0, err))
    if (input) p.stdin.end(input)
  })
}

function probePort(host, port, timeoutMs = 3000) {
  return new Promise((resolve) => {
    let done = false
    const sock = netConnect({ host, port })
    const finish = (ok) => {
      if (done) return
      done = true
      try {
        sock.destroy()
      } catch {
        /* ignore */
      }
      resolve(ok)
    }
    sock.setTimeout(timeoutMs, () => finish(false))
    sock.once('connect', () => finish(true))
    sock.once('error', () => finish(false))
  })
}

async function runRelayOnce(r, cfg, st) {
  const ssh = spawn(
    'ssh',
    [
      '-N',
      '-o', 'ExitOnForwardFailure=yes',
      '-o', 'ServerAliveInterval=15',
      '-o', 'ServerAliveCountMax=3',
      '-o', 'BatchMode=yes',
      '-R', `127.0.0.1:${st.tun}:127.0.0.1:${r.port}`,
      cfg.sshHost,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  )
  st.ssh = ssh
  let stderr = ''
  ssh.stderr.on('data', (b) => {
    stderr = (stderr + b.toString()).slice(-300)
  })
  ssh.on('error', (e) => {
    st.error = e.message
    st.state = 'failed'
  })
  ssh.on('exit', (code) => {
    if (st.state !== 'up') {
      st.state = 'failed'
      st.error = 'ssh ' + code + (stderr ? ': ' + stderr.trim() : '')
    } else {
      st.state = 'closed'
    }
  })

  await sleep(800)
  if (st.state === 'failed' || room !== r || r.relay !== st) return false

  const put = await sshExec(cfg, 'cat > /root/nearby-relay.py', RELAY_SCRIPT)
  if (!put.ok) {
    st.state = 'failed'
    st.error = 'relay-script-failed ' + put.err
    return false
  }
  if (room !== r || r.relay !== st) return false
  const launch = await sshExec(
    cfg,
    `nohup python3 /root/nearby-relay.py ${st.pub} ${st.tun} >/tmp/nearby-relay-${st.pub}.log 2>&1 & echo started`,
  )
  if (!launch.ok) {
    st.state = 'failed'
    st.error = 'relay-launch-failed ' + launch.err
    return false
  }
  if (room !== r || r.relay !== st || st.state === 'failed') return false
  if (!(await probePort(cfg.publicHost, st.pub))) {
    st.state = 'failed'
    st.error = 'relay-port-unreachable'
    return false
  }
  if (room !== r || r.relay !== st) return false
  st.state = 'up'
  st.url = `http://${cfg.publicHost}:${st.pub}`
  const guestUrl = `${st.url}/r/${r.code}?k=${r.token}`
  r.joinUrl = guestUrl
  r.urls = [{ iface: 'relay', ip: cfg.publicHost, url: guestUrl }, ...r.urls]
  r.qrCache = null
  beacon()
  return true
}

async function runCloudflareOnce(r, cfg, st) {
  return new Promise((resolve) => {
    let finished = false
    let buf = ''
    let child = null
    const finish = (ok) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      resolve(ok)
    }
    const timer = setTimeout(() => {
      st.state = 'failed'
      st.error = 'tunnel-timeout ' + buf.slice(-160).replace(/\s+/g, ' ')
      finish(false)
    }, 25_000)
    timer.unref?.()
    try {
      child = spawn(cfg.cloudflared || 'cloudflared', ['tunnel', '--url', `http://127.0.0.1:${r.port}`, '--no-autoupdate'], {
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (err) {
      st.state = 'failed'
      st.error = 'cloudflared: ' + errText(err)
      finish(false)
      return
    }
    st.child = child
    const onData = (b) => {
      buf = (buf + b.toString()).slice(-4000)
      const m = buf.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)
      if (m && st.state === 'starting' && room === r && r.relay === st) {
        st.state = 'up'
        st.url = m[0]
        const guestUrl = `${st.url}/r/${r.code}?k=${r.token}`
        r.joinUrl = guestUrl
        r.urls = [{ iface: 'tunnel', ip: 'cloudflare', url: guestUrl }, ...r.urls]
        r.qrCache = null
        beacon()
        finish(true)
      }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('error', (e) => {
      st.state = 'failed'
      st.error = 'cloudflared: ' + e.message
      finish(false)
    })
    child.on('exit', (code) => {
      if (st.state !== 'up') {
        st.state = 'failed'
        st.error = 'cloudflared exit ' + code
        finish(false)
      } else {
        st.state = 'closed'
      }
    })
  })
}

async function startSshRelay(r, cfg) {
  if (!cfg.sshHost || !cfg.publicHost) {
    r.relay = { state: 'failed', pub: 0, tun: 0, url: '', error: 'relay-not-configured' }
    return
  }
  let lastError = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    const pub = randomInt(cfg.portMin, cfg.portMax + 1)
    let tun = randomInt(cfg.portMin, cfg.portMax + 1)
    if (tun === pub) tun = tun === cfg.portMax ? cfg.portMin : tun + 1
    const st = { state: 'starting', pub, tun, url: '', error: '', child: null, ssh: null }
    r.relay = st
    if (await runRelayOnce(r, cfg, st)) return
    if (r.relay !== st) return
    lastError = st.error || 'relay-failed'
    stopRelay(r)
    if (room !== r) return
  }
  r.relay = { state: 'failed', pub: 0, tun: 0, url: '', error: lastError }
}

async function startRelay(r) {
  const cfg = relayConfig()
  if (cfg.kind === 'ssh') {
    await startSshRelay(r, cfg)
    return
  }
  const st = { state: 'starting', pub: 0, tun: 0, url: '', error: '', child: null }
  r.relay = st
  if (!(await runCloudflareOnce(r, cfg, st))) {
    try {
      st.child?.kill()
    } catch {
      /* ignore */
    }
    if (room === r && r.relay === st) {
      r.relay = { state: 'failed', pub: 0, tun: 0, url: '', error: st.error || 'tunnel-failed' }
    }
  }
}

function stopRelay(r) {
  const st = r?.relay
  if (!st) return
  r.relay = null
  if (r.modelChat?.invite) void stopModelChat(r).catch(() => {})
  r.urls = r.urls.filter(({ iface }) => iface !== 'relay' && iface !== 'tunnel')
  r.joinUrl = r.urls[0]?.url || ''
  r.qrCache = null
  if (room === r) beacon()
  try {
    st.child?.kill()
  } catch {
    /* ignore */
  }
  try {
    st.ssh?.kill()
  } catch {
    /* ignore */
  }
  const cfg = relayConfig()
  if (cfg.sshHost && st.pub) {
    void sshExec(cfg, `pkill -f "nearby-relay.py ${st.pub} " >/dev/null 2>&1 || true`)
  }
}

function relaySnapshot() {
  const cfg = relayConfig()
  const st = room && room.relay
  return {
    ok: true,
    configured: !!(cfg.sshHost && cfg.publicHost),
    sshHost: cfg.sshHost,
    publicHost: cfg.publicHost,
    state: st ? st.state : 'idle',
    url: st && st.state === 'up' ? room.joinUrl : '',
    error: st ? st.error : '',
  }
}

function directGuestUpload(currentRoom, req) {
  const from = req.socket.remoteAddress?.replace(/^::ffff:/, '')
  if (!isPrivateAddress(from)) return false
  // Both supported tunnels forward to the room listener from loopback.
  const loopback = from === '::1' || from.startsWith('127.')
  return !loopback || !['starting', 'up'].includes(currentRoom.relay?.state)
}

function roomSnapshot() {
  if (!room) return null
  const now = Date.now()
  const participants = [...room.participants.values()]
    .sort((a, b) => a.joinedAt - b.joinedAt)
    .slice(0, MAX_GUESTS)
    .map((p) => ({ id: p.id, name: p.name, at: p.joinedAt, online: now - p.lastSeen < ONLINE_WINDOW_MS }))
  return {
    id: room.id,
    code: room.code,
    name: room.name || `邻座 ${room.code}`,
    hostName: room.hostName,
    createdAt: room.createdAt,
    expiresAt: room.expiresAt,
    port: room.port,
    urls: room.urls,
    joinUrl: room.joinUrl,
    participants,
    onlineCount: participants.filter((p) => p.online).length,
    items: room.items
      .slice(-MAX_ITEMS)
      .reverse()
      .map(publicItem),
    itemCount: room.items.length,
    totalBytes: room.items.reduce((s, i) => s + (i.size || 0), 0),
    maxFileBytes: null,
    inboxDir: join(room.dir, 'files'),
    root: ROOT,
    relay: room.relay
      ? {
          state: room.relay.state,
          pub: room.relay.pub,
          url: room.relay.state === 'up' ? room.joinUrl : '',
          error: room.relay.error,
        }
      : null,
  }
}

/* ------------------------------------------------------------------ */
/* item creation (shared by host and guest uploads)                    */
/* ------------------------------------------------------------------ */

function fileTooLarge(maxFileBytes) {
  const limit = maxFileBytes === MAX_RELAY_REQUEST_BYTES ? '95 MiB' : '2 GiB'
  return Object.assign(new Error(`文件超过 ${limit} 上限`), { code: 'TOO_LARGE', maxFileBytes })
}

function makeHasher(limit = Infinity) {
  const hash = createHash('sha256')
  let size = 0
  const stream = new Transform({
    highWaterMark: FILE_BUFFER_BYTES,
    transform(chunk, _enc, cb) {
      size += chunk.length
      if (size > limit) {
        cb(fileTooLarge(limit))
        return
      }
      hash.update(chunk)
      cb(null, chunk)
    },
  })
  return {
    stream,
    get size() {
      return size
    },
    digest: () => hash.digest('hex'),
  }
}

function isDiskFull(error) {
  return error?.code === 'ENOSPC' || error?.code === 'EDQUOT'
}

async function checkFreeSpace(directory, length) {
  if (!Number.isSafeInteger(length) || length <= 0) return
  const space = await fsp.statfs(directory, { bigint: true }).catch(() => null)
  if (space && BigInt(length) > space.bavail * space.bsize) throw shareError('disk-full', 507)
}

async function writeUpload(source, meter, output, signal) {
  // Destroying an IncomingMessage also closes its socket before we can report a write error.
  const saving = pipeline(meter, output, { signal })
  const fail = (error) => meter.destroy(error)
  const close = () => {
    if (!source.readableEnded) fail(new Error('Upload interrupted'))
  }
  source.once('error', fail)
  source.once('close', close)
  if (source.destroyed) close()
  else source.pipe(meter)
  try {
    await saving
  } finally {
    source.unpipe(meter)
    source.off('error', fail)
    source.off('close', close)
  }
}

async function receiveFile(r, req, { name, dir, from, maxBytes = Infinity, isAvailable = () => room === r }) {
  if (!isAvailable()) {
    const err = new Error('room-closed')
    err.code = 'ROOM_CLOSED'
    throw err
  }
  if (r.items.length >= MAX_ITEMS) {
    const err = new Error('room-full')
    err.code = 'ROOM_FULL'
    throw err
  }
  const declared = Number(req.headers['content-length'] || 0)
  if (declared > maxBytes) throw fileTooLarge(maxBytes)
  await checkFreeSpace(r.dir, declared)

  const id = randomBytes(6).toString('hex')
  const clean = safeName(name)
  const finalPath = join(r.dir, 'files', `${id}-${clean}`)
  const tmpPath = finalPath + '.part'
  const hasher = makeHasher(maxBytes)
  try {
    await writeUpload(req, hasher.stream, createWriteStream(tmpPath, {
      mode: 0o600, flags: 'wx', highWaterMark: FILE_BUFFER_BYTES,
    }), r.transfer?.signal)
    if (!isAvailable()) throw Object.assign(new Error('room-closed'), { code: 'ROOM_CLOSED' })
    await fsp.rename(tmpPath, finalPath)
    if (!isAvailable() || r.items.length >= MAX_ITEMS) {
      await fsp.rm(finalPath, { force: true })
      throw !isAvailable()
        ? Object.assign(new Error('room-closed'), { code: 'ROOM_CLOSED' })
        : Object.assign(new Error('room-full'), { code: 'ROOM_FULL' })
    }
  } catch (err) {
    await fsp.rm(tmpPath, { force: true }).catch(() => {})
    throw err
  }

  const item = {
    id,
    kind: 'file',
    dir,
    name: clean,
    size: hasher.size,
    sha256: hasher.digest(),
    at: Date.now(),
    path: finalPath,
    from,
  }
  r.items.push(item)
  return item
}

function addCard(r, cardInput, { dir, from, persist = true }) {
  if (r.items.length >= MAX_ITEMS) {
    const err = new Error('room-full')
    err.code = 'ROOM_FULL'
    throw err
  }
  const card = normalizeCard(cardInput)
  if (!card.body) {
    const err = new Error('empty-card')
    err.code = 'EMPTY_CARD'
    throw err
  }
  const id = randomBytes(6).toString('hex')
  const item = {
    id,
    kind: 'card',
    dir,
    name: '',
    at: Date.now(),
    card: { ...card, author: card.author || from },
    from,
  }
  r.items.push(item)
  if (persist) persistRoomCard(r, item)
  return item
}

function persistRoomCard(r, item) {
  const payload = JSON.stringify({ ...item, at: new Date(item.at).toISOString() }, null, 2)
  void fsp.writeFile(join(r.dir, 'cards', `${item.id}.json`), payload + '\n').catch(() => {})
}

function addNote(r, text, from) {
  if (r.items.length >= MAX_ITEMS) {
    const err = new Error('room-full')
    err.code = 'ROOM_FULL'
    throw err
  }
  const body = String(text || '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, MAX_NOTE_CHARS)
  if (!body) {
    const err = new Error('empty-note')
    err.code = 'EMPTY_NOTE'
    throw err
  }
  const item = {
    id: randomBytes(6).toString('hex'),
    kind: 'note',
    dir: 'to-all',
    name: '',
    at: Date.now(),
    text: body,
    from: from || '访客',
  }
  r.items.push(item)
  return item
}

/**
 * 把一串插件码当作房间条目放进去：别人在访客页点一下就能装回自己的 DSH。
 * 码本身是纯文本，不执行、不联网，装不装由收的人自己按。
 */
function addPack(r, rawCode, from) {
  if (r.items.length >= MAX_ITEMS) {
    const err = new Error('room-full')
    err.code = 'ROOM_FULL'
    throw err
  }
  const parsed = decodePluginCode(rawCode)
  const code = String(rawCode || '').trim()
  const item = {
    id: randomBytes(6).toString('hex'),
    kind: 'pack',
    dir: 'to-guests',
    name: '',
    at: Date.now(),
    from: from || '主持人',
    pack: {
      code,
      count: parsed.entries.length,
      names: parsed.entries.map((e) => (e.version ? e.name + '@' + e.version : e.name)),
      enabled: parsed.entries.filter((e) => e.enabled).length,
    },
  }
  r.items.push(item)
  return item
}

function fmtBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let v = n
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return (i === 0 ? v : v.toFixed(v >= 10 ? 0 : 1)) + ' ' + units[i]
}

/**
 * 把宿主本机的一个文件复制进房间（供 Agent 工具使用）。
 * 和访客上传走同一条落盘路径：限流、sha256、净化文件名。
 */
async function shareLocalFile(r, rawPath, from) {
  const want = String(rawPath || '').trim()
  const fail = (code, message) => {
    const err = new Error(message)
    err.code = code
    return err
  }
  if (!want) throw fail('NO_PATH', '缺少文件路径')
  const abs = want.startsWith('~/')
    ? join(homedir(), want.slice(2))
    : isAbsolute(want)
      ? want
      : resolve(want)
  let stat
  try {
    stat = await fsp.stat(abs)
  } catch {
    throw fail('NO_FILE', `找不到这个文件：${abs}`)
  }
  if (!stat.isFile()) throw fail('NO_FILE', `这不是一个文件：${abs}`)
  if (r.items.length >= MAX_ITEMS) throw fail('ROOM_FULL', '房间里的东西太多了')

  const clean = safeName(basename(abs))
  const filesDir = join(r.dir, 'files')
  await fsp.mkdir(filesDir, { recursive: true })
  const id = randomBytes(6).toString('hex')
  const dest = join(filesDir, `${id}-${clean}`)
  const tmp = dest + '.part'
  const hasher = makeHasher()
  try {
    await checkFreeSpace(filesDir, stat.size)
    await pipeline(
      createReadStream(abs, { highWaterMark: FILE_BUFFER_BYTES }),
      hasher.stream,
      createWriteStream(tmp, { mode: 0o600, flags: 'wx', highWaterMark: FILE_BUFFER_BYTES }),
      { signal: r.transfer.signal },
    )
    await fsp.rename(tmp, dest)
    if (room !== r || r.items.length >= MAX_ITEMS) {
      await fsp.rm(dest, { force: true })
      throw room !== r ? fail('ROOM_CLOSED', '房间已关闭') : fail('ROOM_FULL', '房间里的东西太多了')
    }
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {})
    if (room !== r) throw fail('ROOM_CLOSED', '房间已关闭')
    if (err.code === 'ROOM_FULL' || err.code === 'disk-full') throw err
    if (isDiskFull(err)) throw fail('disk-full', '电脑磁盘空间不足')
    throw fail('COPY_FAILED', '复制文件时出错了')
  }
  const item = {
    id,
    kind: 'file',
    dir: 'to-guests',
    name: clean,
    size: hasher.size,
    sha256: hasher.digest(),
    at: Date.now(),
    path: dest,
    from,
  }
  r.items.push(item)
  return item
}

let promptImportQueue = Promise.resolve()

function importCard(item, code) {
  const operation = promptImportQueue.then(() => savePromptCard(item, code))
  promptImportQueue = operation.catch(() => {})
  return operation
}

async function savePromptCard(item, code) {
  const promptsDir = join(ROOT, 'prompts')
  const libPath = join(promptsDir, 'library.json')
  let lib = []
  try {
    lib = JSON.parse(await fsp.readFile(libPath, 'utf8'))
    if (!Array.isArray(lib)) throw new Error('提示词库格式错误')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const fingerprint = createHash('sha256').update(item.card.body).digest('hex').slice(0, 16)
  const existing = lib.find((e) => e && e.fingerprint === fingerprint)
  if (existing) return { ok: true, duplicate: true, path: libPath, count: lib.length, id: existing.id }

  const entry = {
    id: 'p-' + randomBytes(5).toString('hex'),
    title: item.card.title,
    tags: item.card.tags,
    body: item.card.body,
    author: item.card.author || item.from || '',
    fingerprint,
    importedAt: new Date().toISOString(),
    room: code,
  }
  lib.push(entry)
  await fsp.mkdir(promptsDir, { recursive: true, mode: 0o700 })
  const draft = join(promptsDir, `${entry.id}.part`)
  try {
    await fsp.writeFile(draft, JSON.stringify(lib, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    await fsp.rename(draft, libPath)
  } finally {
    await fsp.rm(draft, { force: true }).catch(() => {})
  }
  return { ok: true, path: libPath, count: lib.length, id: entry.id }
}

/* ------------------------------------------------------------------ */
/* skills                                                              */
/* ------------------------------------------------------------------ */

let skillsService = null
const skillStatsCache = new Map()
const SKILL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

function skillRoots() {
  const home = homedir()
  const roots = [
    join(home, '.dsh', 'skills'),
    join(home, '.agents', 'skills'),
    join(home, '.cc-switch', 'skills'),
    join(home, '.codex', 'skills'),
    join(home, '.claude', 'skills'),
    join(home, '.cursor', 'skills'),
    join(home, '.gemini', 'skills'),
    join(home, '.config', 'opencode', 'skills'),
    join(home, '.codeium', 'windsurf', 'skills'),
    join(home, '.roo', 'skills'),
    join(process.cwd(), 'skills'),
  ]
  const seen = new Set()
  return roots.filter((r) => {
    const key = resolve(r)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function parseSkillMeta(text) {
  const meta = {}
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text || ''))
  if (!m) return meta
  for (const raw of m[1].split(/\r?\n/)) {
    const i = raw.indexOf(':')
    if (i <= 0) continue
    const key = raw.slice(0, i).trim()
    let val = raw.slice(i + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (key) meta[key] = val
  }
  return meta
}

async function collectFiles(dir, base = dir, out = [], cap = Infinity) {
  if (out.length >= cap) return out
  let entries = []
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (out.length >= cap) return out
    if (e.name === '.DS_Store' || e.name === '__MACOSX') continue
    const full = join(dir, e.name)
    if (e.isDirectory()) {
      await collectFiles(full, base, out, cap)
    } else if (e.isFile()) {
      let bytes = 0
      try {
        bytes = (await fsp.stat(full)).size
      } catch {
        /* ignore */
      }
      out.push({ rel: full.slice(base.length + 1), bytes })
    }
  }
  return out
}

async function skillStats(dir) {
  const hit = skillStatsCache.get(dir)
  if (hit && Date.now() - hit.at < 60_000) return hit
  const files = await collectFiles(dir, dir, [], 2000)
  const stat = {
    at: Date.now(),
    files: files.length,
    bytes: files.reduce((n, f) => n + f.bytes, 0),
    capped: files.length >= 2000,
  }
  skillStatsCache.set(dir, stat)
  return stat
}

function describeDirSkill(dir, real, name, description, whenToUse, st, extra) {
  return {
    id: basename(dir),
    catalogId: 'skill:' + createHash('sha256').update(real).digest('hex'),
    name: name || basename(dir),
    description: String(description || '').slice(0, 300),
    whenToUse: String(whenToUse || '').slice(0, 240),
    files: st.files,
    bytes: st.bytes,
    capped: st.capped,
    dir: real,
    ...extra,
  }
}

async function listSkills() {
  const seen = new Set()
  const found = []

  // 首选宿主 skills 服务：它聚合了 DSH、各 Agent（Claude/Codex/WorkBuddy…）
  // 与项目级技能，覆盖面远大于固定目录扫描。
  if (skillsService && typeof skillsService.list === 'function') {
    try {
      const catalog = await skillsService.list({ cwd: process.cwd() })
      for (const s of catalog) {
        if (!s || typeof s.name !== 'string') continue
        const docPath = typeof s.path === 'string' ? s.path : ''
        if (!docPath || basename(docPath) !== 'SKILL.md') continue
        const dir = dirname(docPath)
        let real = dir
        try {
          real = await fsp.realpath(dir)
        } catch {
          /* keep raw path */
        }
        if (seen.has(real)) continue
        seen.add(real)
        const st = await skillStats(dir)
        found.push(
          describeDirSkill(dir, real, s.name, s.description, s.whenToUse, st, {
            source: String(s.source || ''),
            provider: String(s.provider || ''),
          }),
        )
      }
    } catch (err) {
      console.warn('[dsh-nearby] 读取技能目录失败：' + String(err && err.message ? err.message : err))
    }
  }

  // 服务不可用时的兜底：扫描常见技能根目录。
  if (!found.length) {
    for (const root of skillRoots()) {
      let entries = []
      try {
        entries = await fsp.readdir(root, { withFileTypes: true })
      } catch {
        continue
      }
      for (const e of entries) {
        if (!e.isDirectory() || !SKILL_ID_RE.test(e.name)) continue
        const dir = join(root, e.name)
        let doc
        try {
          doc = await fsp.readFile(join(dir, 'SKILL.md'), 'utf8')
        } catch {
          continue
        }
        let real = dir
        try {
          real = await fsp.realpath(dir)
        } catch {
          /* keep raw path */
        }
        if (seen.has(real)) continue
        seen.add(real)
        const meta = parseSkillMeta(doc)
        const st = await skillStats(dir)
        found.push(describeDirSkill(dir, real, meta.name || e.name, meta.description, meta.whenToUse, st))
      }
    }
  }

  return found.sort((a, b) => a.name.localeCompare(b.name))
}

function pickSkill(skills, want, exact = false) {
  const selector = String(want || '').trim()
  if (!selector) return null
  if (selector.startsWith('skill:')) return skills.find(({ catalogId }) => catalogId === selector)
  if (exact) {
    const matches = skills.filter(({ id }) => id === want)
    return matches.length === 1 ? matches[0] : null
  }
  const key = selector.toLowerCase()
  return (
    skills.find((s) => s.id.toLowerCase() === key) ||
    skills.find((s) => String(s.name).toLowerCase() === key) ||
    skills.find((s) => s.id.toLowerCase().includes(key)) ||
    null
  )
}

function runCapture(cmd, args, opts) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (c) => {
      out += String(c)
    })
    child.stderr.on('data', (c) => {
      err += String(c)
    })
    child.on('error', rejectRun)
    child.on('exit', (code) => {
      if (code === 0) resolveRun(out)
      else rejectRun(new Error(err.trim() || `${cmd} exit ${code}`))
    })
  })
}

async function withCatalogPackage(kind, want, use, forLibrary = false) {
  let directory
  let metadata
  let catalogId
  let name
  let exclude = []
  if (kind === 'skill') {
    const selected = pickSkill(await listSkills(), want, forLibrary)
    if (!selected) throw invalidArchive('NO_SKILL', '本机技能库里没有这个技能：' + want)
    const { id, dir, name: title, description, whenToUse, files, bytes } = selected
    directory = dir
    catalogId = selected.catalogId
    metadata = { id, name: title, description, whenToUse, files, bytes }
    name = safeName(`${id}.skill.zip`)
  } else {
    const list = await localBundles(hostCtx)
    if (!list.available) throw invalidArchive('NO_MANAGER', '这台机器的 DSH 没有插件管理服务')
    const key = String(want || '').trim()
    const selected = list.entries.find(({ name, dir }) => name === key || (!forLibrary && basename(dir) === key))
    if (!selected) throw invalidArchive('NO_PLUGIN', '本机没有这个本地插件：' + key)
    const { dir, name: title, version, description, files, bytes } = selected
    directory = dir
    catalogId = title
    metadata = { name: title, version, description, files, bytes }
    name = safeName(`${basename(dir)}.plugin.zip`)
    exclude = ['-x', '*/node_modules/*', 'node_modules/*', '*/.git/*', '.git/*']
  }

  const temporary = join(ROOT, 'tmp')
  await fsp.mkdir(temporary, { recursive: true, mode: 0o700 })
  const work = await fsp.mkdtemp(join(temporary, 'package-'))
  try {
    const path = join(work, name)
    // Library copies must be installable and must never follow links outside the selected directory.
    const flags = forLibrary ? ['-r', '-q', '-X', '-y'] : ['-r', '-q', '-X']
    await runCapture('zip', [...flags, path, '.', ...exclude], { cwd: directory })
    const { size } = await fsp.stat(path)
    if (size > MAX_ARCHIVE_BYTES) throw invalidArchive('TOO_LARGE', kind === 'skill' ? '技能包超过 2 GiB 上限' : '插件包超过 2 GiB 上限')
    const item = { kind, path, name, [kind]: metadata }
    if (forLibrary) await inspectInstallArchive(item, kind)
    return await use(item, catalogId)
  } finally {
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {})
  }
}

async function shareCatalogPackage(r, kind, want, from) {
  if (r.items.length >= MAX_ITEMS) throw invalidArchive('ROOM_FULL', '房间里的东西太多了')
  return withCatalogPackage(kind, want, async ({ path, ...archive }) => {
    const filesDir = join(r.dir, 'files')
    await fsp.mkdir(filesDir, { recursive: true })
    const id = randomBytes(6).toString('hex')
    const dest = join(filesDir, `${id}-${archive.name}`)
    const hasher = makeHasher(MAX_ARCHIVE_BYTES)
    await pipeline(createReadStream(path), hasher.stream, createWriteStream(dest))
    const item = {
      ...archive, id, dir: 'to-guests', size: hasher.size, sha256: hasher.digest(), at: Date.now(), path: dest, from,
    }
    r.items.push(item)
    return item
  })
}

function shareSkill(r, want, from) {
  return shareCatalogPackage(r, 'skill', want, from)
}

function invalidArchive(code, message) {
  return Object.assign(new Error(message), { code })
}

async function inspectInstallArchive(item, kind) {
  if (!item?.path || !/\.zip$/i.test(item.name)) throw invalidArchive('BAD_ZIP', '请选择 ZIP 安装包')
  const manifestName = kind === 'skill' ? 'SKILL.md' : 'package.json'
  const { manifest, files } = await readArchiveManifest(item.path, manifestName)
  if (kind === 'skill') {
    if (manifest === null) throw invalidArchive('BAD_SKILL', '技能包里没有 SKILL.md')
    const meta = parseSkillMeta(manifest)
    const guessed = item.name.replace(/\.zip$/i, '').replace(/[^A-Za-z0-9._-]/g, '-')
    const candidates = [item.skill?.id, (meta.name || '').replace(/\s+/g, '-'), guessed]
    const id = candidates.find((value) => value && SKILL_ID_RE.test(value)) || 'skill'
    return { id, name: meta.name || item.skill?.name || id, description: (meta.description || '').slice(0, 300) }
  }
  let pkg
  try { pkg = JSON.parse(manifest) } catch { /* invalid manifest */ }
  const patch = pkg?.dsh?.bundle?.patch
  if (typeof pkg?.name !== 'string' || !PLUGIN_NAME_RE.test(pkg.name) ||
    typeof patch !== 'string' || !files.has(patch.replace(/^\.\//, ''))) {
    throw invalidArchive('BAD_PLUGIN', '插件包缺少合法的包名或 DSH 挂载文件')
  }
  return {
    name: pkg.name,
    version: typeof pkg.version === 'string' ? pkg.version.slice(0, 128) : '',
    description: typeof pkg.description === 'string' ? pkg.description.slice(0, 300) : '',
  }
}

async function withExpandedArchive(item, kind, run) {
  const tmp = join(ROOT, 'tmp')
  await fsp.mkdir(tmp, { recursive: true, mode: 0o700 })
  const work = await fsp.mkdtemp(join(tmp, 'install-'))
  try {
    const archive = join(work, 'source.zip')
    const expanded = join(work, 'expanded')
    await fsp.copyFile(item.path, archive)
    if (item.sha256 && await archiveDigest(archive) !== item.sha256) throw shareError('file-changed', 409)
    const info = await inspectInstallArchive({ ...item, path: archive }, kind)
    await unpackArchive(archive, expanded)
    return await run(info, expanded)
  } finally {
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {})
  }
}

async function copyNewInstall(expanded, target, name) {
  await fsp.mkdir(dirname(target), { recursive: true, mode: 0o700 })
  try {
    await fsp.mkdir(target, { mode: 0o700 })
  } catch (error) {
    if (error.code === 'EEXIST') throw invalidArchive('ALREADY_THERE', `本机已经有同名项目：${name}`)
    throw error
  }
  try {
    await fsp.cp(expanded, target, { recursive: true, force: false })
  } catch (error) {
    await fsp.rm(target, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

async function installSkill(item) {
  if (!item?.path) throw invalidArchive('NOT_SKILL', '这不是一个技能包')
  return withExpandedArchive(item, 'skill', async ({ id, name }, expanded) => {
    const target = join(DSH_DIR, 'skills', id)
    await copyNewInstall(expanded, target, name)
    try {
      await skillsService?.invalidateCache?.()
    } catch {
      // The skill is already installed and will be found when the catalog reloads.
    }
    return { ok: true, id, title: name, installedTo: target }
  })
}

/* ------------------------------------------------------------------ */
/* plugin packs: hand a set of plugins to the person next to you       */
/* ------------------------------------------------------------------ */

const PLUGIN_CODE_PREFIX = 'NSP1-'
const MAX_PLUGIN_CODE_CHARS = 80_000
const MAX_PLUGIN_ENTRIES = 120
const PLUGIN_NAME_RE = /^(?:@[A-Za-z0-9!~*'()._-]+\/)?[A-Za-z0-9!~*'()._-]+$/
const GITHUB_SPEC_RE = /^github:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:#[^\s]+)?$/
const LOCAL_SPEC_RE = /^(?:link:|file:|portal:|workspace:|https?:\/\/|git(?:\+https?)?:\/\/|git@|ssh:\/\/|\.{1,2}[\\/]|[A-Za-z]:[\\/])/i

let pluginService = null
/** 保留了宿主 ctx：插件包的导出/装回走 pluginManager，需要在 handler 里拿服务。 */
let hostCtx = null

function getPluginManager(ctx) {
  if (pluginService) return pluginService
  let service
  try {
    service = typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined
  } catch {
    service = undefined
  }
  if (service && typeof service.listBundles === 'function') pluginService = service
  return pluginService || null
}

/** 一个包能不能被"别人照着装上"：必须是 npm 名或 github: spec。 */
function portableSpec(entry) {
  const name = String((entry && entry.name) || '').trim()
  if (!name) return null
  const version = String((entry && entry.version) || '').trim()
  if (GITHUB_SPEC_RE.test(name)) return version ? name : name
  if (!PLUGIN_NAME_RE.test(name)) return null
  return version && !/\s/.test(version) ? `${name}@${version}` : name
}

function pluginEntry(rawName, rawVersion, enabled) {
  const name = String(rawName || '').trim()
  if (name.length > 200) return null
  const isGithub = GITHUB_SPEC_RE.test(name)
  if (!isGithub && !PLUGIN_NAME_RE.test(name)) return null
  const version = String(rawVersion || '').trim()
  if (version && (version.length > 128 || /[\s"'\\]/.test(version))) return null
  return { name, version: version || '', enabled: enabled !== false }
}

function bundleLabel(value, language) {
  if (typeof value === 'string') return value.trim()
  if (!value || typeof value !== 'object') return ''
  const locale = language.toLowerCase()
  const base = locale.split('-')[0]
  const labels = Object.entries(value)
  for (const candidate of new Set([locale, base, 'en'])) {
    const label = labels.find(([key, text]) => key.toLowerCase() === candidate && typeof text === 'string' && text.trim())
    if (label) return label[1].trim()
  }
  return ''
}

/** 本机已装、且别人能照着装的插件。 */
async function pluginHasUi(name) {
  const profiles = await fsp.readdir(join(DSH_DIR, 'profiles')).catch(() => [])
  for (const profile of profiles) {
    const file = join(DSH_DIR, 'profiles', profile, 'node_modules', name, 'package.json')
    try {
      const data = JSON.parse(await fsp.readFile(file, 'utf8'))
      if (data?.dsh?.client) return true
    } catch {
      /* 该 profile 没装这个插件 */
    }
  }
  return false
}

async function collectPlugins(ctx, language = 'en') {
  const manager = getPluginManager(ctx)
  if (!manager) return { available: false, entries: [], skipped: [], installed: [] }
  let bundles = []
  try {
    bundles = await manager.listBundles()
  } catch {
    return { available: false, entries: [], skipped: [], installed: [] }
  }
  const entries = []
  const skipped = []
  const installed = []
  for (const b of bundles) {
    const name = String((b && b.name) || '')
    if (!name) continue
    if (b.installed !== true) continue
    const target = b.installTarget && typeof b.installTarget === 'object' ? b.installTarget : {}
    const spec = String(target.spec || b.source || '')
    const version = String(target.version || b.version || '')
    const title = bundleLabel(b.meta?.title, language) || name
    const portable = Boolean(spec) && !LOCAL_SPEC_RE.test(spec) && b.removable !== false
    const entry = portable ? pluginEntry(spec.startsWith('github:') ? spec : name, version, b.enabled !== false) : null
    installed.push({
      name,
      version,
      enabled: b.enabled !== false,
      title,
      description: (bundleLabel(b.meta?.description, language) || bundleLabel(b.description, language)).slice(0, 160),
      ui: await pluginHasUi(name),
      portable: Boolean(portable && entry),
    })
    if (!spec || LOCAL_SPEC_RE.test(spec)) {
      skipped.push({ name, reason: 'not-portable' })
      continue
    }
    if (!entry) {
      skipped.push({ name, reason: 'bad-name' })
      continue
    }
    entries.push({
      name: entry.name,
      version: entry.version,
      enabled: entry.enabled,
      title,
      description: (bundleLabel(b.meta?.description, language) || bundleLabel(b.description, language)).slice(0, 160),
      ui: await pluginHasUi(name),
    })
  }
  entries.sort((a, b) => a.name.localeCompare(b.name))
  installed.sort((a, b) => a.name.localeCompare(b.name))
  return { available: true, entries, skipped, installed }
}

function encodePluginCode(entries) {
  const payload = {
    v: 1,
    at: Date.now(),
    items: entries.slice(0, MAX_PLUGIN_ENTRIES).map((e) => ({
      n: e.name,
      v: e.version || '',
      e: e.enabled !== false ? 1 : 0,
    })),
  }
  const body = deflateRawSync(Buffer.from(JSON.stringify(payload), 'utf8'), { level: 9 })
  return PLUGIN_CODE_PREFIX + body.toString('base64url')
}

function decodePluginCode(raw) {
  const fail = (message) => {
    const err = new Error(message)
    err.code = 'BAD_CODE'
    return err
  }
  let text = String(raw || '').replace(/\s+/g, '')
  if (!text) throw fail('插件码是空的')
  if (text.length > MAX_PLUGIN_CODE_CHARS) throw fail('插件码太长了')
  if (text.startsWith(PLUGIN_CODE_PREFIX)) text = text.slice(PLUGIN_CODE_PREFIX.length)
  let json
  try {
    json = inflateRawSync(Buffer.from(text, 'base64url'), { maxOutputLength: 192 * 1024 }).toString('utf8')
  } catch {
    throw fail('这串码读不出来，可能复制的时候少了几位')
  }
  let payload
  try {
    payload = JSON.parse(json)
  } catch {
    throw fail('这串码的内容坏了')
  }
  const items = Array.isArray(payload?.items) ? payload.items : []
  if (items.length > MAX_PLUGIN_ENTRIES) throw fail('插件包里的插件太多了')
  const entries = []
  const seen = new Set()
  for (const it of items) {
    const entry = pluginEntry(it && (it.n || it.name), it && (it.v || it.version), !(it && it.e === 0))
    if (!entry || seen.has(entry.name)) continue
    seen.add(entry.name)
    entries.push(entry)
  }
  if (!entries.length) throw fail('这串码里没有可装的插件')
  return { entries, at: Number(payload && payload.at) || 0 }
}

/** 码里的插件 vs 本机已装的：能装什么、跳过什么。 */
async function previewPlugins(ctx, entries, wanted, { requireManager = false } = {}) {
  const manager = getPluginManager(ctx)
  if (requireManager && !manager) throw shareError('plugin-manager-unavailable', 503)
  const installed = new Map()
  if (manager) {
    try {
      for (const b of await manager.listBundles()) {
        if (b && b.name) installed.set(String(b.name), b)
      }
    } catch {
      if (requireManager) throw shareError('plugin-manager-unavailable', 503)
    }
  }
  const want = Array.isArray(wanted) && wanted.length ? new Set(wanted.map(String)) : null
  const rows = []
  for (const e of entries) {
    if (want && !want.has(e.name)) continue
    const have = installed.get(e.name)
    if (!have || have.installed !== true) {
      rows.push({
        name: e.name,
        version: e.version,
        spec: portableSpec(e),
        action: 'install',
        note: e.version ? '装上 ' + e.version : '装上最新版',
      })
      continue
    }
    const haveVersion = String(have.version || '')
    if (e.version && haveVersion && e.version !== haveVersion) {
      rows.push({
        name: e.name,
        version: e.version,
        spec: portableSpec(e),
        action: 'manual-update',
        note: '本机是 ' + haveVersion + '，码里是 ' + e.version + '（DSH 装包装不了更新，先在插件页升级）',
      })
      continue
    }
    if (e.enabled && have.enabled === false) {
      rows.push({
        name: e.name,
        version: e.version,
        spec: portableSpec(e),
        action: 'enable',
        note: '已装但被停用了，可以重新启用',
      })
      continue
    }
    rows.push({ name: e.name, version: e.version, spec: portableSpec(e), action: 'skip', note: '本机已经有了' })
  }
  return rows
}

/** 按预览结果逐个装；一个失败就停，返回每一步的结果。 */
async function applyPlugins(ctx, rows, { enableOnly = false } = {}) {
  const manager = getPluginManager(ctx)
  if (!manager) {
    const err = new Error('这台机器的 DSH 没有插件管理服务')
    err.code = 'NO_MANAGER'
    throw err
  }
  const done = []
  for (const row of rows) {
    if (row.action !== 'install' && row.action !== 'enable') continue
    if (enableOnly && row.action !== 'enable') continue
    try {
      const result = row.action === 'enable'
        ? await manager.setBundleEnabled(row.name, true)
        : await manager.installBundle(row.spec || row.name, { enabled: true })
      const application = result?.application || 'failed'
      const ok = ['applied', 'restart-required'].includes(application)
      done.push({ name: row.name, ok, action: row.action, application, error: errText(result?.error) })
      if (!ok) break
    } catch (err) {
      done.push({
        name: row.name,
        ok: false,
        action: row.action,
        application: 'failed',
        error: errText(err),
      })
      break
    }
  }
  const restart = done.some((d) => d.application === 'restart-required')
  return { done, restart }
}

/* ------------------------------------------------------------------ */
/* local plugins: hand over a plugin installed from a folder           */
/* ------------------------------------------------------------------ */

/** `link:` / `file:` / `portal:` spec → 绝对目录。 */
function localPluginDir(spec) {
  let raw = String(spec || '').trim()
  raw = raw.replace(/^(?:link:|file:|portal:)/i, '')
  if (!raw) return ''
  if (raw.startsWith('~/')) raw = join(homedir(), raw.slice(2))
  if (!isAbsolute(raw)) return ''
  return resolve(raw)
}

/** 本机以目录方式安装的插件（整包可以递给别人）。 */
async function localBundles(ctx) {
  const manager = getPluginManager(ctx)
  if (!manager) return { available: false, entries: [] }
  let bundles = []
  try {
    bundles = await manager.listBundles()
  } catch {
    return { available: false, entries: [] }
  }
  const entries = []
  for (const b of bundles) {
    if (!b || b.installed !== true || b.removable === false) continue
    const target = b.installTarget && typeof b.installTarget === 'object' ? b.installTarget : {}
    const dir = localPluginDir(target.spec || b.source || '')
    if (!dir) continue
    let pkg = {}
    try {
      pkg = JSON.parse(await fsp.readFile(join(dir, 'package.json'), 'utf8'))
    } catch {
      continue
    }
    if (!pkg || !pkg.name) continue
    const st = await skillStats(dir)
    entries.push({
      name: String(pkg.name),
      version: String(pkg.version || ''),
      title: String(pkg.description || pkg.name).slice(0, 120),
      description: String(pkg.description || '').slice(0, 200),
      dir,
      files: st.files,
      bytes: st.bytes,
    })
  }
  entries.sort((a, b) => a.name.localeCompare(b.name))
  return { available: true, entries }
}

function shareLocalPlugin(r, want, from) {
  return shareCatalogPackage(r, 'plugin', want, from)
}

function withLibraryCatalogArchive(kind, name, save) {
  return withCatalogPackage(kind, name, (archive, catalogId) => {
    const metadata = archive[kind]
    return save({
      kind, title: metadata.name, text: metadata.description || '',
      files: [{ path: archive.path, name: archive.name }],
    }, catalogId)
  }, true)
}

async function installLocalPlugin(item) {
  if (!item?.path) throw invalidArchive('NOT_PLUGIN', '这不是一个插件包')
  const manager = getPluginManager(hostCtx)
  if (typeof manager?.installBundle !== 'function') throw invalidArchive('NO_MANAGER', '这台机器的 DSH 没有插件管理服务')
  return withExpandedArchive(item, 'plugin', async (info, expanded) => {
    const id = safeName(info.name.replace(/^@/, '').replace('/', '__'))
    const target = join(ROOT, 'plugins', id)
    await copyNewInstall(expanded, target, info.name)
    let result
    try {
      result = await manager.installBundle(target, { enabled: true })
    } catch (error) {
      await fsp.rm(target, { recursive: true, force: true }).catch(() => {})
      throw error
    }
    const ok = ['applied', 'restart-required'].includes(result?.application)
    if (!ok && result?.changed !== true) await fsp.rm(target, { recursive: true, force: true }).catch(() => {})
    return {
      ok, name: info.name, version: info.version, installedTo: target,
      application: result?.application || 'failed', error: errText(result?.error),
    }
  })
}

function qrDataUrl(text) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const svg = qr.createSvgTag({ cellSize: 6, margin: 3, scalable: true })
  return 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64')
}

function describeLibraryShare(snapshot) {
  return [
    snapshot.entries.length ? `${snapshot.entries.length} 份资料` : '',
    snapshot.messages.length ? `${snapshot.messages.length} 条会话消息` : '',
  ].filter(Boolean).join(' · ')
}

async function publishLibraryShare(selected, { id, at, snapshot, attachments }, record) {
  function checkRoom() {
    if (room !== selected) throw shareError('room-changed', 409)
    if (selected.items.length >= MAX_ITEMS) throw shareError('room-full', 507)
  }
  checkRoom()
  const item = {
    id, at, kind: 'library-share', name: snapshot.title, from: selected.hostName, dir: 'to-guests',
    shared: snapshot, attachments,
  }
  if (record) {
    await record((commit) => {
      checkRoom()
      commit()
      selected.items.push(item)
    })
  } else {
    selected.items.push(item)
  }
  return publicItem(item)
}

async function withLibraryUpload(req, name, save) {
  await fsp.mkdir(ROOT, { recursive: true, mode: 0o700 })
  const dir = await fsp.mkdtemp(join(ROOT, 'library-upload-'))
  try {
    await fsp.mkdir(join(dir, 'files'), { mode: 0o700 })
    const attachment = await receiveFile({ dir, items: [] }, req, {
      name, isAvailable: () => !req.aborted,
    })
    return await save({ name: attachment.name, path: attachment.path })
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
}

/* ------------------------------------------------------------------ */
/* guest server                                                        */
/* ------------------------------------------------------------------ */

async function guestHtml() {
  if (!guestHtmlCache) guestHtmlCache = await fsp.readFile(join(HERE, 'guest.html'), 'utf8')
  return guestHtmlCache
}

function sendClosedPage(res) {
  const html =
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>房间已关闭</title><style>body{font:16px/1.6 -apple-system,system-ui,sans-serif;background:#faf8f4;color:#2a2724;' +
    'display:grid;place-items:center;height:100vh;margin:0}div{text-align:center;padding:24px}h1{font-size:20px;margin:0 0 8px}' +
    'p{color:#7a736c;margin:0}</style><div><h1>这个房间已经关了</h1><p>让主持人重新开一间，再扫一次新的二维码。</p></div>'
  sendHtml(res, html)
}

function sendGuestClosed(res) {
  sendJson(res, 410, { ok: false, error: 'closed', message: '房间已关闭' })
}

async function stopModelChat(r) {
  const share = r.modelChat
  if (!share) return
  r.modelChat = null
  clearTimeout(share.timer)
  share.controller.abort()
  share.key = ''
  await modelChat.revoke(share)
}

async function handleRemoteModel(r, req, res, url) {
  const path = url.pathname.slice(INVITE_PATH.length)
  const share = r.modelChat
  const publicHost = r.relay?.state === 'up' && r.relay.url?.startsWith('https://') ? new URL(r.relay.url).host : ''
  // The HTTPS tunnel connects to the room on IPv4 loopback. A LAN client
  // cannot turn its plain HTTP socket into a remote invite by setting Host.
  if (room !== r || !publicHost || req.headers.host !== publicHost || req.socket.localAddress !== '127.0.0.1' ||
      req.socket.remoteAddress !== '127.0.0.1') {
    return sendJson(res, 410, { error: { message: 'model-invite-ended' } })
  }
  if (path === '' && req.method === 'GET') {
    if (!inviteHtmlCache) inviteHtmlCache = await fsp.readFile(join(HERE, 'guest-model.html'), 'utf8')
    return sendHtml(res, inviteHtmlCache)
  }
  if (path === '/v1/status' && req.method === 'GET') {
    if (!share?.claim || req.headers.authorization !== `Bearer ${share.claim.key}`) {
      return sendJson(res, 401, { error: { message: 'model-invite-ended' } })
    }
    try {
      const status = await modelChat.refresh(share)
      return sendJson(res, 200, { remaining: status.remaining })
    } catch (error) {
      if (error.code === 'chat-quota-used') return sendJson(res, 402, { remaining: 0 })
      if (['chat-ended', 'magpie-key-ended', 'caileme-token-rejected', 'caileme-model-denied'].includes(error.code)) {
        return sendJson(res, 410, { error: { message: 'model-invite-ended' } })
      }
      return sendJson(res, error.status || 502, { error: { message: 'model-invite-unreachable' } })
    }
  }
  if (req.method !== 'POST' || !['/claim', '/v1/chat/completions'].includes(path)) {
    return sendJson(res, 404, { error: { message: 'not-found' } })
  }
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    return sendJson(res, 415, { error: { message: 'json-required' } })
  }
  const claim = path === '/claim'
  if (!claim && (!share?.claim || req.headers.authorization !== `Bearer ${share.claim.key}`)) {
    return sendJson(res, 401, { error: { message: 'model-invite-ended' } })
  }
  const disconnect = new AbortController()
  const onClose = () => disconnect.abort()
  res.once('close', onClose)
  try {
    let input
    try { input = await readJsonBody(req, claim ? 4096 : 2 * 1024 * 1024) } catch {
      return sendJson(res, 400, { error: { message: 'bad-request' } })
    }
    if (room !== r || r.modelChat !== share || r.relay?.state !== 'up' || new URL(r.relay.url).host !== publicHost) {
      return sendJson(res, 410, { error: { message: 'model-invite-ended' } })
    }
    if (claim) return sendJson(res, 200, claimModelInvite(share, input?.ticket, input?.claimant))
    await modelChat.relay(share, input, disconnect.signal, async ({ body, contentType }, signal) => {
      const type = contentType?.split(';', 1)[0]
      if (!body || !['text/event-stream', 'application/json'].includes(type)) {
        body?.destroy()
        throw shareError('chat-upstream-format', 502)
      }
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      await pipeline(body, res, { signal })
    })
  } catch (error) {
    if (res.headersSent) res.destroy()
    else sendJson(res, error.status || 502, { error: { message: error.status ? error.code : 'model-invite-unreachable' } })
  } finally {
    res.off('close', onClose)
  }
}

async function handleGuestChat(r, req, res, seg) {
  const action = seg[1]
  const localAddress = req.socket.localAddress?.replace(/^::ffff:/, '')
  const local = r.urls.some(({ url, ip, local, iface }) => !local && !['relay', 'tunnel'].includes(iface) &&
    ip === localAddress && new URL(url).host === req.headers.host)
  if (!local || !isPrivateAddress(req.socket.remoteAddress)) {
    if (seg.length === 1 && req.method === 'GET') {
      return sendHtml(res, '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><title>邻座聊天</title>' +
        '<h1>请连接房主所在的 Wi‑Fi</h1><p>连接后，重新扫描房主的聊天二维码。</p></html>')
    }
    return sendJson(res, 403, { ok: false, error: 'chat-local-only' })
  }
  if (seg.length === 1 && req.method === 'GET') {
    if (!chatHtmlCache) chatHtmlCache = await fsp.readFile(join(HERE, 'guest-chat.html'), 'utf8')
    return sendHtml(res, chatHtmlCache)
  }
  if (seg.length !== 2 || !['state', 'send'].includes(action)) return sendJson(res, 404, { ok: false, error: 'not-found' })
  if (room !== r || r.expiresAt <= Date.now()) return sendGuestClosed(res)
  const share = r.modelChat
  if (!share || req.headers['x-nextseat-chat'] !== share.ticket) return sendJson(res, 410, { ok: false, error: 'chat-ended' })
  try {
    if (action === 'state' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, serverNow: Date.now(), ...modelChat.status(share) })
    }
    if (action !== 'send' || req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
      return sendJson(res, 415, { ok: false, error: 'json-required' })
    }
    const disconnect = new AbortController()
    const onClose = () => disconnect.abort()
    res.once('close', onClose)
    try {
      let input
      try {
        input = await readJsonBody(req, 128 * 1024)
      } catch {
        return sendJson(res, 400, { ok: false, error: 'chat-invalid-message' })
      }
      if (disconnect.signal.aborted) return
      sendJson(res, 200, { ok: true, ...await modelChat.send(share, input, disconnect.signal) })
    } finally {
      res.off('close', onClose)
    }
  } catch (error) {
    sendJson(res, error.status || 500, { ok: false, error: error.status ? error.code : 'server-error' })
  }
}

async function handleGuest(r, req, res) {
  const u = new URL(req.url || '/', 'http://localhost')
  const seg = u.pathname.split('/').filter(Boolean)

  if (seg[0] === INVITE_PATH.slice(1)) return handleRemoteModel(r, req, res, u)

  const remoteOk = room === r && ['up', 'starting'].includes(r.relay?.state)
  if (!remoteOk && !isPrivateAddress(req.socket.remoteAddress)) {
    sendJson(res, 403, { ok: false, error: '仅限局域网访问' })
    return
  }
  if (u.pathname === '/favicon.ico') {
    res.writeHead(204)
    res.end()
    return
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'content-length': '0' })
    res.end()
    return
  }

  if (seg[0] === 'chat') return handleGuestChat(r, req, res, seg)

  if (req.method === 'GET' && seg[0] === 'r' && seg.length === 2) {
    if (room !== r || seg[1] !== r.code) return sendClosedPage(res)
    const html = await guestHtml()
    if (room !== r) return sendClosedPage(res)
    sendHtml(res, html)
    return
  }

  if (seg[0] === 'api' && seg[1] === 'room') {
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
    res.setHeader('access-control-allow-headers', 'content-type')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
  }
  if (seg[0] !== 'api' || seg[1] !== 'room' || seg.length < 4) {
    sendJson(res, 404, { ok: false, error: 'not-found' })
    return
  }
  if (room !== r || seg[2] !== r.code) return sendGuestClosed(res)
  if (u.searchParams.get('k') !== r.token) {
    sendJson(res, 403, { ok: false, error: 'bad-token' })
    return
  }

  const action = seg[3]

  if (action === 'state' && req.method === 'GET') {
    const gid = u.searchParams.get('g')
    if (gid) touchGuest(r, gid, u.searchParams.get('n'))
    const ps = [...r.participants.values()]
    sendJson(res, 200, {
      ok: true,
      room: {
        code: r.code,
        name: r.name || `邻座 ${r.code}`,
        hostName: r.hostName,
        expiresAt: r.expiresAt,
        serverNow: Date.now(),
        maxFileBytes: MAX_GUEST_FILE_BYTES,
        directUpload: directGuestUpload(r, req),
        participants: ps.length,
        online: ps.filter((p) => Date.now() - p.lastSeen < ONLINE_WINDOW_MS).length,
      },
      items: r.items
        .slice(-MAX_ITEMS)
        .reverse()
        .map(publicItem),
    })
    return
  }

  if (action === 'join' && req.method === 'POST') {
    let body
    try {
      body = await readJsonBody(req, 8 * 1024)
    } catch {
      sendJson(res, 400, { ok: false, error: 'bad-request' })
      return
    }
    if (room !== r) return sendGuestClosed(res)
    const g = touchGuest(r, body.id, body.name)
    sendJson(res, 200, { ok: true, id: g.id, name: g.name })
    return
  }

  if (action === 'upload' && req.method === 'POST') {
    const g = touchGuest(r, u.searchParams.get('g'), u.searchParams.get('n'))
    try {
      const item = await receiveFile(r, req, {
        name: u.searchParams.get('name') || 'file',
        dir: 'to-host',
        from: g.name,
        maxBytes: directGuestUpload(r, req) ? MAX_GUEST_FILE_BYTES : MAX_RELAY_REQUEST_BYTES,
      })
      sendJson(res, 200, { ok: true, item: publicItem(item) })
    } catch (err) {
      const code = err && err.code
      if (room !== r) return sendGuestClosed(res)
      if (code === 'TOO_LARGE') sendJson(res, 413, { ok: false, error: err.message, maxFileBytes: err.maxFileBytes })
      else if (code === 'ROOM_FULL') sendJson(res, 507, { ok: false, error: '房间里的东西太多了' })
      else if (code === 'disk-full' || isDiskFull(err)) sendJson(res, 507, { ok: false, error: '电脑磁盘空间不足' })
      else sendJson(res, 500, { ok: false, error: '上传中断' })
    }
    return
  }

  if (action === 'upload-init' && req.method === 'POST') {
    const g = touchGuest(r, u.searchParams.get('g'), u.searchParams.get('n'))
    let body
    try {
      body = await readJsonBody(req, 8 * 1024)
    } catch {
      sendJson(res, 400, { ok: false, error: 'bad-request' })
      return
    }
    if (room !== r) return sendGuestClosed(res)
    const size = Number(body?.size || 0)
    if (!Number.isSafeInteger(size) || size <= 0) {
      sendJson(res, 400, { ok: false, error: '文件大小不对' })
      return
    }
    if (size > MAX_GUEST_FILE_BYTES) {
      sendJson(res, 413, { ok: false, error: fileTooLarge(MAX_GUEST_FILE_BYTES).message })
      return
    }
    if (r.items.length >= MAX_ITEMS) {
      sendJson(res, 507, { ok: false, error: '房间里的东西太多了' })
      return
    }
    try {
      await checkFreeSpace(r.dir, size)
    } catch (error) {
      if (error.code === 'disk-full') return sendJson(res, 507, { ok: false, error: '电脑磁盘空间不足' })
      throw error
    }
    if (room !== r) return sendGuestClosed(res)
    const now = Date.now()
    for (const [key, up] of r.uploads) {
      if (!up.pending && now - up.at > 30 * 60_000) {
        r.uploads.delete(key)
        void fsp.rm(up.tmp, { force: true }).catch(() => {})
      }
    }
    if (r.uploads.size >= MAX_ITEMS) {
      sendJson(res, 507, { ok: false, error: '上传任务太多了，请稍后再试' })
      return
    }
    const id = randomBytes(8).toString('hex')
    const encoding = body?.encoding === 'base64' ? 'base64' : 'raw'
    const clean = safeName(body.name || 'file')
    const tmp = join(r.dir, 'files', `${id}-${clean}.part`)
    r.uploads.set(id, {
      id,
      encoding,
      name: clean,
      size,
      received: 0,
      chunks: 0,
      hash: createHash('sha256'),
      tmp,
      dir: 'to-host',
      from: g.name,
      at: now,
    })
    sendJson(res, 200, { ok: true, uploadId: id, encoding, chunkSize: encoding === 'base64' ? MAX_JSON_CHUNK_BYTES : CHUNK_BYTES })
    return
  }

  if (action === 'upload-chunk' && req.method === 'POST') {
    const up = r.uploads.get(u.searchParams.get('up') || '')
    if (!up) {
      sendJson(res, 404, { ok: false, error: '这个上传已经过期' })
      return
    }
    if (up.pending || Number(u.searchParams.get('i')) !== up.chunks) {
      sendJson(res, 409, { ok: false, error: '分片顺序不对' })
      return
    }
    if (up.encoding === 'base64' || /^application\/json/i.test(req.headers['content-type'] || '')) {
      let body
      try {
        body = await readJsonBody(req, MAX_JSON_CHUNK_BYTES + 64 * 1024)
      } catch {
        sendJson(res, 400, { ok: false, error: '这一片读不出来' })
        return
      }
      const data = typeof body?.data === 'string' ? body.data : ''
      const buf = data ? Buffer.from(data, 'base64') : null
      if (!buf || !buf.length) {
        sendJson(res, 400, { ok: false, error: '这一片是空的' })
        return
      }
      if (buf.length > CHUNK_BYTES || up.received + buf.length > up.size) {
        sendJson(res, 413, { ok: false, error: '这一片太大' })
        return
      }
      up.pending = true
      try {
        await fsp.appendFile(up.tmp, buf)
      } catch (error) {
        r.uploads.delete(up.id)
        await fsp.rm(up.tmp, { force: true }).catch(() => {})
        if (isDiskFull(error)) return sendJson(res, 507, { ok: false, error: '电脑磁盘空间不足' })
        return sendJson(res, 500, { ok: false, error: '这一片没存上，请重新发送文件' })
      } finally {
        up.pending = false
      }
      up.hash.update(buf)
      up.received += buf.length
      up.chunks += 1
      up.at = Date.now()
      sendJson(res, 200, { ok: true, received: up.received, chunks: up.chunks })
      return
    }
    const declared = Number(req.headers['content-length'] || 0)
    if (declared > CHUNK_BYTES) {
      sendJson(res, 413, { ok: false, error: '分片太大' })
      return
    }
    if (up.received + declared > up.size) {
      sendJson(res, 413, { ok: false, error: '文件比预期大' })
      return
    }
    const limit = Math.min(CHUNK_BYTES, up.size - up.received)
    let received = 0
    const meter = new Transform({
      highWaterMark: FILE_BUFFER_BYTES,
      transform(chunk, _enc, cb) {
        received += chunk.length
        if (received > limit) return cb(shareError('invalid-chunk-size', 413))
        up.hash.update(chunk)
        cb(null, chunk)
      },
    })
    up.pending = true
    try {
      await writeUpload(req, meter, createWriteStream(up.tmp, {
        flags: 'a', mode: 0o600, highWaterMark: FILE_BUFFER_BYTES,
      }), r.transfer.signal)
      if (room !== r) throw shareError('closed', 410)
      if (!received) throw shareError('invalid-chunk-size', 400)
    } catch (error) {
      r.uploads.delete(up.id)
      await fsp.rm(up.tmp, { force: true }).catch(() => {})
      if (room !== r) return sendGuestClosed(res)
      if (isDiskFull(error)) return sendJson(res, 507, { ok: false, error: '电脑磁盘空间不足' })
      return sendJson(res, error.status || 500, { ok: false, error: '这一片没传完，请重新发送文件' })
    } finally {
      up.pending = false
    }
    up.received += received
    up.chunks += 1
    up.at = Date.now()
    sendJson(res, 200, { ok: true, received: up.received, chunks: up.chunks })
    return
  }

  if (action === 'upload-finish' && req.method === 'POST') {
    const id = u.searchParams.get('up') || ''
    const up = r.uploads.get(id)
    if (!up) {
      sendJson(res, 404, { ok: false, error: '这个上传已经过期' })
      return
    }
    if (up.pending) return sendJson(res, 409, { ok: false, error: '文件正在保存' })
    if (up.received !== up.size) {
      sendJson(res, 400, { ok: false, error: '还差 ' + (up.size - up.received) + ' 字节没传完' })
      return
    }
    const finalPath = join(r.dir, 'files', `${id}-${up.name}`)
    up.pending = true
    try {
      await fsp.rename(up.tmp, finalPath)
    } catch (error) {
      up.pending = false
      if (room !== r) return sendGuestClosed(res)
      if (isDiskFull(error)) return sendJson(res, 507, { ok: false, error: '电脑磁盘空间不足' })
      sendJson(res, 500, { ok: false, error: '保存失败' })
      return
    }
    r.uploads.delete(id)
    if (room !== r || r.items.length >= MAX_ITEMS) {
      await fsp.rm(finalPath, { force: true }).catch(() => {})
      if (room !== r) return sendGuestClosed(res)
      return sendJson(res, 507, { ok: false, error: '房间里的东西太多了' })
    }
    const item = {
      id,
      kind: 'file',
      dir: up.dir,
      name: up.name,
      size: up.size,
      sha256: up.hash.digest('hex'),
      at: Date.now(),
      path: finalPath,
      from: up.from,
    }
    r.items.push(item)
    sendJson(res, 200, { ok: true, item: publicItem(item) })
    return
  }

  if (action === 'card' && req.method === 'POST') {
    const g = touchGuest(r, u.searchParams.get('g'), u.searchParams.get('n'))
    let body
    try {
      body = await readJsonBody(req, 64 * 1024)
    } catch {
      sendJson(res, 400, { ok: false, error: 'bad-request' })
      return
    }
    if (room !== r) return sendGuestClosed(res)
    try {
      const item = addCard(r, body, { dir: 'to-host', from: g.name })
      sendJson(res, 200, { ok: true, item: publicItem(item) })
    } catch (err) {
      if (err && err.code === 'EMPTY_CARD') sendJson(res, 400, { ok: false, error: '卡片内容是空的' })
      else sendJson(res, 507, { ok: false, error: '房间里的东西太多了' })
    }
    return
  }

  if (action === 'note' && req.method === 'POST') {
    const g = touchGuest(r, u.searchParams.get('g'), u.searchParams.get('n'))
    let body
    try {
      body = await readJsonBody(req, 16 * 1024)
    } catch {
      sendJson(res, 400, { ok: false, error: 'bad-request' })
      return
    }
    if (room !== r) return sendGuestClosed(res)
    try {
      const item = addNote(r, body?.text, g.name)
      sendJson(res, 200, { ok: true, item: publicItem(item) })
    } catch (err) {
      if (err && err.code === 'EMPTY_NOTE') sendJson(res, 400, { ok: false, error: '说点什么吧' })
      else sendJson(res, 507, { ok: false, error: '房间里的东西太多了' })
    }
    return
  }

  if (action === 'item' && req.method === 'GET' && seg[4]) {
    const item = r.items.find((i) => i.id === seg[4])
    if (!item) {
      sendJson(res, 404, { ok: false, error: 'not-found' })
      return
    }
    sendJson(res, 200, {
      ok: true,
      item: publicItem(item),
      card: item.card || null,
      text: item.kind === 'note' ? item.text : null,
      shared: item.shared,
    })
    return
  }

  if (action === 'download' && (req.method === 'GET' || req.method === 'HEAD') && seg[4]) {
    const item = r.items.find((i) => i.id === seg[4])
    const attachment = itemAttachment(item, u.searchParams.get('fileId'))
    if (!attachment) return sendJson(res, 404, { ok: false, error: 'not-found' })
    return streamFile(req, res, attachment.path, attachment.name, { signal: r.transfer.signal })
  }

  sendJson(res, 404, { ok: false, error: 'not-found' })
}

function itemAttachment(item, fileId) {
  if (item?.kind === 'library-share') return item.attachments.get(fileId)
  if (item?.path && ['file', 'skill', 'plugin'].includes(item.kind)) return item
  return null
}

const INLINE_LIBRARY_TYPES = new Map([
  ['pdf', 'application/pdf'], ['png', 'image/png'], ['jpeg', 'image/jpeg'],
  ['jpg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp'],
])

function downloadRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value || '')
  if (!match || (!match[1] && !match[2])) return null
  const [, first, last] = match
  const start = first ? Number(first) : Math.max(0, size - Number(last))
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) return false
  return { start, end }
}

async function streamFile(req, res, path, name, { inline = false, signal } = {}) {
  let input, stat
  try {
    input = await fsp.open(path, 'r')
    stat = await input.stat()
    if (!stat.isFile()) throw new Error('not a file')
  } catch {
    await input?.close()
    return sendJson(res, 404, { ok: false, error: 'missing-file' })
  }
  try {
    if (res.headersSent || res.destroyed) return
    if (signal?.aborted) return sendGuestClosed(res)
    const extension = /\.([a-z]+)$/i.exec(name || '')?.[1].toLowerCase()
    const type = inline && INLINE_LIBRARY_TYPES.get(extension)
    const filename = encodeURIComponent(String(name || 'file').toWellFormed())
    const revision = createHash('sha256').update(`${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`).digest('hex')
    const etag = `"${revision}"`
    const ifRange = req.headers['if-range']
    const range = !ifRange || ifRange === etag ? downloadRange(req.headers.range, stat.size) : null
    const headers = { 'accept-ranges': 'bytes', 'cache-control': 'no-store, no-transform', etag }
    if (range === false) {
      res.writeHead(416, { ...headers, 'content-range': `bytes */${stat.size}`, 'content-length': 0 }).end()
      return
    }
    res.writeHead(range ? 206 : 200, {
      ...headers,
      'content-type': type || 'application/octet-stream',
      'content-length': range ? range.end - range.start + 1 : stat.size,
      'content-disposition': `${type ? 'inline' : 'attachment'}; filename="download"; filename*=UTF-8''${filename}`,
      'x-content-type-options': 'nosniff',
      ...(range ? { 'content-range': `bytes ${range.start}-${range.end}/${stat.size}` } : {}),
      ...(type ? { 'content-security-policy': "sandbox; default-src 'none'" } : {}),
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    await pipeline(input.createReadStream({ highWaterMark: FILE_BUFFER_BYTES, ...range }), res, { signal })
  } finally {
    await input.close()
  }
}

/* ------------------------------------------------------------------ */
/* host routes (harness web server, same origin as the panel)          */
/* ------------------------------------------------------------------ */

function hostHeaderOk(req) {
  return req.headers['x-dsh-nearby'] === '1'
}

function hostRejection(ctx, req, res, peer, required = false) {
  // DSH passes the authenticated peer to required routes. Older hosts leave
  // this argument unset, so they still need the connection service check.
  if (peer) return false
  let rejection
  try {
    const connection = ctx.get?.('connection')
    if (typeof connection?.admit === 'function') {
      const admission = connection.admit(req)
      rejection = admission?.peer ? undefined : (admission?.rejection ?? 403)
    } else if (typeof connection?.requestRejection === 'function') {
      rejection = connection.requestRejection(req)
    } else if (required) {
      rejection = 503
    }
  } catch {
    rejection = 503
  }
  if (rejection === undefined) return false
  res.statusCode = rejection
  res.end()
  return true
}

function currentHostRoom(res, roomId) {
  if (roomId !== undefined && (!room || roomId !== room.id)) {
    sendJson(res, 409, { ok: false, error: 'room-changed' })
    return null
  }
  if (!room) sendJson(res, 409, { ok: false, error: 'no-room' })
  return room
}

async function hostState(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  sendJson(res, 200, {
    ok: true,
    room: roomSnapshot(),
    defaultHostName: defaultHostName(),
    root: ROOT,
    maxFileBytes: null,
  })
}

function modelChatInvite(r) {
  if (!r.modelChat || r.modelChat.expiresAt <= Date.now()) return null
  const { url, qr, invite } = r.modelChat
  return { ...modelChat.status(r.modelChat), serverNow: Date.now(), url, qr, remote: Boolean(invite) }
}

async function hostModelChatState(req, res) {
  const roomId = new URL(req.url, 'http://localhost').searchParams.get('roomId')
  const r = currentHostRoom(res, roomId)
  if (r) sendJson(res, 200, { ok: true, share: modelChatInvite(r) })
}

async function hostMagpieModels(req, res) {
  const roomId = new URL(req.url, 'http://localhost').searchParams.get('roomId')
  const r = currentHostRoom(res, roomId)
  if (r) sendJson(res, 200, { ok: true, models: await modelChat.models(r.transfer.signal) })
}

async function hostCailemeLoginState(req, res) {
  const roomId = new URL(req.url, 'http://localhost').searchParams.get('roomId')
  const r = currentHostRoom(res, roomId)
  if (r) sendJson(res, 200, { ok: true, login: cailemeLoginView(r) })
}

async function hostCailemeLogin(req, res) {
  const { roomId, budget, restart } = await readMobileBody(req, 4096)
  const r = currentHostRoom(res, roomId ?? null)
  if (!r) return
  await startCailemeLogin(r, budget, { restart: restart === true })
  if (room !== r) throw shareError('room-changed', 409)
  sendJson(res, 200, { ok: true, login: cailemeLoginView(r) })
}

async function hostOpenModelChat(req, res) {
  const { roomId, source, key, model, tokens, minutes, remote } = await readMobileBody(req, 4096)
  const r = currentHostRoom(res, roomId ?? null)
  if (!r) return
  const local = r.urls.find(({ iface, local }) => !local && !['relay', 'tunnel'].includes(iface))
  if (!remote && !local) throw shareError('chat-no-lan', 409)
  if (r.chatPreparing || modelChatInvite(r)) throw shareError('chat-already-open', 409)
  r.chatPreparing = true
  let share
  try {
    await stopModelChat(r).catch(() => {})
    let origin
    if (remote) {
      if ((!r.relay || ['idle', 'failed', 'closed'].includes(r.relay.state)) && relayConfig().kind !== 'ssh') await startRelay(r)
      if (room !== r) throw shareError('room-changed', 409)
      try {
        if (r.relay?.state !== 'up') throw Error()
        origin = inviteAddress(r.relay.url, true)
      } catch { throw shareError('model-invite-no-https', 409) }
    }
    const authorizedKey = (source === 'caileme' && r.cailemeLogin?.status === 'ready') ? r.cailemeLogin.key : undefined
    share = await modelChat.create({ source, key: authorizedKey ?? key, model, tokens, minutes, roomExpiresAt: r.expiresAt, signal: r.transfer.signal })
    if (room !== r) throw shareError('room-changed', 409)
    modelChat.status(share)
    const url = remote ? new URL(INVITE_PATH, origin) : new URL('/chat', local.url)
    if (remote) {
      if (r.relay?.state !== 'up' || r.relay.url !== url.origin) throw shareError('model-invite-no-https', 409)
      share.invite = randomBytes(24).toString('hex')
    }
    url.hash = share.invite || share.ticket
    share.url = url.toString()
    share.qr = qrDataUrl(share.url)
    r.modelChat = share
    share.timer = setTimeout(() => void stopModelChat(r).catch(() => {}), share.expiresAt - Date.now())
    share.timer.unref?.()
    sendJson(res, 200, { ok: true, share: modelChatInvite(r) })
  } catch (error) {
    if (share && r.modelChat !== share) await modelChat.revoke(share).catch(() => {})
    throw error
  } finally {
    r.chatPreparing = false
  }
}

async function hostStopModelChat(req, res) {
  const { roomId } = await readMobileBody(req, 4096)
  const r = currentHostRoom(res, roomId ?? null)
  if (!r) return
  if (r.chatPreparing) throw shareError('chat-busy', 409)
  let revokeFailed = false
  try { await stopModelChat(r) } catch { revokeFailed = true }
  sendJson(res, 200, { ok: true, revokeFailed })
}

async function hostQr(req, res, mobile = false) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  const query = new URL(req.url, 'http://localhost').searchParams
  if (mobile && (query.has('hostId') || query.has('roomId'))) {
    resolveMobileTarget({ hostId: query.get('hostId'), scope: 'room', roomId: query.get('roomId') })
  } else if (!mobile && query.has('roomId') && !currentHostRoom(res, query.get('roomId'))) {
    return
  }
  if (!room) {
    sendJson(res, 404, { ok: false, error: 'no-room' })
    return
  }
  if (!room.qrCache) {
    try {
      room.qrCache = qrDataUrl(room.joinUrl)
    } catch {
      sendJson(res, 500, { ok: false, error: 'qr-failed' })
      return
    }
  }
  sendJson(res, 200, { ok: true, code: room.code, dataUrl: room.qrCache })
}

async function hostOpen(req, res, mobile = false) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!mobile && !hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body = {}
  try {
    body = await readJsonBody(req, 8 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  if (mobile && Object.hasOwn(body ?? {}, 'hostId')) {
    requireMobileHost(body.hostId)
    if (room) throw shareError('room-already-open', 409)
  } else if (!mobile && body?.keepExisting === true && room) {
    return sendJson(res, 409, { ok: false, error: 'room-already-open' })
  }
  try {
    await openRoom({ hostName: body.hostName, name: body.name, minutes: body.minutes, relay: body.relay === true })
    sendJson(res, 200, { ok: true, room: roomSnapshot() })
  } catch (err) {
    if (err.code === 'room-opening') return sendJson(res, 409, { ok: false, error: 'room-opening' })
    sendJson(res, 500, {
      ok: false,
      error: 'open-failed',
      detail: errText(err),
    })
  }
}

async function hostRelay(req, res) {
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  sendJson(res, 200, relaySnapshot())
}

async function hostClose(req, res, mobile = false) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!mobile && !hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  if (mobile) {
    const body = await readMobileBody(req, 8192)
    if (Object.hasOwn(body, 'hostId') || Object.hasOwn(body, 'roomId')) {
      resolveMobileTarget({ hostId: body.hostId, scope: 'room', roomId: body.roomId })
    }
  } else {
    let body
    try {
      body = await readJsonBody(req, 8192)
    } catch {
      return sendJson(res, 400, { ok: false, error: 'bad-request' })
    }
    if (body?.roomId !== undefined && !currentHostRoom(res, body.roomId)) return
  }
  await closeRoom('host')
  sendJson(res, 200, { ok: true })
}

async function hostShare(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  const query = new URL(req.url || '/', 'http://127.0.0.1').searchParams
  const selected = currentHostRoom(res, query.get('roomId') ?? undefined)
  if (!selected) return
  const name = query.get('name') || 'file'
  try {
    const item = await receiveFile(selected, req, { name, dir: 'to-guests', from: selected.hostName })
    sendJson(res, 200, { ok: true, item: publicItem(item) })
  } catch (err) {
    const code = err && err.code
    if (code === 'TOO_LARGE') sendJson(res, 413, { ok: false, error: err.message, maxFileBytes: err.maxFileBytes })
    else if (code === 'ROOM_FULL') sendJson(res, 507, { ok: false, error: '房间满了' })
    else if (code === 'ROOM_CLOSED' || room !== selected) sendJson(res, 409, { ok: false, error: 'room-changed' })
    else if (code === 'disk-full' || isDiskFull(err)) sendJson(res, 507, { ok: false, error: 'disk-full' })
    else sendJson(res, 500, { ok: false, error: 'share-failed' })
  }
}

async function hostShareCard(req, res, mobile = false) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!mobile && !hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body
  try {
    body = await readJsonBody(req, 64 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  const selected = currentHostRoom(res, body?.roomId)
  if (!selected) return
  try {
    const item = addCard(
      selected,
      { ...body, author: selected.hostName },
      { dir: 'to-guests', from: selected.hostName },
    )
    sendJson(res, 200, { ok: true, item: publicItem(item) })
  } catch (err) {
    if (err && err.code === 'EMPTY_CARD') sendJson(res, 400, { ok: false, error: '卡片内容是空的' })
    else sendJson(res, 507, { ok: false, error: '房间满了' })
  }
}

async function hostNearby(req, res, mobile = false) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!mobile && !hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  sendJson(res, 200, nearbySnapshot())
}

/* 插件包：导出 / 预览 / 装回 / 放进房间 */

async function hostPlugins(req, res, mobile = false) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!mobile && !hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  try {
    const language = new URL(req.url, 'http://localhost').searchParams.get('language') || (mobile ? 'zh' : 'en')
    const out = await collectPlugins(hostCtx, language)
    sendJson(res, 200, { ok: true, ...out })
  } catch (err) {
    sendJson(res, 500, { ok: false, error: 'list-failed', detail: String(err && err.message) })
  }
}

async function hostSetPluginEnabled(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body = {}
  try {
    body = await readJsonBody(req, 8 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (!name) {
    sendJson(res, 400, { ok: false, error: 'bad-name' })
    return
  }
  const manager = getPluginManager(hostCtx)
  if (!manager || typeof manager.setBundleEnabled !== 'function') {
    sendJson(res, 500, { ok: false, error: 'manager-unavailable' })
    return
  }
  try {
    await manager.setBundleEnabled(name, body?.enabled === true)
    sendJson(res, 200, { ok: true, name, enabled: body?.enabled === true })
  } catch (error) {
    sendJson(res, 500, { ok: false, error: 'toggle-failed', detail: String(error && error.message) })
  }
}

async function hostRestartApp(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  sendJson(res, 200, { ok: true, restarting: true })
  setTimeout(() => {
    try {
      const appName = process.execPath.includes('.app/')
        ? process.execPath.split('.app/')[0].split('/').pop()
        : 'DeepSeek Harness'
      const script = `osascript -e 'tell application "${appName}" to quit' || true; for i in 1 2 3 4 5 6 7 8 9 10; do pgrep -f "${appName}.app" >/dev/null 2>&1 || break; sleep 0.5; done; open -a "${appName}"`
      spawn('bash', ['-c', script], { detached: true, stdio: 'ignore' }).unref()
    } catch {
      /* 重启失败时交给用户手动操作 */
    }
  }, 500)
}

async function hostExportPlugins(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body = {}
  try {
    body = await readJsonBody(req, 32 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  try {
    const all = await collectPlugins(hostCtx)
    const want = Array.isArray(body.names) ? new Set(body.names.map(String)) : null
    const picked = want ? all.entries.filter((e) => want.has(e.name)) : all.entries
    if (!picked.length) {
      sendJson(res, 400, { ok: false, error: '没选插件' })
      return
    }
    const code = encodePluginCode(picked)
    sendJson(res, 200, {
      ok: true,
      code,
      count: picked.length,
      chars: code.length,
      names: picked.map((e) => (e.version ? e.name + '@' + e.version : e.name)),
    })
  } catch (err) {
    sendJson(res, 500, { ok: false, error: 'export-failed', detail: String(err && err.message) })
  }
}

/** 请求体里的插件码：直接给 code，或者给房间里某个插件包条目的 id。 */
function packCodeFromBody(body) {
  if (body && typeof body.code === 'string' && body.code.trim()) return body.code
  if (body && body.id && room) {
    const item = room.items.find((it) => it.id === body.id && it.kind === 'pack')
    if (item && item.pack) return item.pack.code
  }
  return ''
}

async function hostPreviewPlugins(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body = {}
  try {
    body = await readJsonBody(req, 32 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  if (body?.roomId !== undefined && !currentHostRoom(res, body.roomId)) return
  const code = packCodeFromBody(body)
  if (!code) {
    sendJson(res, 400, { ok: false, error: '把插件码粘进来' })
    return
  }
  let parsed
  try {
    parsed = decodePluginCode(code)
  } catch (err) {
    sendJson(res, 400, { ok: false, error: String(err && err.message) })
    return
  }
  try {
    const rows = await previewPlugins(hostCtx, parsed.entries, body.names)
    sendJson(res, 200, {
      ok: true,
      count: parsed.entries.length,
      at: parsed.at,
      names: parsed.entries.map((e) => (e.version ? e.name + '@' + e.version : e.name)),
      rows,
    })
  } catch (err) {
    sendJson(res, 500, { ok: false, error: 'preview-failed', detail: String(err && err.message) })
  }
}

async function hostApplyPlugins(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body = {}
  try {
    body = await readJsonBody(req, 32 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  if (body?.roomId !== undefined && !currentHostRoom(res, body.roomId)) return
  const code = packCodeFromBody(body)
  if (!code) {
    sendJson(res, 400, { ok: false, error: '把插件码粘进来' })
    return
  }
  let parsed
  try {
    parsed = decodePluginCode(code)
  } catch (err) {
    sendJson(res, 400, { ok: false, error: String(err && err.message) })
    return
  }
  try {
    const rows = await previewPlugins(hostCtx, parsed.entries, body.names)
    const out = await applyPlugins(hostCtx, rows, { enableOnly: body.enableOnly === true })
    sendJson(res, 200, { ok: true, ...out })
  } catch (err) {
    if (err && err.code === 'NO_MANAGER') sendJson(res, 501, { ok: false, error: err.message })
    else sendJson(res, 500, { ok: false, error: 'apply-failed', detail: String(err && err.message) })
  }
}

/** 把插件码放进房间：在场的人打开访客页就能看到并装回。 */
async function hostSharePack(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body = {}
  try {
    body = await readJsonBody(req, 96 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  if (typeof body?.code !== 'string' || !body.code.trim()) {
    sendJson(res, 400, { ok: false, error: '插件码是空的' })
    return
  }
  const selected = currentHostRoom(res, body.roomId)
  if (!selected) return
  try {
    const item = addPack(selected, body.code, selected.hostName)
    sendJson(res, 200, { ok: true, item: publicItem(item) })
  } catch (err) {
    const code = err && err.code
    if (code === 'BAD_CODE' || code === 'EMPTY_PACK') sendJson(res, 400, { ok: false, error: err.message })
    else sendJson(res, 507, { ok: false, error: '房间满了' })
  }
}

/* 本地插件：整包放进房间 / 装回本机 */

async function hostLocalPlugins(req, res, mobile = false) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!mobile && !hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  try {
    const out = await localBundles(hostCtx)
    if (mobile) out.entries = out.entries.map(({ name, version, title, description, files, bytes }) => ({ name, version, title, description, files, bytes }))
    sendJson(res, 200, { ok: true, ...out })
  } catch (err) {
    sendJson(res, 500, { ok: false, error: 'list-failed', detail: String(err && err.message) })
  }
}

async function hostShareLocalPlugin(req, res, mobile = false) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!mobile && !hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body = {}
  try {
    body = await readJsonBody(req, 16 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  const selected = currentHostRoom(res, body?.roomId)
  if (!selected) return
  try {
    const item = await writeToRoom(selected, (bucket) => shareLocalPlugin(bucket, body.name, selected.hostName))
    sendJson(res, 200, { ok: true, item: publicItem(item) })
  } catch (err) {
    const code = err && err.code
    if (code === 'NO_PLUGIN') sendJson(res, 404, { ok: false, error: err.message })
    else if (code === 'NO_MANAGER') sendJson(res, 501, { ok: false, error: err.message })
    else if (code === 'room-changed') sendJson(res, 409, { ok: false, error: code })
    else if (code === 'ROOM_FULL' || code === 'room-full') sendJson(res, 507, { ok: false, error: '房间里的东西太多了' })
    else if (code === 'TOO_LARGE') sendJson(res, 413, { ok: false, error: err.message })
    else sendJson(res, 500, { ok: false, error: '打包插件时出错了' })
  }
}

async function hostInstallLocalPlugin(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body = {}
  try {
    body = await readJsonBody(req, 16 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  const selected = currentHostRoom(res, body?.roomId)
  if (!selected) return
  const item = selected.items.find(
    (it) => it.id === body?.id && (it.kind === 'plugin' || /\.zip$/i.test(String(it.name || ''))),
  )
  if (!item) {
    sendJson(res, 404, { ok: false, error: '房间里没有这个插件包' })
    return
  }
  try {
    const out = await installLocalPlugin(item)
    sendJson(res, 200, { ok: true, ...out })
  } catch (err) {
    const code = err && err.code
    if (code === 'ALREADY_THERE') sendJson(res, 409, { ok: false, error: err.message })
    else if (code === 'NO_MANAGER') sendJson(res, 501, { ok: false, error: err.message })
    else if (code === 'NOT_PLUGIN' || code === 'BAD_ZIP' || code === 'BAD_PLUGIN') {
      sendJson(res, 400, { ok: false, error: err.message })
    } else sendJson(res, 500, { ok: false, error: errText(err) })
  }
}

/* 分享码：按 4 位房间码在附近找房间 */

async function hostMatchRoom(req, res, mobile = false) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!mobile && !hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  const u = new URL(req.url || '/', 'http://localhost')
  const raw = String(u.searchParams.get('code') || '').trim()
  if (!raw) {
    sendJson(res, 400, { ok: false, error: '分享码是空的' })
    return
  }
  if (/^https?:\/\//i.test(raw)) {
    sendJson(res, 200, { ok: true, found: true, joinUrl: raw, external: true })
    return
  }
  const code = raw.replace(/\s+/g, '').replace(/^#/, '')
  if (!/^\d{4}$/.test(code)) {
    sendJson(res, 400, { ok: false, error: '分享码是 4 位数字' })
    return
  }
  if (room && room.code === code) {
    sendJson(res, 200, {
      ok: true,
      found: true,
      self: true,
      joinUrl: room.joinUrl,
      hostName: room.hostName,
      name: room.name || '',
    })
    return
  }
  const peer = nearbySnapshot().peers.find((p) => p.room && p.room.code === code)
  if (!peer) {
    sendJson(res, 200, { ok: true, found: false })
    return
  }
  sendJson(res, 200, {
    ok: true,
    found: true,
    joinUrl: peer.room.joinUrl,
    hostName: peer.room.hostName || peer.name,
    name: peer.room.name || '',
  })
}

async function hostNote(req, res, mobile = false) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!mobile && !hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body = {}
  try {
    body = await readJsonBody(req, 16 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  const selected = currentHostRoom(res, body?.roomId)
  if (!selected) return
  try {
    const item = addNote(selected, body.text, selected.hostName)
    sendJson(res, 200, { ok: true, item: publicItem(item) })
  } catch (err) {
    if (err && err.code === 'EMPTY_NOTE') sendJson(res, 400, { ok: false, error: '说点什么吧' })
    else sendJson(res, 507, { ok: false, error: '房间满了' })
  }
}

async function hostSkills(req, res, mobile = false) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!mobile && !hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  try {
    const skills = await listSkills()
    sendJson(res, 200, {
      ok: true,
      count: skills.length,
      skills: skills.map((s) => ({
        id: s.id,
        catalogId: s.catalogId,
        name: s.name,
        description: s.description,
        whenToUse: s.whenToUse,
        files: s.files,
        bytes: s.bytes,
      })),
    })
  } catch {
    sendJson(res, 500, { ok: false, error: 'skills-failed' })
  }
}

async function hostShareSkill(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body
  try {
    body = await readJsonBody(req, 16 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  const selected = currentHostRoom(res, body?.roomId)
  if (!selected) return
  try {
    const item = await writeToRoom(selected, (bucket) => shareSkill(bucket, body.name, selected.hostName))
    sendJson(res, 200, { ok: true, item: publicItem(item) })
  } catch (err) {
    const code = err && err.code
    if (code === 'NO_SKILL') sendJson(res, 404, { ok: false, error: err.message })
    else if (code === 'room-changed') sendJson(res, 409, { ok: false, error: code })
    else if (code === 'ROOM_FULL' || code === 'room-full') sendJson(res, 507, { ok: false, error: '房间里的东西太多了' })
    else if (code === 'TOO_LARGE') sendJson(res, 413, { ok: false, error: err.message })
    else sendJson(res, 500, { ok: false, error: '打包技能时出错了' })
  }
}

async function hostInstallSkill(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body
  try {
    body = await readJsonBody(req, 16 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  const selected = currentHostRoom(res, body?.roomId)
  if (!selected) return
  const item = selected.items.find(
    (it) => it.id === body?.id && (it.kind === 'skill' || /\.zip$/i.test(String(it.name || ''))),
  )
  if (!item) {
    sendJson(res, 404, { ok: false, error: '房间里没有这个技能包' })
    return
  }
  try {
    const out = await installSkill(item)
    sendJson(res, 200, { ok: true, ...out })
  } catch (err) {
    const code = err && err.code
    if (code === 'ALREADY_THERE') sendJson(res, 409, { ok: false, error: err.message })
    else if (code === 'BAD_ZIP' || code === 'BAD_SKILL' || code === 'NOT_SKILL')
      sendJson(res, 400, { ok: false, error: err.message })
    else sendJson(res, 500, { ok: false, error: '安装技能时出错了' })
  }
}

async function hostImport(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  if (!hostHeaderOk(req)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' })
    return
  }
  let body = {}
  try {
    body = await readJsonBody(req, 8 * 1024)
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-request' })
    return
  }
  const selected = currentHostRoom(res, body?.roomId)
  if (!selected) return
  const item = selected.items.find((i) => i.id === body?.id)
  if (!item || item.kind !== 'card') {
    sendJson(res, 404, { ok: false, error: 'not-found' })
    return
  }
  try {
    const result = await importCard(item, selected.code)
    sendJson(res, 200, result)
  } catch (err) {
    sendJson(res, 500, {
      ok: false,
      error: 'import-failed',
      detail: errText(err),
    })
  }
}

function findHostRoomItem(req, res) {
  const query = new URL(req.url || '/', 'http://127.0.0.1').searchParams
  const selected = query.has('roomId') ? currentHostRoom(res, query.get('roomId')) : room
  if (res.headersSent) return null
  const item = selected?.items.find((entry) => entry.id === query.get('id'))
  if (!item) sendJson(res, 404, { ok: false, error: 'not-found' })
  return item
}

async function hostItem(req, res) {
  const item = findHostRoomItem(req, res)
  if (item) sendJson(res, 200, { ok: true, item: fullMobileItem(item) })
}

async function hostFile(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
    return
  }
  const item = findHostRoomItem(req, res)
  if (!item) return
  const query = new URL(req.url, 'http://localhost').searchParams
  const attachment = itemAttachment(item, query.get('fileId'))
  if (!attachment) return sendJson(res, 404, { ok: false, error: 'not-found' })
  return streamFile(req, res, attachment.path, attachment.name)
}

/* ------------------------------------------------------------------ */
/* agent tools                                                         */
/* ------------------------------------------------------------------ */

const TOOL_OUTPUT = {
  schema: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
    additionalProperties: false,
  },
  render: (args, value) => [{ type: 'text', text: String((value && value.text) || '') }],
}

function peersText() {
  const snap = nearbySnapshot()
  const list = snap.peers || []
  if (!list.length) return '附近还没有别的邻座。让对方也开着邻座面板，几秒后就会出现。'
  return (
    '附近 ' +
    list.length +
    ' 个邻座：\n' +
    list
      .map((p) => {
        const who = (p.name || p.host || '邻居') + (p.host && p.name !== p.host ? '（' + p.host + '）' : '')
        return p.room
          ? `· ${who} 开着房 ${p.room.code}${p.room.name ? '「' + p.room.name + '」' : ''} → ${p.room.joinUrl}`
          : `· ${who} 还没开房`
      })
      .join('\n')
  )
}

function roomSummaryText(s) {
  const left = Math.max(0, Math.round((s.expiresAt - Date.now()) / 60000))
  const lines = [
    `房间 ${s.code} 开着 · 主持人 ${s.hostName}${s.name ? ' · ' + s.name : ''}`,
    s.joinUrl,
    `${s.onlineCount} 人在线 · ${s.itemCount} 件东西 · 还剩 ${left} 分钟`,
  ]
  return lines.join('\n')
}

function describeItem(it) {
  const who = it.from || '访客'
  if (it.kind === 'note') {
    return `[留言 · ${who}] ${String(it.text || '')
      .replace(/\n/g, ' ')
      .slice(0, 240)}`
  }
  if (it.kind === 'card') {
    const card = it.card || {}
    return `[卡片 · ${who}] ${card.title || '未命名'}\n${String(card.body || '').slice(0, 400)}`
  }
  if (it.kind === 'skill') {
    const sk = it.skill || {}
    return `[技能 · ${who}] ${sk.name || it.name}（${sk.files || 0} 个文件）\n${String(sk.description || '').slice(0, 240)}\n技能包 ${it.path}`
  }
  if (it.kind === 'plugin') {
    const pl = it.plugin || {}
    return `[本地插件 · ${who}] ${pl.name || it.name}${pl.version ? '@' + pl.version : ''}（${pl.files || 0} 个文件）\n${String(pl.description || '').slice(0, 240)}\n插件包 ${it.path}`
  }
  if (it.kind === 'pack') {
    const pk = it.pack || {}
    return `[插件包 · ${who}] ${pk.count || 0} 个插件：${(pk.names || []).join(', ')}\n插件码 ${pk.code}`
  }
  if (it.kind === 'library-share') return `[资料 · ${who}] ${it.name}（${describeLibraryShare(it.shared)}）`
  return `[文件 · ${who}] ${it.name}（${fmtBytes(it.size)}）\n本地路径 ${it.path}\nsha256 ${String(it.sha256 || '').slice(0, 16)}`
}

function buildTools() {
  return [
    {
      name: 'nearby_room',
      description:
        '邻座（NextSeat）房间：同一 Wi-Fi 下的临时交换空间，别人用手机浏览器打开链接就能加入，不用装任何东西，数据不出局域网。action=status 看当前房间（码、链接、在线人数、收件数）和附近开着邻座的人；action=open 开一间（默认 120 分钟）；action=close 关房。同一时间只有一间房。',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['status', 'open', 'close'],
            description: 'status 看状态；open 开房；close 关房',
          },
          name: { type: 'string', description: '房间名，比如「周三分享会」，可选' },
          minutes: { type: 'number', description: '房间存活分钟数，5-480，默认 120' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      output: TOOL_OUTPUT,
      async execute(args) {
        const action = String((args && args.action) || 'status')
        if (action === 'open') {
          try {
            await openRoom({ hostName: defaultHostName(), name: args.name, minutes: args.minutes })
          } catch (err) {
            return { text: '开房失败：' + errText(err) }
          }
          return {
            text: roomSummaryText(roomSnapshot()) + '\n把链接或二维码给对方，就能开始收了。',
          }
        }
        if (action === 'close') {
          if (!room) return { text: '现在没有开着的房间。' }
          await closeRoom('tool')
          return { text: '房间已关，链接在 60 秒内失效。' }
        }
        if (!room) {
          return { text: '现在没有开着的房间。要开一间用 nearby_room(action="open")。\n\n' + peersText() }
        }
        return { text: roomSummaryText(roomSnapshot()) + '\n\n' + peersText() }
      },
    },
    {
      name: 'nearby_share',
      description:
        '往当前邻座房间里放东西，房间里所有人（手机浏览器）立刻能看到：kind=note 发一句话（text）；kind=card 放一张提示词卡片（title/tags/body）；kind=file 把本机一个文件放进房间（path）；kind=skill 把本机技能库里的一个技能打包放进房间（skill 传技能目录名或 name）；kind=pack 把本机已装插件导出成一串可分享的插件码放进房间（plugins 可选，空格/逗号分隔的插件名，不填就是全部可移植插件）；kind=plugin 把本机以目录方式安装的插件整包放进房间（plugin 传插件名，比如 @local/insight-deck）。没有开房时先用 nearby_room 开一间。',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['note', 'card', 'file', 'skill', 'pack', 'plugin'] },
          text: { type: 'string', description: 'note 的正文，最多 2000 字' },
          title: { type: 'string', description: 'card 的标题' },
          tags: { type: 'string', description: 'card 的标签，用空格或逗号分开' },
          body: { type: 'string', description: 'card 的正文（提示词原文）' },
          path: { type: 'string', description: 'file 的本地路径，支持 ~/... 或绝对路径' },
          skill: { type: 'string', description: 'skill 的技能目录名或 name，比如 wechat-windows-viewer' },
          plugins: {
            type: 'string',
            description: 'pack 要分享的插件名，用空格或逗号分开；不填就分享本机全部可移植插件',
          },
          plugin: { type: 'string', description: 'plugin 的本地插件名，比如 @local/insight-deck' },
        },
        required: ['kind'],
        additionalProperties: false,
      },
      output: TOOL_OUTPUT,
      async execute(args) {
        if (!room) return { text: '现在没有开着的房间，先用 nearby_room(action="open") 开一间。' }
        const kind = String((args && args.kind) || '')
        try {
          if (kind === 'note') {
            const item = addNote(room, args.text, room.hostName)
            return { text: `已发到房间：${item.text.slice(0, 120)}` }
          }
          if (kind === 'card') {
            const item = addCard(
              room,
              { title: args.title, tags: args.tags, body: args.body, author: room.hostName },
              { dir: 'to-guests', from: room.hostName },
            )
            return { text: `卡片「${item.card.title}」已放进房间（${item.card.body.length} 字）。` }
          }
          if (kind === 'file') {
            const item = await shareLocalFile(room, args.path, room.hostName)
            return {
              text: `文件已放进房间：${item.name}（${fmtBytes(item.size)}），sha256 ${item.sha256.slice(0, 16)}。`,
            }
          }
          if (kind === 'skill') {
            const item = await shareSkill(room, args.skill || args.path || args.text, room.hostName)
            return {
              text: `技能包已放进房间：${item.skill.name}（${item.skill.files} 个文件，${fmtBytes(item.size)}）。别人下载后在 DSH 里解压到 ~/.dsh/skills/ 就能用。`,
            }
          }
          if (kind === 'pack') {
            const all = await collectPlugins(hostCtx)
            if (all.available === false) return { text: '这台机器的 DSH 没有插件管理服务，导不了插件包。' }
            const wanted = String(args.plugins || '')
              .split(/[\s,，]+/)
              .filter(Boolean)
            const picked = wanted.length
              ? all.entries.filter((e) => wanted.includes(e.name))
              : all.entries
            if (!picked.length) return { text: '没找到能分享的插件：本地链接安装的插件别人装不了。' }
            const code = encodePluginCode(picked)
            const item = addPack(room, code, room.hostName)
            const names = (item.pack.names || []).join(', ')
            return {
              text: `插件包已放进房间：${item.pack.count} 个插件（${code.length} 个字符）。\n${names}\n对方装了 DSH 的话，把这串码粘进邻座面板就能装回。`,
            }
          }
          if (kind === 'plugin') {
            const item = await shareLocalPlugin(room, args.plugin || args.text, room.hostName)
            return {
              text: `本地插件已放进房间：${item.plugin.name}@${item.plugin.version || '?'}（${fmtBytes(item.size)}）。对方下载后在邻座面板里点「装成本地插件」就能装回。`,
            }
          }
          return { text: 'kind 只能是 note / card / file / skill / pack / plugin。' }
        } catch (err) {
          return { text: '没放进去：' + errText(err) }
        }
      },
    },
    {
      name: 'nearby_inbox',
      description:
        '看当前邻座房间里最近的东西：访客递上来的文件（含本机落盘路径）、提示词卡片正文、留言。用来「看看刚刚谁发了什么」。',
      parameters: {
        type: 'object',
        properties: { limit: { type: 'number', description: '最多几条，默认 15，上限 40' } },
        required: [],
        additionalProperties: false,
      },
      output: TOOL_OUTPUT,
      async execute(args) {
        if (!room) return { text: '现在没有开着的房间。' }
        const n = Math.min(Math.max(Math.round(Number(args && args.limit) || 15), 1), 40)
        const items = room.items.slice(-n).reverse()
        if (!items.length) return { text: `房间 ${room.code} 里还没有东西。` }
        return {
          text: `房间 ${room.code} 最近 ${items.length} 件：\n\n` + items.map(describeItem).join('\n\n'),
        }
      },
    },
  ]
}

const MOBILE_PREFIX = '/api/dsh-nearby/mobile/'
const MOBILE_UPLOAD_BYTES = 1024 * 1024
const MOBILE_DOWNLOAD_BYTES = 8 * 1024 * 1024

function mobileItem(item) {
  const { id, kind, title, name, from, size, text, preview, at, dir, tags, sha256, truncated } = publicItem(item)
  return { id, kind, title, name, from, size, text, preview, at, dir, tags, sha256, truncated }
}

function fullMobileItem(item) {
  return { ...mobileItem(item), text: item.text, card: item.card, pack: item.pack, shared: item.shared }
}

async function inboxSnapshot() {
  const items = await remoteInbox.list()
  return { itemCount: items.length, items: items.map(mobileItem) }
}

async function mobileState(_req, res) {
  const inbox = await inboxSnapshot()
  const snapshot = roomSnapshot()
  const current = snapshot && {
    id: snapshot.id, code: snapshot.code, name: snapshot.name, hostName: snapshot.hostName,
    expiresAt: snapshot.expiresAt, onlineCount: snapshot.onlineCount, participants: snapshot.participants,
    joinUrl: snapshot.joinUrl, urls: snapshot.urls.map(({ iface, url, local }) => ({ iface, url, local })),
    totalBytes: snapshot.totalBytes, itemCount: snapshot.itemCount,
    relay: snapshot.relay && { state: snapshot.relay.state, error: snapshot.relay.state === 'failed' ? '访客线路未能启动' : '' },
    items: room.items.slice().reverse().map(mobileItem),
  }
  sendJson(res, 200, {
    ok: true, hostId: INSTANCE_ID, defaultHostName: defaultHostName(), room: current, inbox,
    features: { manage: true, roomDetails: true, library: true, desktopUnlimitedFiles: true },
  })
}

async function hostSetRelay(req, res) {
  const { roomId, enabled } = await readMobileBody(req, 8192)
  if (typeof roomId !== 'string' || typeof enabled !== 'boolean') throw shareError('bad-request', 400)
  const selected = currentHostRoom(res, roomId)
  if (selected) sendJson(res, 200, { ok: true, relay: setRoomRelay(selected, enabled) })
}

async function mobileSetRelay(req, res) {
  const { target, enabled } = await readMobileBody(req, 8192)
  if (target?.scope !== 'room' || typeof enabled !== 'boolean') throw shareError('bad-request', 400)
  const selected = resolveMobileTarget(target)
  sendJson(res, 200, { ok: true, relay: setRoomRelay(selected, enabled) })
}

function setRoomRelay(selected, enabled) {
  if (enabled) {
    if (!['up', 'starting'].includes(selected.relay?.state)) {
      stopRelay(selected)
      void startRelay(selected).catch(() => {
        if (!selected.relay || selected.relay.state !== 'starting') return
        selected.relay.state = 'failed'
      })
    }
  } else stopRelay(selected)
  return { state: selected.relay?.state || 'idle' }
}

function shareError(code, status) {
  return Object.assign(new Error(code), { code, status })
}

function requireMobileHost(hostId) {
  if (hostId !== INSTANCE_ID) throw shareError('host-changed', 409)
}

function resolveMobileTarget(target) {
  if (!target || !['inbox', 'room'].includes(target.scope)) throw shareError('bad-target', 400)
  requireMobileHost(target.hostId)
  if (target.scope === 'inbox') return null
  if (!room || room.id !== target.roomId) throw shareError('room-changed', 409)
  return room
}

async function writeToMobileTarget(target, createItem) {
  const selected = resolveMobileTarget(target)
  if (!selected) return remoteInbox.add((bucket) => createItem(bucket, () => true))
  return writeToRoom(selected, createItem)
}

async function writeToRoom(selected, createItem) {
  if (room !== selected) throw shareError('room-changed', 409)
  if (selected.items.length >= MAX_ITEMS) throw shareError('room-full', 507)
  const item = await createItem({ dir: selected.dir, relay: selected.relay, items: [] }, () => room === selected)
  if (room !== selected || selected.items.length >= MAX_ITEMS) {
    if (item.path) await fsp.rm(item.path, { force: true })
    if (room !== selected) throw shareError('room-changed', 409)
    throw shareError('room-full', 507)
  }
  selected.items.push(item)
  if (item.kind === 'card') persistRoomCard(selected, item)
  return item
}

async function readMobileBody(req, limit = 96 * 1024) {
  if (Number(req.headers['content-length']) > limit) throw shareError('too-large', 413)
  let body
  try {
    body = await readJsonBody(req, limit)
  } catch (error) {
    if (error.code === 'BODY_TOO_LARGE') throw shareError('too-large', 413)
    throw shareError('bad-request', 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw shareError('bad-request', 400)
  return body
}

async function selectMobilePlugins(names) {
  if (!Array.isArray(names) || !names.length || names.length > MAX_PLUGIN_ENTRIES ||
    names.some((name) => typeof name !== 'string')) throw shareError('bad-request', 400)
  const wanted = new Set(names)
  const { available, entries } = await collectPlugins(hostCtx)
  if (!available) throw shareError('plugin-manager-unavailable', 503)
  const picked = entries.filter((entry) => wanted.delete(entry.name))
  if (wanted.size) throw shareError('plugin-list-changed', 409)
  return picked
}

async function mobilePackExport(req, res) {
  const body = await readMobileBody(req)
  requireMobileHost(body.hostId)
  const entries = await selectMobilePlugins(body.names)
  const names = entries.map(({ name, version }) => version ? `${name}@${version}` : name)
  sendJson(res, 200, { ok: true, code: encodePluginCode(entries), count: names.length, names })
}

async function addDirectedShare(bucket, body, from, inbox) {
  let item
  switch (body.kind) {
    case 'note':
      if (typeof body.text !== 'string') throw shareError('bad-request', 400)
      item = addNote(bucket, body.text, from)
      break
    case 'card':
      if (typeof body.title !== 'string' || typeof body.body !== 'string') throw shareError('bad-request', 400)
      item = addCard(bucket, { title: body.title, body: body.body, tags: body.tags, author: from }, { from, dir: 'to-guests', persist: false })
      break
    case 'skill':
      if (typeof body.name !== 'string' || !body.name.trim()) throw shareError('bad-request', 400)
      item = await shareSkill(bucket, body.name, from)
      break
    case 'plugin':
      if (typeof body.name !== 'string' || !body.name.trim()) throw shareError('bad-request', 400)
      item = await shareLocalPlugin(bucket, body.name, from)
      break
    case 'pack':
      if (typeof body.code !== 'string') throw shareError('bad-request', 400)
      item = addPack(bucket, body.code, from)
      break
    default:
      throw shareError('bad-request', 400)
  }
  if (inbox) item.dir = 'to-inbox'
  return item
}

async function mobileSend(req, res) {
  const body = await readMobileBody(req)
  const { target } = body
  const selected = resolveMobileTarget(target)
  const from = selected?.hostName || '手机'
  const item = await writeToMobileTarget(target, async (bucket) => {
    const share = body.kind === 'pack'
      ? { ...body, code: encodePluginCode(await selectMobilePlugins(body.names)) }
      : body
    return addDirectedShare(bucket, share, from, !selected)
  })
  sendJson(res, 200, { ok: true, item: mobileItem(item) })
}

const MOBILE_PART_BYTES = 384 * 1024
const MOBILE_UPLOAD_TTL_MS = 10 * 60 * 1000
const MAX_PENDING_MOBILE_UPLOADS = 4
const MAX_MOBILE_UPLOAD_RECORDS = 64
const mobileUploads = new Map()

function pruneMobileUploads() {
  const now = Date.now()
  for (const [id, upload] of mobileUploads) {
    if (!upload.pending && upload.expiresAt <= now) mobileUploads.delete(id)
  }
}

async function mobileUploadStart(req, res) {
  const { target, name, size } = await readMobileBody(req, 8192)
  resolveMobileTarget(target)
  if (typeof name !== 'string' || !name.trim() || !Number.isSafeInteger(size) || size < 0) {
    throw shareError('bad-request', 400)
  }
  if (size > MOBILE_DOWNLOAD_BYTES) throw shareError('too-large', 413)
  pruneMobileUploads()
  if ([...mobileUploads.values()].filter((upload) => !upload.item).length >= MAX_PENDING_MOBILE_UPLOADS) {
    throw shareError('upload-busy', 429)
  }
  if (mobileUploads.size >= MAX_MOBILE_UPLOAD_RECORDS) {
    const oldestReceipt = [...mobileUploads].find(([, upload]) => upload.item)
    if (oldestReceipt) mobileUploads.delete(oldestReceipt[0])
  }
  const uploadId = randomBytes(16).toString('hex')
  mobileUploads.set(uploadId, { target, name: safeName(name), size, parts: [], received: 0, expiresAt: Date.now() + MOBILE_UPLOAD_TTL_MS })
  sendJson(res, 200, { ok: true, uploadId, partBytes: MOBILE_PART_BYTES })
}

function getMobileUpload(id) {
  pruneMobileUploads()
  const upload = mobileUploads.get(id)
  if (!upload) throw shareError('upload-expired', 404)
  return upload
}

async function mobileUploadPart(req, res) {
  const { uploadId, offset, base64 } = await readMobileBody(req, MOBILE_PART_BYTES * 4 / 3 + 4096)
  const upload = getMobileUpload(uploadId)
  resolveMobileTarget(upload.target)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset % MOBILE_PART_BYTES !== 0 ||
    offset >= upload.size || offset > upload.received || typeof base64 !== 'string') {
    throw shareError('upload-offset', 409)
  }
  if (upload.item) return sendJson(res, 200, { ok: true, received: upload.size })
  const bytes = Buffer.from(base64, 'base64')
  if (bytes.length !== Math.min(MOBILE_PART_BYTES, upload.size - offset) || bytes.toString('base64') !== base64) {
    throw shareError('bad-request', 400)
  }
  if (offset < upload.received) {
    if (!upload.parts[offset / MOBILE_PART_BYTES].equals(bytes)) throw shareError('upload-offset', 409)
  } else {
    upload.parts.push(bytes)
    upload.received += bytes.length
  }
  upload.expiresAt = Date.now() + MOBILE_UPLOAD_TTL_MS
  sendJson(res, 200, { ok: true, received: upload.received })
}

async function mobileUploadFinish(req, res) {
  const { uploadId } = await readMobileBody(req, 8192)
  const upload = getMobileUpload(uploadId)
  if (upload.item) return sendJson(res, 200, { ok: true, item: upload.item })
  if (upload.received !== upload.size) throw shareError('upload-incomplete', 409)
  if (!upload.pending) {
    const selected = resolveMobileTarget(upload.target)
    upload.pending = writeToMobileTarget(upload.target, (bucket, isAvailable) => {
      const stream = Readable.from(upload.parts)
      stream.headers = { 'content-length': String(upload.size) }
      return receiveFile(bucket, stream, {
        name: upload.name, dir: selected ? 'to-guests' : 'to-inbox',
        from: selected?.hostName || '手机', isAvailable,
      })
    }).then((item) => {
      upload.item = mobileItem(item)
      upload.parts = []
      upload.expiresAt = Date.now() + MOBILE_UPLOAD_TTL_MS
      return upload.item
    }).finally(() => { upload.pending = null })
  }
  sendJson(res, 200, { ok: true, item: await upload.pending })
}

async function mobileUploadCancel(req, res) {
  const { uploadId } = await readMobileBody(req, 8192)
  const upload = mobileUploads.get(uploadId)
  if (upload && !upload.pending && !upload.item) mobileUploads.delete(uploadId)
  sendJson(res, 200, { ok: true })
}

async function mobileUpload(req, res) {
  const activeRoom = room
  if (!activeRoom) return sendJson(res, 409, { ok: false, error: 'no-room' })
  if (Number(req.headers['content-length']) > MOBILE_UPLOAD_BYTES * 4 / 3 + 8192) {
    return sendJson(res, 413, { ok: false, error: '文件超过 1 MiB' })
  }
  let body
  try {
    body = await readJsonBody(req, Math.ceil(MOBILE_UPLOAD_BYTES * 4 / 3) + 8192)
  } catch {
    return sendJson(res, 400, { ok: false, error: 'bad-request' })
  }
  if (typeof body?.base64 !== 'string') return sendJson(res, 400, { ok: false, error: 'bad-request' })
  const data = Buffer.from(body.base64, 'base64')
  if (data.length > MOBILE_UPLOAD_BYTES) return sendJson(res, 413, { ok: false, error: '文件超过 1 MiB' })
  if (data.toString('base64') !== body.base64) return sendJson(res, 400, { ok: false, error: 'bad-request' })
  if (room !== activeRoom) return sendJson(res, 409, { ok: false, error: 'no-room' })
  const stream = Readable.from([data])
  stream.headers = { 'content-length': String(data.length) }
  const item = await receiveFile(activeRoom, stream, {
    name: typeof body.name === 'string' ? body.name : 'file', dir: 'to-guests', from: activeRoom.hostName,
  })
  sendJson(res, 200, { ok: true, item: publicItem(item) })
}

async function targetItem(target, id) {
  const selected = resolveMobileTarget(target)
  return selected ? selected.items.find((item) => item.id === id) : remoteInbox.get(id)
}

async function mobileItemAction(req, res) {
  const { target, id, action } = await readMobileBody(req, 8192)
  if (action === 'remove') {
    if (resolveMobileTarget(target)) throw shareError('bad-target', 400)
    if (!(await remoteInbox.remove(id))) throw shareError('not-found', 404)
    return sendJson(res, 200, { ok: true })
  }
  if (action !== 'import') throw shareError('bad-request', 400)
  const selected = resolveMobileTarget(target)
  const item = await targetItem(target, id)
  if (item?.kind !== 'card') throw shareError('not-found', 404)
  const { duplicate, count } = await importCard(item, selected?.code || 'remote-inbox')
  sendJson(res, 200, { ok: true, duplicate: !!duplicate, count })
}

async function findMobileItem(req, { legacyRoom = false } = {}) {
  const query = new URL(req.url, 'http://localhost').searchParams
  const id = query.get('id')
  if (legacyRoom && !query.has('hostId') && !query.has('scope')) return room?.items.find((item) => item.id === id)
  return targetItem({ hostId: query.get('hostId'), scope: query.get('scope'), roomId: query.get('roomId') }, id)
}

async function mobileReadItem(req, res) {
  const item = await findMobileItem(req)
  if (!item) throw shareError('not-found', 404)
  sendJson(res, 200, { ok: true, item: fullMobileItem(item) })
}

async function mobileFileData(attachment) {
  const { size, name, path } = attachment
  if (size > MOBILE_DOWNLOAD_BYTES) throw shareError('too-large', 413)
  const file = await fsp.open(path, 'r')
  try {
    const data = Buffer.alloc(size + 1)
    let offset = 0
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, { offset, length: data.length - offset })
      if (!bytesRead) break
      offset += bytesRead
    }
    if (offset !== size) throw shareError('file-changed', 409)
    return { name, size, base64: data.subarray(0, size).toString('base64') }
  } finally {
    await file.close()
  }
}

async function mobileDownload(req, res) {
  const item = await findMobileItem(req, { legacyRoom: true })
  const query = new URL(req.url, 'http://localhost').searchParams
  const attachment = itemAttachment(item, query.get('fileId'))
  if (!attachment) throw shareError('not-found', 404)
  const { name, base64 } = await mobileFileData(attachment)
  sendJson(res, 200, { ok: true, name, base64 })
}

async function hostRemoteInbox(_req, res) {
  sendJson(res, 200, { ok: true, maxFileBytes: null, ...await inboxSnapshot() })
}

async function hostRemoteInboxItem(req, res) {
  const item = await remoteInbox.get(new URL(req.url, 'http://localhost').searchParams.get('id'))
  if (!item) throw shareError('not-found', 404)
  sendJson(res, 200, { ok: true, item: fullMobileItem(item) })
}

async function hostRemoteInboxFile(req, res) {
  const item = await remoteInbox.get(new URL(req.url, 'http://localhost').searchParams.get('id'))
  if (!item?.path) throw shareError('not-found', 404)
  return streamFile(req, res, item.path, item.name)
}

async function hostRemoteInboxImport(req, res) {
  const { id } = await readMobileBody(req, 8192)
  const item = await remoteInbox.get(id)
  if (item?.kind !== 'card') throw shareError('not-found', 404)
  sendJson(res, 200, await importCard(item, 'remote-inbox'))
}

async function hostRemoteInboxRemove(req, res) {
  const { id } = await readMobileBody(req, 8192)
  if (!(await remoteInbox.remove(id))) throw shareError('not-found', 404)
  sendJson(res, 200, { ok: true })
}

const INSTALL_PENDING_MS = 30 * 60 * 1000
const INSTALL_RESULT_MS = 60 * 60 * 1000
const installRequests = new Map()
let installPreparations = 0

function installRequestView(record) {
  const { id, kind, title, status, createdAt, from, target, details, result } = record
  return { id, kind, title, status, createdAt, from, target, details, result }
}

function pruneInstallRequests() {
  for (const [id, request] of installRequests) {
    if (request.status !== 'running' && request.expiresAt <= Date.now()) installRequests.delete(id)
  }
}

function getInstallRequest(id) {
  pruneInstallRequests()
  const request = installRequests.get(id)
  if (!request) throw shareError('install-expired', 404)
  return request
}

async function readPackPlan({ target, id, code }) {
  resolveMobileTarget(target)
  if (id !== undefined) {
    if (code !== undefined) throw shareError('bad-request', 400)
    const item = await targetItem(target, id)
    if (item?.kind !== 'pack') throw shareError('not-found', 404)
    code = item.pack?.code
  }
  if (typeof code !== 'string') throw shareError('bad-request', 400)
  const { entries } = decodePluginCode(code)
  const rows = await previewPlugins(hostCtx, entries, null, { requireManager: true })
  resolveMobileTarget(target)
  return { entries, rows }
}

async function mobilePackPreview(req, res) {
  const { rows } = await readPackPlan(await readMobileBody(req))
  sendJson(res, 200, { ok: true, rows, count: rows.length })
}

async function planInstallation(body) {
  const { target, kind, id } = body
  const selected = resolveMobileTarget(target)
  const from = selected ? `手机 · 房间 ${selected.name || selected.code}` : '手机 · 收件箱'
  if (kind === 'pack') {
    const { entries, rows } = await readPackPlan(body)
    const actionable = rows.filter((row) => ['install', 'enable'].includes(row.action))
    if (!actionable.length) throw shareError('nothing-to-install', 409)
    return {
      from, title: `插件组合（${rows.length} 项）`, details: { rows },
      key: JSON.stringify([kind, target.scope, target.roomId, id, actionable]),
      async execute() {
        const actual = await previewPlugins(hostCtx, entries, null, { requireManager: true })
        if (JSON.stringify(actual) !== JSON.stringify(rows)) throw shareError('install-plan-changed', 409)
        const { done, restart } = await applyPlugins(hostCtx, actual)
        const failure = done.find((row) => !row.ok)
        return {
          application: failure ? failure.application : restart ? 'restart-required' : 'applied',
          installed: done.filter((row) => row.ok).length, failed: failure?.name, error: failure?.error, restart,
        }
      },
    }
  }
  if (kind !== 'skill' && kind !== 'plugin') throw shareError('bad-request', 400)
  const item = await targetItem(target, id)
  if (!item?.path || ![kind, 'file'].includes(item.kind)) throw shareError('not-found', 404)
  if (kind === 'plugin' && typeof getPluginManager(hostCtx)?.installBundle !== 'function') {
    throw shareError('plugin-manager-unavailable', 503)
  }
  const metadata = await inspectInstallArchive(item, kind)
  resolveMobileTarget(target)
  return {
    from, title: metadata.name, key: JSON.stringify([kind, target.scope, target.roomId, id, item.sha256]),
    details: { ...metadata, size: item.size, sha256: item.sha256 },
    async execute() {
      const result = kind === 'skill' ? await installSkill(item) : await installLocalPlugin(item)
      return {
        application: result.application || 'applied', installed: result.ok ? 1 : 0,
        failed: result.ok ? undefined : metadata.name, error: result.error, restart: result.application === 'restart-required',
      }
    },
  }
}

async function mobileRequestInstall(req, res) {
  const body = await readMobileBody(req)
  pruneInstallRequests()
  if (installPreparations >= 4 || [...installRequests.values()].filter(({ status }) => status === 'pending').length >= 16) {
    throw shareError('install-busy', 429)
  }
  installPreparations += 1
  let plan
  try {
    plan = await planInstallation(body)
  } finally {
    installPreparations -= 1
  }
  const duplicate = [...installRequests.values()].find(({ key, status }) => key === plan.key && ['pending', 'running'].includes(status))
  if (duplicate) return sendJson(res, 200, { ok: true, request: installRequestView(duplicate) })
  if ([...installRequests.values()].filter(({ status }) => status === 'pending').length >= 16) throw shareError('install-busy', 429)
  if (installRequests.size >= 64) {
    const old = [...installRequests.values()].find(({ status }) => status !== 'pending' && status !== 'running')
    if (old) installRequests.delete(old.id)
  }
  const createdAt = Date.now()
  const record = {
    ...plan, id: randomBytes(16).toString('hex'), kind: body.kind, target: defaultHostName(),
    status: 'pending', createdAt, expiresAt: createdAt + INSTALL_PENDING_MS,
  }
  installRequests.set(record.id, record)
  sendJson(res, 200, { ok: true, request: installRequestView(record) })
}

async function listInstallRequests(req, res, mobile) {
  if (mobile) requireMobileHost(new URL(req.url, 'http://localhost').searchParams.get('hostId'))
  pruneInstallRequests()
  const requests = [...installRequests.values()].reverse().map(installRequestView)
  sendJson(res, 200, { ok: true, requests })
}

function finishInstallRequest(record, status, result) {
  record.status = status
  record.result = result
  record.expiresAt = Date.now() + INSTALL_RESULT_MS
  delete record.execute
}

async function mobileCancelInstall(req, res) {
  const { hostId, id } = await readMobileBody(req, 8192)
  requireMobileHost(hostId)
  const record = getInstallRequest(id)
  if (record.status === 'pending') finishInstallRequest(record, 'cancelled')
  else if (record.status !== 'cancelled') throw shareError('install-not-pending', 409)
  sendJson(res, 200, { ok: true, request: installRequestView(record) })
}

function installFailure(error) {
  if (error.code === 'install-plan-changed') return '电脑上的插件状态变了，请重新预览并申请。'
  if (error.code === 'ENOENT' || error.code === 'file-changed') return '原始安装包已删除或更改，请重新发起请求。'
  if (['BAD_ZIP', 'BAD_PLUGIN', 'BAD_SKILL', 'ALREADY_THERE'].includes(error.code)) return error.message
  return '安装失败，请检查电脑端 DSH 的插件或技能状态。'
}

async function hostDecideInstall(req, res) {
  const { id, approve } = await readMobileBody(req, 8192)
  if (typeof approve !== 'boolean') throw shareError('bad-request', 400)
  const record = getInstallRequest(id)
  if (record.status !== 'pending') return sendJson(res, 200, { ok: true, request: installRequestView(record) })
  if (!approve) finishInstallRequest(record, 'rejected')
  else {
    if ([...installRequests.values()].some(({ status }) => status === 'running')) throw shareError('install-busy', 429)
    record.status = 'running'
    void record.execute().then((result) => {
      const succeeded = ['applied', 'restart-required'].includes(result.application) && !result.failed
      finishInstallRequest(record, succeeded ? 'succeeded' : 'failed', result)
    }, (error) => {
      finishInstallRequest(record, 'failed', { application: 'failed', installed: 0, error: installFailure(error) })
    })
  }
  sendJson(res, 200, { ok: true, request: installRequestView(record) })
}

async function hostRemoteInboxSend(req, res) {
  const body = await readMobileBody(req)
  const from = defaultHostName()
  const item = await remoteInbox.add((bucket) => addDirectedShare(bucket, body, from, true))
  sendJson(res, 200, { ok: true, item: mobileItem(item) })
}

async function hostRemoteInboxUpload(req, res) {
  const name = new URL(req.url, 'http://localhost').searchParams.get('name') || 'file'
  const item = await remoteInbox.add((bucket) => receiveFile(bucket, req, {
    name, dir: 'to-inbox', from: defaultHostName(), isAvailable: () => !req.aborted,
  }))
  sendJson(res, 200, { ok: true, item: mobileItem(item) })
}

function scopedRoute(ctx, path, method, handler, mobile, raw = false, ownerOnly = false) {
  return ctx.webServer.register({
    kind: 'exact',
    path,
    auth: 'required',
    handler: async (req, res, peer) => {
      if (ownerOnly) {
        if (peer?.principal?.kind !== 'owner') return sendJson(res, 403, { ok: false, error: 'owner-required' })
      } else if (hostRejection(ctx, req, res, peer, true)) return
      if (req.method !== method) return sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
      if (method === 'POST') {
        if (!mobile && !hostHeaderOk(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' })
        if (!raw && !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
          return sendJson(res, 415, { ok: false, error: 'json-required' })
        }
      }
      try {
        await handler(req, res, mobile)
      } catch (error) {
        const known = {
          ROOM_FULL: [507, 'room-full'], ROOM_CLOSED: [409, 'room-changed'], INBOX_FULL: [507, 'inbox-full'],
          EMPTY_NOTE: [400, 'empty-note'], EMPTY_CARD: [400, 'empty-card'], TOO_LARGE: [413, 'too-large'],
          NO_SKILL: [404, 'skill-not-found'], NO_PLUGIN: [404, 'plugin-not-found'], NO_MANAGER: [503, 'plugin-manager-unavailable'],
          ENOENT: [404, 'not-found'], BAD_CODE: [400, 'invalid-pack'],
          BAD_ZIP: [400, 'archive-invalid'], BAD_SKILL: [400, 'archive-invalid'], BAD_PLUGIN: [400, 'archive-invalid'],
          ALREADY_THERE: [409, 'already-installed'],
          LIBRARY_INVALID: [400, 'invalid-material'], LIBRARY_TOO_LARGE: [413, 'too-large'],
          LIBRARY_NOT_FOUND: [404, 'not-found'], LIBRARY_UNSAFE_FILE: [400, 'invalid-file'],
          LIBRARY_FILE_CHANGED: [409, 'file-changed'], ENOSPC: [507, 'disk-full'], EDQUOT: [507, 'disk-full'],
        }
        const [status, code] = error.status ? [error.status, error.code] : (known[error.code] || [500, 'request-failed'])
        sendJson(res, status, { ok: false, error: code })
      }
    },
  })
}

const mobileRoutes = [
  ['state', 'GET', mobileState], ['qr', 'GET', hostQr],
  ['nearby', 'GET', hostNearby], ['match-room', 'GET', hostMatchRoom],
  ['open', 'POST', hostOpen], ['close', 'POST', hostClose], ['room-relay', 'POST', mobileSetRelay],
  ['note', 'POST', hostNote], ['share-card', 'POST', hostShareCard],
  ['skills', 'GET', hostSkills], ['plugins', 'GET', hostPlugins],
  ['local-plugins', 'GET', hostLocalPlugins], ['share-local-plugin', 'POST', hostShareLocalPlugin],
  ['send', 'POST', mobileSend], ['item', 'GET', mobileReadItem], ['item-action', 'POST', mobileItemAction],
  ['pack-export', 'POST', mobilePackExport], ['pack-preview', 'POST', mobilePackPreview],
  ['install-request', 'POST', mobileRequestInstall], ['install-requests', 'GET', listInstallRequests],
  ['install-cancel', 'POST', mobileCancelInstall],
  ['upload-start', 'POST', mobileUploadStart], ['upload-part', 'POST', mobileUploadPart],
  ['upload-finish', 'POST', mobileUploadFinish], ['upload-cancel', 'POST', mobileUploadCancel],
  ['upload', 'POST', mobileUpload], ['download', 'GET', mobileDownload],
]

const remoteInboxRoutes = [
  ['', 'GET', hostRemoteInbox], ['/item', 'GET', hostRemoteInboxItem], ['/file', 'GET', hostRemoteInboxFile],
  ['/import', 'POST', hostRemoteInboxImport], ['/remove', 'POST', hostRemoteInboxRemove],
  ['/send', 'POST', hostRemoteInboxSend], ['/upload', 'POST', hostRemoteInboxUpload, true],
]

export const name = 'dsh-nearby'
export const inject = ['webServer', 'tools']

export function apply(ctx) {
  hostCtx = ctx
  const routes = [
    ['/dsh-nearby/api/state', hostState],
    ['/dsh-nearby/api/qr', hostQr],
    ['/dsh-nearby/api/open', hostOpen],
    ['/dsh-nearby/api/close', hostClose],
    ['/dsh-nearby/api/relay', hostRelay],
    ['/dsh-nearby/api/share', hostShare],
    ['/dsh-nearby/api/share-card', hostShareCard],
    ['/dsh-nearby/api/note', hostNote],
    ['/dsh-nearby/api/nearby', hostNearby],
    ['/dsh-nearby/api/skills', hostSkills],
    ['/dsh-nearby/api/share-skill', hostShareSkill],
    ['/dsh-nearby/api/install-skill', hostInstallSkill],
    ['/dsh-nearby/api/import', hostImport],
    ['/dsh-nearby/api/file', hostFile],
    ['/dsh-nearby/api/plugins', hostPlugins],
    ['/dsh-nearby/api/plugins/enabled', hostSetPluginEnabled],
    ['/dsh-nearby/api/restart-app', hostRestartApp],
    ['/dsh-nearby/api/export-plugins', hostExportPlugins],
    ['/dsh-nearby/api/preview-plugins', hostPreviewPlugins],
    ['/dsh-nearby/api/apply-plugins', hostApplyPlugins],
    ['/dsh-nearby/api/share-pack', hostSharePack],
    ['/dsh-nearby/api/local-plugins', hostLocalPlugins],
    ['/dsh-nearby/api/share-local-plugin', hostShareLocalPlugin],
    ['/dsh-nearby/api/install-local-plugin', hostInstallLocalPlugin],
    ['/dsh-nearby/api/match-room', hostMatchRoom],
  ]

  for (const [path, handler] of routes) {
    ctx.effect(() =>
      ctx.webServer.register({
        kind: 'exact',
        path,
        auth: 'required',
        handler: (req, res, peer) => {
          if (hostRejection(ctx, req, res, peer)) return
          Promise.resolve(handler(req, res)).catch(() => {
            try {
              sendJson(res, 500, { ok: false, error: 'handler-failed' })
            } catch {
              /* ignore */
            }
          })
        },
      }),
    )
  }

  for (const [route, method, handler] of mobileRoutes) {
    ctx.effect(() => scopedRoute(ctx, MOBILE_PREFIX + route, method, handler, true))
  }
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/item', 'GET', hostItem, false))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/room-relay', 'POST', hostSetRelay, false))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/model-chat', 'GET', hostModelChatState, false, false, true))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/model-chat/magpie-models', 'GET', hostMagpieModels, false, false, true))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/model-chat/caileme-login', 'GET', hostCailemeLoginState, false, false, true))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/model-chat/caileme-login/start', 'POST', hostCailemeLogin, false, false, true))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/model-chat/open', 'POST', hostOpenModelChat, false, false, true))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/model-chat/stop', 'POST', hostStopModelChat, false, false, true))
  const receiver = createRemoteModelReceiver(ctx)
  ctx.effect(() => () => receiver.dispose())
  ctx.on('llm-pi-ai/request-headers', (request, _headers, next) => {
    receiver.assertRoute(request)
    return next()
  })
  ctx.on('agent/turn-stopping', ({ agent }) => receiver.check(agent.id))
  ctx.on('agent/error', ({ agent }) => { void receiver.check(agent.id) })
  ctx.inject(['credentials', 'sessionController'], (services) => {
    void receiver.recover(services.credentials, services.sessionController)
  })
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/model-chat/selection', 'GET', (req, res) => {
    const sessionId = new URL(req.url, 'http://localhost').searchParams.get('sessionId')
    sendJson(res, 200, { ok: true, selection: receiver.status(sessionId) })
  }, false, false, true))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/model-chat/claim', 'POST', async (req, res) => {
    const { sessionId, url } = await readMobileBody(req, 4096)
    sendJson(res, 200, { ok: true, ...await receiver.claim(sessionId, url) })
  }, false, false, true))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/model-chat/restore', 'POST', async (req, res) => {
    const { sessionId } = await readMobileBody(req, 4096)
    await receiver.restore(sessionId)
    sendJson(res, 200, { ok: true })
  }, false, false, true))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/install-requests', 'GET', listInstallRequests, false))
  ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/install-requests/decision', 'POST', hostDecideInstall, false))
  for (const [route, method, handler, raw] of remoteInboxRoutes) {
    ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/remote-inbox' + route, method, handler, false, raw))
  }

  const sessions = createLibrarySessions(ctx, libraryStore)
  const collector = createLibraryCollector(ctx, sessions)
  ctx.effect(() => sessions.start())
  ctx.effect(() => collector.dispose)
  const libraryRoutes = createLibraryRoutes({
    store: libraryStore, sessions, collector, getRoom: () => room, getInboxItem: remoteInbox.get,
    withUpload: withLibraryUpload, withCatalogArchive: withLibraryCatalogArchive,
    publish: publishLibraryShare, sendJson, readBody: readMobileBody,
    streamFile, requireMobileHost, mobileFileData,
  })
  for (const [route, method, handler, raw] of libraryRoutes.desktop) {
    ctx.effect(() => scopedRoute(ctx, '/dsh-nearby/api/library' + route, method, handler, false, raw, true))
  }
  // The mobile bridge carries a host cookie, so library reads also require a separate owner grant.
  for (const [route, handler] of libraryRoutes.mobile) {
    ctx.effect(() => scopedRoute(ctx, MOBILE_PREFIX + 'library/' + route, 'POST', handler, true, false, true))
  }

  try {
    ctx.inject(['skills'], (skillCtx) => {
      skillsService = skillCtx.skills
    })
  } catch (err) {
    console.warn('[dsh-nearby] skills 服务不可用，技能列表退回目录扫描', err)
  }

  if (ctx.tools && typeof ctx.tools.register === 'function') {
    for (const def of buildTools()) {
      try {
        ctx.effect(() => ctx.tools.register(def), 'dsh-nearby-tool-' + def.name)
      } catch (err) {
        console.warn('[dsh-nearby] 工具注册失败：' + def.name, err)
      }
    }
  }

  ctx.effect(() => {
    startDiscovery()
    const sweepUploads = setInterval(() => { pruneMobileUploads(); pruneInstallRequests() }, MOBILE_UPLOAD_TTL_MS)
    sweepUploads.unref?.()
    return async () => {
      clearInterval(sweepUploads)
      mobileUploads.clear()
      installRequests.clear()
      stopDiscovery()
      await closeRoom('dispose', { immediate: true })
      await shutdownAll()
    }
  })
}
