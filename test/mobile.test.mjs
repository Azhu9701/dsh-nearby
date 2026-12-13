import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { createServer, request as httpRequest } from 'node:http'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import test from 'node:test'
import { promisify } from 'node:util'
import { createLibraryStore } from '../library-store.js'

const execFile = promisify(execFileCallback)
const mobilePrefix = '/api/dsh-nearby/mobile/'
const desktopPrefix = '/dsh-nearby/api/'
const root = new URL('../', import.meta.url)
const cookie = 'fixture-session'
const require = createRequire(import.meta.url)
const os = require('node:os')
const dgram = require('node:dgram')
let generation = 0

async function fixtureDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'nextseat-mobile-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

async function startHost(t, directory, services = {}) {
  const mockHome = t.mock.method(os, 'homedir', () => directory)
  syncBuiltinESMExports()
  let plugin
  try {
    plugin = await import(`../index.js?fixture=${++generation}`)
  } finally {
    mockHome.mock.restore()
    syncBuiltinESMExports()
  }
  const routes = new Map()
  const listeners = new Map()
  const disposers = []
  function admit(req) {
    if (req.headers.cookie === cookie) return { peer: { principal: { kind: 'owner' } } }
    if (req.headers.cookie === 'fixture-share') return { peer: { principal: { kind: 'share' } } }
    return { rejection: 401 }
  }
  const brokenGate = { admit() { throw new Error('Connection authentication is unavailable to the plugin') } }
  let gate = { admit }
  let carrierAuth = false
  const changes = []
  const bundles = [
    { name: 'example-dsh-addon', version: '1.2.3', installed: true, installTarget: { spec: 'example-dsh-addon' } },
  ]
  const manager = {
    listBundles: async () => bundles,
    async installBundle(spec) {
      changes.push(spec)
      return { changed: true, application: 'applied' }
    },
  }
  const skills = []
  const createSocket = dgram.createSocket
  const mockDiscovery = t.mock.method(dgram, 'createSocket', (options, ...args) => {
    if (options?.reuseAddr) throw new Error('Disable LAN discovery for the fixture')
    return createSocket(options, ...args)
  })
  syncBuiltinESMExports()
  try {
    const available = { pluginManager: manager, skills: { list: async () => skills }, ...services }
    plugin.apply({
      ...available,
      get: (key) => key === 'connection' ? gate : available[key],
      effect(register) { disposers.push(register()) },
      inject(keys, apply) {
        if (keys.every((key) => available[key])) return apply(this)
      },
      on(event, listener) {
        listeners.set(event, listener)
        return () => listeners.delete(event)
      },
      tools: { register() {} },
      webServer: { register(route) { routes.set(route.path, route) } },
    })
  } finally {
    mockDiscovery.mock.restore()
    syncBuiltinESMExports()
  }
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://' + req.headers.host)
    const route = routes.get(url.pathname)
    if (!route) return void res.writeHead(404).end()
    if (!carrierAuth || route.auth !== 'required') return void route.handler(req, res)
    if (req.headers.origin && req.headers.origin !== url.origin) return void res.writeHead(403).end()
    const admission = admit(req)
    if (admission.rejection) return void res.writeHead(admission.rejection).end()
    return void route.handler(req, res, admission.peer)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  let stopping
  function stop() {
    stopping ??= (async () => {
      for (const dispose of disposers) await dispose?.()
      await new Promise((resolve) => server.close(resolve))
    })()
    return stopping
  }
  t.after(stop)
  const origin = `http://127.0.0.1:${server.address().port}`
  function call(prefix, path, data, headers = {}) {
    return fetch(origin + prefix + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { cookie, 'content-type': 'application/json', ...headers },
      body: data === undefined ? undefined : JSON.stringify(data),
    })
  }
  return {
    mobile: (path, data, headers) => call(mobilePrefix, path, data, headers),
    desktop: (path, data, headers) => call(desktopPrefix, path, data, { 'x-dsh-nearby': '1', ...headers }),
    upload: (name, bytes, roomId) => {
      const path = roomId === undefined ? 'remote-inbox/upload' : 'share'
      const query = new URLSearchParams({ name })
      if (roomId !== undefined) query.set('roomId', roomId)
      return fetch(`${origin}${desktopPrefix}${path}?${query}`, {
        method: 'POST', headers: { cookie, 'x-dsh-nearby': '1', 'content-type': 'application/octet-stream' }, body: bytes,
      })
    },
    uploadLibrary: (name, bytes, options) => {
      const query = new URLSearchParams({ name, ...options })
      return fetch(`${origin}${desktopPrefix}library/upload?${query}`, {
        method: 'POST', headers: { cookie, 'x-dsh-nearby': '1', 'content-type': 'application/octet-stream' }, body: bytes,
      })
    },
    bundles,
    changes,
    skills,
    emit: (event, ...args) => listeners.get(event)?.(...args),
    authenticate(mode) {
      carrierAuth = mode === 'carrier'
      gate = {
        carrier: brokenGate,
        admit: { admit },
        legacy: { requestRejection: (req) => req.headers.cookie === cookie ? undefined : 401 },
      }[mode]
    },
    stop,
  }
}

async function expectJson(response, status = 200) {
  const res = await response
  const body = await res.json()
  assert.equal(res.status, status, JSON.stringify(body))
  return body
}

function itemPath(route, target, id) {
  return route + '?' + new URLSearchParams({ ...target, id })
}

test('ships an installable mobile extension with a restricted data service', async () => {
  const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'))
  const pkg = await readJson('package.json')
  const manifest = await readJson('extensions/nextseat/manifest.json')
  assert.equal(manifest.version, pkg.version)
  assert.equal(pkg.exports['./package.json'], './package.json')
  assert.equal(pkg.dshMobileExtensions, 'extensions')
  assert.equal(manifest.entry.device, 'require')
  assert.deepEqual([...manifest.capabilities].sort(), ['file.pick', 'file.save', 'host.data', 'storage'])
  assert.ok(pkg.files.includes('extensions/**'))
  assert.ok(pkg.files.includes('remote-inbox.js'))
  assert.deepEqual(manifest.hostData, { service: 'dsh-nearby', match: [mobilePrefix] })
  assert.deepEqual(pkg.dshMobileDataServices, [{ service: 'dsh-nearby', allow: [mobilePrefix] }])
})

test('keeps the original mobile room protocol and authenticates its routes', async (t) => {
  const host = await startHost(t, await fixtureDirectory(t))
  const { mobile, desktop } = host
  assert.equal((await mobile('state', undefined, { cookie: '' })).status, 401)
  assert.equal((await desktop('remote-inbox', undefined, { cookie: '' })).status, 401)
  host.authenticate('missing')
  assert.equal((await mobile('state')).status, 503)
  host.authenticate('legacy')
  assert.equal((await mobile('state')).status, 200)
  host.authenticate('admit')
  assert.equal((await mobile('open', {}, { 'content-type': 'text/plain' })).status, 415)
  const opened = await expectJson(mobile('open', { name: 'Legacy room' }))
  assert.equal(opened.room.name, 'Legacy room')
  assert.equal((await expectJson(mobile('match-room?code=' + opened.room.code))).found, true)
  assert.match((await expectJson(mobile('qr'))).dataUrl, /^data:image\/svg\+xml/)
  await expectJson(mobile('note', { text: 'from the phone' }))
  await expectJson(mobile('share-card', { title: 'Card', body: 'Prompt' }))
  await expectJson(mobile('upload', { name: 'bad', base64: '!' }), 400)
  const base64 = Buffer.from([0, 37, 255]).toString('base64')
  const { item } = await expectJson(mobile('upload', { name: '测试.bin', base64 }))
  assert.deepEqual(await expectJson(mobile('download?id=' + item.id)), { ok: true, name: '测试.bin', base64 })
  assert.equal((await mobile('install-local-plugin', { id: item.id })).status, 404)
  const desktopState = await expectJson(desktop('state'))
  assert.equal(desktopState.room.code, opened.room.code)
  assert.equal(desktopState.maxFileBytes, null)
  assert.equal(desktopState.room.maxFileBytes, null)
  assert.equal((await expectJson(desktop('remote-inbox'))).maxFileBytes, null)
  assert.equal(desktopState.room.items.length, 3)
  await expectJson(mobile('close', {}))
  assert.equal((await expectJson(mobile('state'))).room, null)
})

test('uses the authenticated DSH request for opening rooms and sharing', async (t) => {
  const host = await startHost(t, await fixtureDirectory(t))
  host.authenticate('carrier')

  assert.equal((await host.desktop('state', undefined, { cookie: '' })).status, 401)
  assert.equal((await host.mobile('open', {}, { cookie: '' })).status, 401)
  assert.equal((await host.desktop('remote-inbox', undefined, { cookie: '' })).status, 401)
  assert.equal((await host.mobile('state', undefined, { origin: 'https://example.invalid' })).status, 403)
  assert.equal((await host.desktop('open', {}, { 'x-dsh-nearby': '' })).status, 403)

  const idle = await expectJson(host.mobile('state'))
  await expectJson(host.mobile('open', { hostId: idle.hostId, name: 'NextSeat room' }))
  const { room } = await expectJson(host.mobile('state'))
  const target = { hostId: idle.hostId, scope: 'room', roomId: room.id }
  await expectJson(host.mobile('send', { target, kind: 'note', text: 'Hello from the phone' }))
  await expectJson(host.desktop('share-card', { title: 'Checklist', body: 'Check the attachment.' }))
  assert.equal((await expectJson(host.desktop('state'))).room.items.length, 2)
  assert.equal((await host.desktop('remote-inbox')).status, 200)
  await expectJson(host.mobile('close', { hostId: idle.hostId, roomId: room.id }))
  assert.equal((await expectJson(host.desktop('state'))).room, null)
})

test('serves a Caileme chat QR with owner-only setup and enforces quota and room lifetime', async (t) => {
  const fixtureKey = 'sk-fixture-only-12345678'
  const bannedModel = 'another-model'
  const quota = {
    object: 'token_usage', unlimited_quota: false, total_available: 2500,
    expires_at: Math.floor(Date.now() / 1000) + 120, model_limits_enabled: true, model_limits: { 'fixture-chat': true },
  }
  const calls = []
  const realFetch = globalThis.fetch
  let redeem
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const address = new URL(url)
    if (address.origin !== 'https://ai.caileme.top') return realFetch(url, options)
    if (address.pathname === '/.well-known/newapi-auth.json') return Response.json({
      spec_version: '0.1', issuer: address.origin, api_base: address.origin + '/v1',
      authorization_endpoint: address.origin + '/authorize', token_endpoint: address.origin + '/siwna/token',
      profiles_supported: ['lite', 'pkce'], code_challenge_methods_supported: ['S256'],
    })
    if (address.pathname === '/siwna/token') {
      redeem = JSON.parse(options.body)
      return Response.json({ api_key: fixtureKey, api_base: address.origin + '/v1', unlimited_quota: false,
        remaining_quota: 1, expires_at: quota.expires_at })
    }
    assert.equal(options.headers.authorization, `Bearer ${fixtureKey}`)
    assert.equal(options.redirect, 'error')
    if (address.pathname === '/v1/models') return Response.json({ data: [{ id: 'fixture-chat' }] })
    if (new URL(url).pathname === '/api/usage/token/') return Response.json({ data: quota })
    assert.equal(new URL(url).pathname, '/v1/chat/completions')
    calls.push(JSON.parse(options.body))
    return Response.json({ choices: [{ message: { content: 'Hello from the fixture.' } }] })
  })
  const host = await startHost(t, await fixtureDirectory(t))
  host.authenticate('carrier')
  const mock = t.mock.method(os, 'networkInterfaces', () => ({
    en0: [{ address: '127.0.0.1', family: 'IPv4', internal: false }],
  }))
  syncBuiltinESMExports()
  let room
  try {
    const opened = await expectJson(host.desktop('open', {}))
    room = opened.room
  } finally {
    mock.mock.restore()
    syncBuiltinESMExports()
  }
  const input = { roomId: room.id, key: fixtureKey, model: 'fixture-chat' }
  assert.equal((await host.desktop('model-chat/open', input, { cookie: '' })).status, 401)
  assert.equal((await expectJson(host.desktop('model-chat/open', input, { cookie: 'fixture-share' }), 403)).error, 'owner-required')
  assert.equal((await expectJson(host.desktop('model-chat/open', { ...input, model: bannedModel }), 400)).error, 'caileme-model-denied')
  quota.unlimited_quota = true
  assert.equal((await expectJson(host.desktop('model-chat/open', input), 400)).error, 'caileme-token-needs-limits')
  quota.unlimited_quota = false
  const savedExpiry = quota.expires_at
  quota.expires_at = 0
  assert.equal((await expectJson(host.desktop('model-chat/open', input), 400)).error, 'caileme-token-needs-limits')
  quota.expires_at = savedExpiry
  const { login } = await expectJson(host.desktop('model-chat/caileme-login/start', { roomId: room.id, budget: 1 }))
  assert.equal(login.status, 'waiting')
  const authorization = new URL(login.url)
  assert.equal(authorization.origin + authorization.pathname, 'https://ai.caileme.top/authorize')
  assert.equal(authorization.searchParams.get('profile'), 'pkce')
  assert.equal(authorization.searchParams.get('default_quota'), '1')
  const callback = new URL(authorization.searchParams.get('redirect_uri'))
  callback.searchParams.set('state', 'wrong-state')
  assert.equal((await realFetch(callback)).status, 400)
  assert.equal(redeem, undefined)
  callback.searchParams.set('state', authorization.searchParams.get('state'))
  callback.searchParams.set('code', 'fixture-authorization-code')
  assert.equal((await realFetch(callback)).status, 200)
  assert.equal(redeem.code, 'fixture-authorization-code')
  assert.equal(redeem.redirect_uri, authorization.searchParams.get('redirect_uri'))
  const { createHash } = await import('node:crypto')
  assert.equal(createHash('sha256').update(redeem.code_verifier).digest('base64url'), authorization.searchParams.get('code_challenge'))
  const ready = await expectJson(host.desktop('model-chat/caileme-login?roomId=' + room.id))
  assert.deepEqual(ready.login, { status: 'ready', models: ['fixture-chat'] })
  const { share } = await expectJson(host.desktop('model-chat/open', { roomId: room.id, source: 'caileme', model: 'fixture-chat' }))
  assert.ok(!JSON.stringify(share).includes(fixtureKey))
  assert.match(share.qr, /^data:image\/svg\+xml/)
  assert.equal(share.expiresAt, quota.expires_at * 1000)
  const link = new URL(share.url)
  assert.equal(link.pathname, '/chat')
  assert.match(link.hash, /^#[a-f0-9]{48}$/)
  assert.equal(link.search, '')
  function browser(path, ticket, body) {
    return new Promise((resolve, reject) => {
      const request = httpRequest({
        hostname: link.hostname, port: link.port, path, method: body ? 'POST' : 'GET',
        headers: { host: link.host, 'x-nextseat-chat': ticket, 'content-type': 'application/json' },
      }, async (response) => {
        try {
          const buffers = []
          for await (const chunk of response) buffers.push(chunk)
          resolve(new Response(Buffer.concat(buffers), { status: response.statusCode, headers: response.headers }))
        } catch (error) { reject(error) }
      })
      request.once('error', reject)
      request.end(body && JSON.stringify(body))
    })
  }
  const page = await browser('/chat', '')
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<textarea/)
  assert.equal((await browser('/chat/state', new URL(room.joinUrl).searchParams.get('k'))).status, 410)
  const ticket = link.hash.slice(1)
  assert.equal((await expectJson(browser('/chat/state', ticket))).remaining, 2500)
  assert.equal((await expectJson(browser('/chat/send', ticket, { messages: [{ role: 'system', content: 'Hi' }] }), 400)).error, 'chat-invalid-message')
  const message = { messages: [{ role: 'user', content: 'Hi' }], model: bannedModel }
  assert.equal((await expectJson(browser('/chat/send', ticket, message))).reply, 'Hello from the fixture.')
  assert.equal(calls[0].model, 'fixture-chat')
  quota.total_available = 0
  assert.equal((await expectJson(browser('/chat/send', ticket, message), 402)).error, 'chat-quota-used')
  assert.equal(calls.length, 1)
  quota.total_available = 1000
  assert.equal((await expectJson(browser('/chat/send', ticket, message), 402)).error, 'chat-quota-used')
  await expectJson(host.desktop('model-chat/stop', { roomId: room.id }))
  assert.equal((await browser('/chat/state', ticket)).status, 410)
  quota.expires_at = savedExpiry
  const reopened = await expectJson(host.desktop('model-chat/open', input))
  const reopenedTicket = new URL(reopened.share.url).hash.slice(1)
  quota.expires_at = Math.floor(Date.now() / 1000) - 1
  assert.equal((await expectJson(browser('/chat/send', reopenedTicket, message), 410)).error, 'chat-ended')
  await expectJson(host.desktop('close', { roomId: room.id }))
  assert.equal((await browser('/chat/state', reopenedTicket)).status, 410)
})

test('keeps desktop drafts and private shares bound to their destination', async (t) => {
  const directory = await fixtureDirectory(t)
  const host = await startHost(t, directory)
  const skill = join(directory, 'share-test-skill')
  const plugin = join(directory, 'share-test-plugin')
  await Promise.all([mkdir(skill), mkdir(plugin)])
  const skillDoc = join(skill, 'SKILL.md')
  await writeFile(skillDoc, '---\nname: share-test-skill\ndescription: Test skill\n---\nShare test\n')
  await writeFile(join(plugin, 'package.json'), JSON.stringify({ name: 'share-test-plugin', version: '1.0.0' }))
  host.skills.push({ name: 'share-test-skill', path: skillDoc })
  host.bundles.push({ name: 'share-test-plugin', version: '1.0.0', installed: true, installTarget: { spec: `link:${plugin}` } })
  host.authenticate('carrier')
  const { desktop, mobile, upload } = host
  const { room } = await expectJson(desktop('open', { name: 'Workshop', keepExisting: true }))
  assert.ok(room.id)
  assert.equal((await expectJson(mobile('state'))).room.id, room.id)
  assert.equal((await expectJson(desktop('open', { name: 'Other', keepExisting: true }), 409)).error, 'room-already-open')
  assert.equal((await expectJson(desktop('room-relay', { roomId: room.id, enabled: false }))).relay.state, 'idle')

  const send = 'remote-inbox/send'
  const note = { kind: 'note', text: 'Only in the paired computer inbox' }
  assert.equal((await desktop(send, note, { cookie: '' })).status, 401)
  assert.equal((await desktop(send, note, { 'x-dsh-nearby': '' })).status, 403)
  const { item: privateNote } = await expectJson(desktop(send, note))
  const { item: privateCard } = await expectJson(desktop(send, { kind: 'card', title: 'Private', body: 'Inbox prompt', tags: 'draft' }))
  const { code } = await expectJson(desktop('export-plugins', { names: ['example-dsh-addon'] }))
  const { item: privatePack } = await expectJson(desktop(send, { kind: 'pack', code }))
  const { item: privateSkill } = await expectJson(desktop(send, { kind: 'skill', name: 'share-test-skill' }))
  const { item: privatePlugin } = await expectJson(desktop(send, { kind: 'plugin', name: 'share-test-plugin' }))
  const inbox = (await expectJson(mobile('state'))).inbox
  const privateItems = [privateNote, privateCard, privatePack, privateSkill, privatePlugin]
  assert.deepEqual(inbox.items.map(({ id }) => id).sort(), privateItems.map(({ id }) => id).sort())
  assert.ok(inbox.items.every((item) => item.dir === 'to-inbox'))
  const privateDetails = await expectJson(desktop('remote-inbox/item?id=' + privateCard.id))
  assert.equal(privateDetails.item.card.body, 'Inbox prompt')
  const packDetails = await expectJson(desktop('remote-inbox/item?id=' + privatePack.id))
  assert.equal(packDetails.item.pack.code, code)
  for (const { id } of [privateSkill, privatePlugin]) {
    const archive = await desktop('remote-inbox/file?id=' + id)
    assert.equal(archive.status, 200)
    assert.equal(Buffer.from(await archive.arrayBuffer()).subarray(0, 4).toString('hex'), '504b0304')
  }

  const roomId = room.id
  const body = 'This room can read the whole prompt. '.repeat(20).trim()
  const { item: card } = await expectJson(desktop('share-card', { roomId, title: 'Workshop prompt', body }))
  const details = 'item?' + new URLSearchParams({ id: card.id, roomId })
  assert.equal((await desktop(details, undefined, { cookie: '' })).status, 401)
  assert.equal((await expectJson(desktop(details))).item.card.body, body)
  const bytes = Buffer.from('Workshop handout')
  const { item: file } = await expectJson(upload('handout.txt', bytes, roomId))
  const saved = await desktop('file?' + new URLSearchParams({ id: file.id, roomId }))
  assert.deepEqual(Buffer.from(await saved.arrayBuffer()), bytes)
  const guest = new URL(`/api/room/${room.code}/state`, room.joinUrl)
  guest.hostname = '127.0.0.1'
  guest.search = new URL(room.joinUrl).search
  const corsCheck = await fetch(guest)
  assert.equal(corsCheck.headers.get('access-control-allow-origin'), '*')
  const visitorState = await expectJson(fetch(guest))
  assert.equal(visitorState.room.maxFileBytes, 2 * 1024 ** 3)
  assert.deepEqual(visitorState.items.map(({ id }) => id), [file.id, card.id])

  await expectJson(desktop('close', { roomId }))
  assert.equal((await expectJson(desktop('note', { roomId, text: 'Old draft' }), 409)).error, 'room-changed')
  assert.equal((await expectJson(fetch(guest), 410)).error, 'closed')
  const { room: reopened } = await expectJson(desktop('open', { name: 'New workshop', keepExisting: true }))
  assert.notEqual(reopened.id, roomId)
  assert.notEqual(reopened.joinUrl, room.joinUrl)
  assert.equal((await expectJson(desktop('close', { roomId }), 409)).error, 'room-changed')
  assert.equal((await expectJson(desktop('room-relay', { roomId, enabled: false }), 409)).error, 'room-changed')
  assert.equal((await expectJson(desktop(details), 409)).error, 'room-changed')
  assert.equal((await expectJson(upload('old.txt', bytes, roomId), 409)).error, 'room-changed')
  assert.equal((await expectJson(fetch(guest), 410)).error, 'closed')
  assert.equal((await expectJson(desktop('state'))).room.items.length, 0)
  assert.equal((await expectJson(desktop('remote-inbox'))).itemCount, privateItems.length)
})

test('resumes room, inbox, library, and guest downloads without crossing their access rules', async (t) => {
  const host = await startHost(t, await fixtureDirectory(t))
  host.authenticate('carrier')
  const { desktop, upload, uploadLibrary } = host
  const { room } = await expectJson(desktop('open', { name: 'File transfers' }))
  assert.equal((await expectJson(desktop('library/state'))).maxFileBytes, null)
  const bytes = Buffer.from('0123456789')
  const share = (await expectJson(upload('room.txt', bytes, room.id))).item
  const inbox = (await expectJson(upload('inbox.txt', bytes))).item
  const { item, version } = await expectJson(uploadLibrary('library.txt', bytes, { workspace: 'local' }))
  const guest = new URL(`/api/room/${room.code}/download/${share.id}`, room.joinUrl)
  guest.hostname = '127.0.0.1'
  guest.search = new URL(room.joinUrl).search
  const roomFile = 'file?' + new URLSearchParams({ id: share.id, roomId: room.id })
  const inboxFile = 'remote-inbox/file?id=' + inbox.id
  const libraryFile = 'library/file?' + new URLSearchParams({ id: item.id, versionId: version.id, fileId: version.files[0].id })
  for (const file of [roomFile, inboxFile, libraryFile]) {
    assert.equal((await desktop(file, undefined, { cookie: '', range: 'bytes=2-' })).status, 401)
  }
  for (const read of [
    ...[roomFile, inboxFile, libraryFile].map((file) => (headers) => desktop(file, undefined, headers)),
    (headers) => fetch(guest, { headers }),
  ]) {
    const tail = await read({ range: 'bytes=-3' })
    assert.equal(tail.status, 206)
    assert.equal(tail.headers.get('accept-ranges'), 'bytes')
    assert.equal(tail.headers.get('content-range'), 'bytes 7-9/10')
    assert.equal(await tail.text(), '789')
    const etag = tail.headers.get('etag')
    assert.ok(etag)
    const segment = await read({ range: 'bytes=2-4', 'if-range': etag })
    assert.equal(segment.status, 206)
    assert.equal(await segment.text(), '234')
    const replaced = await read({ range: 'bytes=4-', 'if-range': '"old-file"' })
    assert.equal(replaced.status, 200)
    assert.deepEqual(Buffer.from(await replaced.arrayBuffer()), bytes)
    const outside = await read({ range: 'bytes=10-' })
    assert.equal(outside.status, 416)
    assert.equal(outside.headers.get('content-range'), 'bytes */10')
    assert.equal(await outside.text(), '')
  }
  const expired = new URL(guest)
  expired.search = ''
  assert.equal((await fetch(expired, { headers: { range: 'bytes=2-' } })).status, 403)
  await expectJson(desktop('close', { roomId: room.id }))
  assert.equal((await fetch(guest, { headers: { range: 'bytes=2-' } })).status, 410)
})

test('limits guest uploads by actual streamed bytes and reports disk write failures', async (t) => {
  const host = await startHost(t, await fixtureDirectory(t))
  host.authenticate('carrier')
  const { desktop, upload, uploadLibrary } = host
  const { room } = await expectJson(desktop('open', { name: 'Guest transfer checks' }))
  const guest = new URL(room.joinUrl)
  const guestRequest = (action, fields = {}, options) => {
    const url = new URL(`/api/room/${room.code}/${action}`, guest)
    url.hostname = '127.0.0.1'
    url.search = guest.search
    for (const [name, value] of Object.entries(fields)) url.searchParams.set(name, value)
    return fetch(url, options)
  }
  const guestState = async () => await expectJson(guestRequest('state'))
  const start = (size) => guestRequest('upload-init', {}, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'chunks.txt', size }),
  })
  const chunk = (up, i, ...parts) => guestRequest('upload-chunk', { up, i }, {
    method: 'POST', body: Readable.from(parts.map((part) => Buffer.from(part))), duplex: 'half',
  })
  const finish = (up) => guestRequest('upload-finish', { up }, { method: 'POST' })
  const advertised = await guestState()
  assert.equal(advertised.room.directUpload, true)
  assert.equal(advertised.room.maxFileBytes, 2 * 1024 ** 3)
  await expectJson(start(advertised.room.maxFileBytes + 1), 413)
  const { uploadId } = await expectJson(start(5))
  assert.equal((await expectJson(chunk(uploadId, 0, 'abc', 'd'))).received, 4)
  await expectJson(finish(uploadId), 400)
  await expectJson(chunk(uploadId, 1, 'ef'), 413)
  await expectJson(finish(uploadId), 404)
  assert.equal((await guestState()).items.length, 0)

  const next = (await expectJson(start(5))).uploadId
  assert.equal((await expectJson(chunk(next, 0, 'ab', 'c'))).received, 3)
  assert.equal((await expectJson(chunk(next, 1, 'de'))).received, 5)
  const { item } = await expectJson(finish(next))
  assert.equal(await (await guestRequest('download/' + item.id)).text(), 'abcde')

  const fs = require('node:fs')
  const writer = fs.createWriteStream
  const disk = t.mock.method(fs, 'createWriteStream', (path, options) => {
    if (!path.endsWith('-full.bin.part')) return writer(path, options)
    return new Writable({
      write(_data, _encoding, callback) {
        callback(Object.assign(new Error('The test volume is full'), { code: 'ENOSPC' }))
      },
    })
  })
  syncBuiltinESMExports()
  try {
    const bytes = 'attachment to a full disk'
    const guestFailure = guestRequest('upload', { name: 'full.bin' }, { method: 'POST', body: bytes })
    assert.match((await expectJson(guestFailure, 507)).error, /磁盘空间不足/)
    const data = Buffer.from(bytes)
    assert.equal((await expectJson(upload('full.bin', data, room.id), 507)).error, 'disk-full')
    assert.equal((await expectJson(upload('full.bin', data), 507)).error, 'disk-full')
    assert.equal((await expectJson(uploadLibrary('full.bin', data, { workspace: 'local' }), 507)).error, 'disk-full')
  } finally {
    disk.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal((await guestState()).items.length, 1)
  assert.equal((await expectJson(desktop('remote-inbox'))).items.length, 0)
  assert.equal((await expectJson(desktop('library/state'))).events.length, 0)
})

test('shares only a confirmed library version and selected messages, preserving the private history', async (t) => {
  const directory = await fixtureDirectory(t)
  const workspacePath = join(await realpath(directory), 'workshop')
  const workspace = 'fixture-workspace'
  const sessionId = 'fixture-workshop-session'
  const handout = join(workspacePath, 'handout.md')
  await mkdir(workspacePath)

  const title = 'Workshop planning'
  const selectedText = 'Please keep the first exercise under ten minutes.'
  const omittedText = 'This other discussion stays in the session.'
  const events = [
    { type: 'session/title', data: { title } },
    { type: 'user/message', surfaceOp: 'append', data: {
      id: 'user-1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: omittedText }],
    } },
    { type: 'assistant/message', surfaceOp: 'append', data: {
      turn: 1, step: 1, stream: [], message: {
        id: 'assistant-1', role: 'assistant', source: { kind: 'model' }, content: [{ type: 'text', text: selectedText }],
      },
    } },
  ].map((event, seq) => ({ ...event, seq, time: Date.now() }))
  const session = { id: sessionId, header: { cwd: workspacePath } }
  const services = {
    sessionTitle: { get: () => ({ title }) },
    workspaceRegistry: { list: () => [{ id: workspace, path: workspacePath, title: 'Workshop', sessionIds: [sessionId] }] },
    sessionQuery: {
      async observeSession(id) {
        assert.equal(id, sessionId)
        return { header: session, events, [Symbol.dispose]() {} }
      },
      async readEvent({ sessionId: id, seq }) {
        assert.equal(id, sessionId)
        return { session, target: events.find((event) => event.seq === seq) }
      },
    },
    workspaceFiles: {
      async scopeOf() { return { cwd: workspacePath } },
      async stat(_scope, path) { return { absolutePath: path } },
    },
    fs: { processPathFromHostPath: (path) => path, resolve: async (path) => path, processPath: (path) => path },
  }
  const host = await startHost(t, directory, services)
  const readLibrary = (path, body, headers) => expectJson(host.desktop('library/' + path, body, headers))
  assert.equal((await host.desktop('library/state')).status, 403)
  host.authenticate('carrier')
  assert.equal((await host.desktop('library/state', undefined, { cookie: '' })).status, 401)
  assert.equal((await host.desktop('library/state', undefined, { cookie: 'fixture-share' })).status, 403)
  assert.equal((await host.mobile('library/state')).status, 404)
  assert.equal((await host.desktop('library/auto', { workspace, enabled: true }, { 'x-dsh-nearby': '' })).status, 403)

  const workspaceState = async () => (await readLibrary('state')).workspaces.find((entry) => entry.id === workspace)
  assert.equal((await workspaceState()).automatic, true)
  await readLibrary('auto', { workspace, enabled: false })
  assert.equal((await workspaceState()).automatic, false)
  await readLibrary('auto', { workspace, enabled: true })
  assert.equal((await workspaceState()).automatic, true)
  const store = createLibraryStore(join(directory, '.dsh', 'storages', 'dsh_nearby', 'library'))
  const legacy = await store.save({ workspace, kind: 'note', title, text: selectedText,
    source: { type: 'session', sessionId, seq: 2, messageId: 'assistant-1' } })
  const scoped = await readLibrary('state?' + new URLSearchParams({ workspace, sessionId }))
  assert.deepEqual(scoped.events, [])
  assert.equal(scoped.suggestions, undefined)
  assert.equal((await host.desktop('library/item?id=' + legacy.item.id)).status, 404)
  assert.equal((await host.desktop('library/message', { sessionId, seq: 2 })).status, 404)

  async function deliver(contents, turn) {
    await writeFile(handout, contents)
    const seq = events.length
    const event = { seq, time: Date.now(), type: 'deliverables/presented', data: {
      turn, callId: 'present-' + turn, files: [{ path: handout, description: 'Workshop handout' }],
    } }
    events.push(event)
    await host.emit('session/event', session, event)
    await host.emit('session/flush', session)
    for (let attempt = 0; attempt < 100; attempt++) {
      const state = await readLibrary('state?' + new URLSearchParams({ workspace, sessionId }))
      const saved = state.events.find((entry) => entry.source?.seq === seq && entry.versionId)
      if (saved) return saved
      await new Promise((resolve) => setTimeout(resolve, 15))
    }
    assert.fail('The presented handout did not appear in the library timeline')
  }

  const firstCopy = '# Workshop handout\nThe original exercise.'
  const first = await deliver(firstCopy, 1)
  const manual = await expectJson(host.uploadLibrary('private.txt', Buffer.from('Private attachment')))
  const mobileState = await expectJson(host.mobile('state'))
  const { room } = await expectJson(host.desktop('open', { name: 'Workshop room', keepExisting: true }))
  const messages = [{ sessionId, seq: 2 }]
  const entries = [{ id: first.itemId, versionId: first.versionId }]
  const { preview } = await readLibrary('preview', { roomId: room.id, entries: [{ ...entries[0], includeSource: true }], messages })
  assert.equal(preview.entries[0].version, 1)
  assert.equal(preview.entries[0].excerpt, undefined)
  assert.deepEqual(preview.messages.map(({ text }) => text), [selectedText])
  assert.equal(preview.room.id, room.id)
  assert.equal((await expectJson(host.desktop('state'))).room.items.length, 0)

  const revision = await deliver('# Workshop handout\nRevised exercise.', 2)
  assert.equal(revision.itemId, first.itemId)
  assert.notEqual(revision.versionId, first.versionId)
  const [{ item }, retry] = await Promise.all([
    readLibrary('share', { previewId: preview.id }), readLibrary('share', { previewId: preview.id }),
  ])
  assert.equal(item.id, retry.item.id)
  assert.equal((await expectJson(host.desktop('state'))).room.items.length, 1)

  const invitation = new URL(room.joinUrl)
  const guest = (path) => {
    const url = new URL(`/api/room/${room.code}/${path}`, invitation)
    url.hostname = '127.0.0.1'
    url.searchParams.set('k', invitation.searchParams.get('k'))
    return url
  }
  const { shared } = await expectJson(fetch(guest('item/' + item.id)))
  assert.deepEqual(shared.messages.map(({ text }) => text), [selectedText])
  assert.equal(shared.entries[0].version, 1)
  const serialized = JSON.stringify(shared)
  for (const hidden of [sessionId, workspacePath, first.itemId, first.versionId, manual.item.id, omittedText]) {
    assert.ok(!serialized.includes(hidden))
  }
  const { id: fileId } = shared.entries[0].files[0]
  const download = guest(`download/${item.id}?${new URLSearchParams({ fileId })}`)
  assert.equal(await (await fetch(download)).text(), firstCopy)
  assert.equal((await fetch(guest(`download/${item.id}?fileId=${manual.version.files[0].id}`))).status, 404)
  const target = { hostId: mobileState.hostId, scope: 'room', roomId: room.id }
  assert.deepEqual((await expectJson(host.mobile(itemPath('item', target, item.id)))).item.shared, shared)
  const savedOnPhone = await expectJson(host.mobile('download?' + new URLSearchParams({ ...target, id: item.id, fileId })))
  assert.equal(Buffer.from(savedOnPhone.base64, 'base64').toString(), firstCopy)

  const { preview: messageOnly } = await readLibrary('preview', { roomId: room.id, messages })
  const [{ item: sent }, duplicate] = await Promise.all([
    readLibrary('share', { previewId: messageOnly.id }), readLibrary('share', { previewId: messageOnly.id }),
  ])
  assert.equal(sent.id, duplicate.item.id)
  assert.equal((await expectJson(host.desktop('state'))).room.items.length, 2)
  const excerpt = (await expectJson(fetch(guest('item/' + sent.id)))).shared
  assert.deepEqual(excerpt.entries, [])
  assert.deepEqual(excerpt.messages.map(({ text }) => text), [selectedText])
  assert.equal((await host.desktop('library/history?id=' + sent.id)).status, 404)
  const historyBeforeClose = await readLibrary('state')
  assert.ok(!JSON.stringify(historyBeforeClose).includes(selectedText))
  assert.equal(historyBeforeClose.events.filter(({ type }) => type === 'shared').length, 1)
  const persisted = JSON.parse(await readFile(join(directory, '.dsh', 'storages', 'dsh_nearby', 'library', 'index.json'), 'utf8'))
  assert.equal(persisted.items.find(({ id }) => id === legacy.item.id).versions[0].text, selectedText)
  assert.equal(persisted.shares.some(({ id }) => id === sent.id), false)
  assert.equal(JSON.stringify(persisted.shares).includes(selectedText), false)

  const { preview: stale } = await readLibrary('preview', { roomId: room.id, entries: [{ id: first.itemId, versionId: revision.versionId }] })
  await expectJson(host.desktop('close', { roomId: room.id }))
  assert.equal((await fetch(download)).status, 410)
  assert.equal((await expectJson(host.desktop('library/share', { previewId: stale.id }), 409)).error, 'room-changed')
  await host.stop()

  const reloaded = await startHost(t, directory, services)
  reloaded.authenticate('carrier')
  const { share } = await expectJson(reloaded.desktop('library/history?id=' + item.id))
  assert.deepEqual(share.snapshot, { ...shared, messages: [] })
  assert.deepEqual(share.entries, entries)
  const oldVersion = await expectJson(reloaded.desktop('library/item?' + new URLSearchParams(entries[0])))
  assert.equal(oldVersion.version.source.sessionId, sessionId)
  assert.equal(oldVersion.version.source.seq, first.source.seq)
  const historyFile = await reloaded.desktop('library/history-file?' + new URLSearchParams({ id: item.id, fileId }))
  assert.equal(await historyFile.text(), firstCopy)

  const { hostId } = await expectJson(reloaded.mobile('state'))
  const { code } = await expectJson(reloaded.desktop('library/mobile-access', { action: 'issue' }))
  const { token } = await expectJson(reloaded.mobile('library/unlock', { hostId, code }))
  const phoneLibrary = (route, fields) => expectJson(reloaded.mobile('library/' + route, { hostId, token, ...fields }))
  const mobileTimeline = await phoneLibrary('list', { workspace, q: 'Workshop handout' })
  assert.ok(mobileTimeline.events.some((entry) => entry.shareId === item.id && entry.versionId === first.versionId))
  assert.ok(mobileTimeline.events.some((entry) => entry.versionId === revision.versionId))
  const mobileHistory = await phoneLibrary('history', { id: item.id })
  assert.deepEqual(mobileHistory.share.snapshot, { ...shared, messages: [] })
  assert.deepEqual(mobileHistory.share.room, { code: room.code, name: room.name })
  assert.equal(mobileTimeline.events.find(({ versionId }) => versionId === first.versionId).fileName, 'handout.md')
  assert.deepEqual((await phoneLibrary('list', { workspace, q: selectedText })).events, [])
  assert.equal((await reloaded.mobile('library/item', { hostId, token, id: legacy.item.id })).status, 404)
  const savedHistory = await phoneLibrary('history-download', { id: item.id, fileId })
  assert.equal(Buffer.from(savedHistory.base64, 'base64').toString(), firstCopy)
  const mobileVersion = await phoneLibrary('item', entries[0])
  assert.equal(mobileVersion.version.source.seq, first.source.seq)
  assert.deepEqual(mobileVersion.item.versions.map(({ number }) => number).sort(), [1, 2])
  const oldLibraryFile = await phoneLibrary('download', { ...entries[0], fileId: mobileVersion.version.files[0].id })
  assert.equal(Buffer.from(oldLibraryFile.base64, 'base64').toString(), firstCopy)
  for (const privateValue of [sessionId, workspacePath, token]) {
    assert.ok(!JSON.stringify({ mobileTimeline, mobileHistory, mobileVersion }).includes(privateValue))
  }
})

test('archives the selected installed skill and local plugin without opening a room', async (t) => {
  const directory = await fixtureDirectory(t)
  const host = await startHost(t, directory)
  host.authenticate('carrier')
  const skillDir = join(directory, 'handout-builder')
  const skillPath = join(skillDir, 'SKILL.md')
  const skill = '---\nname: handout-builder\ndescription: Builds workshop handouts\n---\n# Workshop handouts\n'
  const pluginDir = join(directory, 'local-plugin-folder')
  const plugin = { name: 'workshop-addon', version: '1.0.0', dsh: { bundle: { patch: './cordis.patch.yml' } } }
  await mkdir(skillDir)
  await mkdir(join(pluginDir, 'node_modules'), { recursive: true })
  await Promise.all([
    writeFile(skillPath, skill),
    writeFile(join(pluginDir, 'package.json'), JSON.stringify(plugin)),
    writeFile(join(pluginDir, 'cordis.patch.yml'), '[]\n'),
    writeFile(join(pluginDir, 'node_modules', 'dependency.txt'), 'Not part of the plugin'),
  ])
  host.skills.push({ name: 'Handout builder', description: 'Workshop handouts', path: skillPath })
  host.bundles.push({ name: plugin.name, version: plugin.version, installed: true, source: `link:${pluginDir}` })

  const save = (catalog, name, status) => expectJson(host.desktop('library/save', { catalog, name }, status === 403 ? { cookie: 'fixture-share' } : {}), status)
  assert.equal((await save('skill', 'handout-build', 404)).error, 'skill-not-found')
  assert.equal((await save('plugin', 'local-plugin-folder', 404)).error, 'plugin-not-found')
  assert.equal((await save('skill', 'handout-builder', 403)).error, 'owner-required')
  const { skills } = await expectJson(host.desktop('skills'))
  const firstSelector = skills.find(({ id }) => id === 'handout-builder').catalogId
  const savedSkill = await save('skill', firstSelector)
  assert.equal((await save('skill', 'handout-builder')).item.id, savedSkill.item.id)
  const secondDir = join(directory, 'other-scope', 'handout-builder')
  const secondPath = join(secondDir, 'SKILL.md')
  const secondSkill = '---\nname: slides-builder\ndescription: Builds workshop slides\n---\n# Workshop slides\n'
  await mkdir(secondDir, { recursive: true })
  await writeFile(secondPath, secondSkill)
  host.skills.push({ name: 'Slides builder', description: 'Workshop slides', path: secondPath })
  const after = await expectJson(host.desktop('skills'))
  const secondSelector = after.skills.find(({ name }) => name === 'Slides builder').catalogId
  assert.notEqual(firstSelector, secondSelector)
  assert.equal((await save('skill', 'handout-builder', 404)).error, 'skill-not-found')
  const savedSecond = await save('skill', secondSelector)
  assert.notEqual(savedSkill.item.id, savedSecond.item.id)
  const savedPlugin = await save('plugin', plugin.name)
  const { items } = await expectJson(host.desktop('library/state'))
  assert.deepEqual(items.map(({ kind }) => kind).sort(), ['plugin', 'skill', 'skill'])

  async function archive({ item, version }) {
    const file = version.files[0]
    const response = await host.desktop('library/file?' + new URLSearchParams({ id: item.id, versionId: version.id, fileId: file.id }))
    assert.equal(response.status, 200)
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(bytes.length, file.size)
    const path = join(directory, file.name)
    await writeFile(path, bytes)
    return path
  }
  assert.equal((await execFile('unzip', ['-p', await archive(savedSkill), 'SKILL.md'])).stdout, skill)
  assert.equal((await execFile('unzip', ['-p', await archive(savedSecond), 'SKILL.md'])).stdout, secondSkill)
  const pluginArchive = await archive(savedPlugin)
  assert.deepEqual(JSON.parse((await execFile('unzip', ['-p', pluginArchive, 'package.json'])).stdout), plugin)
  assert.doesNotMatch((await execFile('unzip', ['-Z1', pluginArchive])).stdout, /node_modules/)
  assert.equal((await expectJson(host.desktop('state'))).room, null)
  assert.deepEqual(host.changes, [])
})

test('requires a separate, revocable mobile grant for the private library', async (t) => {
  const directory = await fixtureDirectory(t)
  const host = await startHost(t, directory)
  const { hostId } = await expectJson(host.mobile('state'))
  const action = 'library/mobile-access'
  const issue = { action: 'issue' }
  assert.equal((await expectJson(host.desktop(action, issue), 403)).error, 'owner-required')
  host.authenticate('carrier')
  assert.equal((await host.desktop(action, issue, { cookie: '' })).status, 401)
  assert.equal((await expectJson(host.desktop(action, issue, { cookie: 'fixture-share' }), 403)).error, 'owner-required')
  assert.equal((await expectJson(host.desktop(action, issue, { 'x-dsh-nearby': '' }), 403)).error, 'forbidden')
  assert.equal((await expectJson(host.mobile('library/list', { hostId }), 403)).error, 'library-access-required')
  assert.equal((await expectJson(host.mobile('library/list'), 405)).error, 'method-not-allowed')
  assert.equal((await host.mobile('library/save', { hostId })).status, 404)

  const { code: oldCode } = await expectJson(host.desktop(action, issue))
  const { code, expiresAt } = await expectJson(host.desktop(action, issue))
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
  assert.ok(expiresAt > Date.now())
  const unlock = (value, status = 200) => expectJson(host.mobile('library/unlock', { hostId, code: value }), status)
  assert.equal((await unlock(oldCode, 403)).error, 'library-code-invalid')
  const { token } = await unlock(code.toLowerCase().replace('-', ' '))
  assert.equal((await unlock(code, 403)).error, 'library-code-invalid')
  assert.equal((await expectJson(host.mobile('library/list', { hostId: 'other-host', token }), 409)).error, 'host-changed')
  assert.equal((await expectJson(host.mobile('library/list', { hostId, token }, { cookie: 'fixture-share' }), 403)).error, 'owner-required')
  const variant = (token.endsWith('A') ? 'B' : 'A')
  assert.equal((await expectJson(host.mobile('library/list', { hostId, token: token.slice(0, -1) + variant }), 403)).error, 'library-access-required')
  assert.deepEqual((await expectJson(host.mobile('library/list', { hostId, token }))).events, [])

  const { code: rateCode } = await expectJson(host.desktop(action, issue))
  for (let attempt = 0; attempt < 5; attempt++) await unlock('INVALID', 403)
  await unlock(rateCode, 403)
  const { code: expiringCode, expiresAt: expires } = await expectJson(host.desktop(action, issue))
  const mockClock = t.mock.method(Date, 'now', () => expires)
  try {
    await unlock(expiringCode, 403)
  } finally {
    mockClock.mock.restore()
  }

  const { code: additional } = await expectJson(host.desktop(action, issue))
  const attempts = await Promise.all([1, 2].map(() => host.mobile('library/unlock', { hostId, code: additional })))
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 403])
  const [accepted, denied] = await Promise.all(attempts.map((res) => res.json()))
  const secondToken = (accepted.ok ? accepted : denied).token
  await host.stop()

  const reloaded = await startHost(t, directory)
  reloaded.authenticate('carrier')
  const { hostId: currentHost } = await expectJson(reloaded.mobile('state'))
  assert.deepEqual((await expectJson(reloaded.mobile('library/list', { hostId: currentHost, token }))).events, [])
  assert.deepEqual((await expectJson(reloaded.mobile('library/list', { hostId: currentHost, token: secondToken }))).events, [])
  const { code: outstanding } = await expectJson(reloaded.desktop(action, issue))
  await expectJson(reloaded.desktop(action, { action: 'revoke' }))
  const rejected = await Promise.all([token, secondToken].map((value) =>
    expectJson(reloaded.mobile('library/list', { hostId: currentHost, token: value }), 403)))
  assert.ok(rejected.every(({ error }) => error === 'library-access-required'))
  assert.equal((await expectJson(reloaded.mobile('library/unlock', { hostId: currentHost, code: outstanding }), 403)).error, 'library-code-invalid')
  const { code: fresh } = await expectJson(reloaded.desktop(action, issue))
  const freshGrant = await expectJson(reloaded.mobile('library/unlock', { hostId: currentHost, code: fresh }))
  const large = await expectJson(reloaded.uploadLibrary('large.bin', Buffer.alloc(8 * 1024 * 1024 + 1)))
  const result = await expectJson(reloaded.mobile('library/download', {
    hostId: currentHost, token: freshGrant.token, id: large.item.id, versionId: large.version.id, fileId: large.version.files[0].id,
  }), 413)
  assert.equal(result.error, 'too-large')
})

test('collects original work from one session with the configured model and the owner guard', async (t) => {
  const directory = await fixtureDirectory(t)
  const workspacePath = join(await realpath(directory), 'workshop')
  const workspace = 'collect-workspace'
  const sessionId = 'collect-workshop-session'
  const handout = join(workspacePath, 'robot-review.md')
  const editedBefore = join(workspacePath, 'edited-before-selection.md')
  const editedDuring = join(workspacePath, 'edited-during-selection.md')
  const handoutBody = '# Robot workshop\nCheck the fixture before the demonstration.\n'
  await mkdir(workspacePath)
  await Promise.all([handout, editedBefore, editedDuring].map((path) => writeFile(path, handoutBody)))
  const later = new Date(Date.now() + 60_000)
  await utimes(editedBefore, later, later)

  const note = '# Workshop decision\nReserve the first exercise for an independent fixture review.'
  const privateMessage = 'A synthetic user message outside the selection.'
  const events = []
  const append = (type, data, surfaceOp) => {
    const seq = events.length
    events.push({ seq, time: Date.now(), type, data, surfaceOp })
    return seq
  }
  const resultMessage = (text, turn) => append('assistant/message', {
    turn, message: { id: `assistant-${turn}`, role: 'assistant', source: { kind: 'model' }, content: [{ type: 'text', text }] },
  }, 'append')
  append('session/title', { title: 'Robot workshop' })
  append('user/message', { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: privateMessage }] }, 'append')
  const fileSeq = append('deliverables/presented', { turn: 1, callId: 'collect-file', files: [
    { path: handout, description: 'Review handout' }, { path: editedBefore }, { path: editedDuring },
  ] })
  resultMessage(note, 1)
  append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  resultMessage('A synthetic draft from an unfinished turn.', 2)
  append('turn/end', { turn: 2, reason: { kind: 'aborted' } })

  let selection
  let malformed = true
  let calls = 0
  const services = {
    workspaceRegistry: { list: () => [{ id: workspace, path: workspacePath, title: 'Workshop', sessionIds: [sessionId] }] },
    sessionQuery: {
      async observeSession(id) {
        assert.equal(id, sessionId)
        return { header: { id, cwd: workspacePath }, events, [Symbol.dispose]() {} }
      },
    },
    workspaceFiles: {
      async scopeOf() { return { cwd: workspacePath } },
      async stat(_scope, path) { return { absolutePath: path } },
    },
    fs: { processPathFromHostPath: (path) => path, resolve: async (path) => path, processPath: (path) => path },
    agentDefaultModel: { currentSelection: () => selection },
    llm: {
      async *stream(options) {
        calls++
        assert.equal(options.provider, selection.provider)
        assert.equal(options.model, selection.model)
        assert.equal(options.tools, undefined)
        const prompt = options.messages[0].content[0].text
        for (const hidden of [privateMessage, note, 'unfinished turn', workspacePath, sessionId, handoutBody]) {
          assert.ok(!prompt.includes(hidden))
        }
        const candidates = JSON.parse(prompt)
        assert.deepEqual(candidates.map(({ kind }) => kind), ['file', 'file'])
        assert.ok(candidates.some(({ excerpt }) => excerpt === 'Review handout'))
        assert.ok(!candidates.some(({ title }) => title === 'edited-before-selection.md'))
        const selected = candidates.map(({ id }) => id)
        const reply = JSON.stringify({ selected: [...selected, selected[0], 'invented'] })
        if (!malformed) {
          await writeFile(editedDuring, 'Replacement made after beginning model selection')
          await utimes(editedDuring, later, later)
        }
        yield { type: 'text-delta', text: malformed ? 'This is not a valid selection.' : reply }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const host = await startHost(t, directory, services)
  host.authenticate('carrier')
  const collect = (headers) => host.desktop('library/collect', { sessionId }, headers)
  const timeline = () => expectJson(host.desktop('library/state?' + new URLSearchParams({ sessionId })))
  assert.equal((await timeline()).collectionAvailable, false)
  assert.equal((await expectJson(collect(), 503)).error, 'collect-model-unavailable')
  selection = { provider: 'fixture-provider', model: 'fixture-model' }
  assert.equal((await timeline()).collectionAvailable, true)
  assert.equal((await collect({ cookie: 'fixture-share' })).status, 403)
  assert.equal((await collect({ 'x-dsh-nearby': '' })).status, 403)
  assert.equal((await host.mobile('library/collect', { sessionId })).status, 404)
  assert.equal(calls, 0)

  assert.equal((await expectJson(collect(), 502)).error, 'collect-model-failed')
  assert.deepEqual((await timeline()).events, [])
  malformed = false
  const result = await expectJson(collect())
  assert.deepEqual([result.scanned, result.imported, result.skipped, result.unavailable], [2, 1, 0, 1])
  const { events: saved } = await timeline()
  assert.equal(saved.length, 1)
  const [{ itemId, versionId, source }] = saved
  assert.equal(source.seq, fileSeq)
  const savedFile = await expectJson(host.desktop('library/item?' + new URLSearchParams({ id: itemId, versionId })))
  assert.equal(savedFile.version.source.fileIndex, 0)
  assert.equal(savedFile.version.source.sessionId, sessionId)
  const download = 'library/file?' + new URLSearchParams({
    id: savedFile.item.id, versionId: savedFile.version.id, fileId: savedFile.version.files[0].id,
  })
  assert.equal(await (await host.desktop(download)).text(), handoutBody)
  assert.equal((await expectJson(collect())).scanned, 0)
  assert.equal(calls, 2)
  assert.equal((await expectJson(host.desktop('state'))).room, null)
})

test('pinned shares reach one host, survive reload and stay out of guest rooms', async (t) => {
  const firstHome = await fixtureDirectory(t)
  const first = await startHost(t, firstHome)
  const second = await startHost(t, await fixtureDirectory(t))
  const { hostId, room } = await expectJson(first.mobile('state'))
  assert.equal(room, null)
  const target = { hostId, scope: 'inbox' }
  const card = { target, kind: 'card', title: 'Review checklist', body: 'Check the original and every attachment.\n'.repeat(20), tags: 'review, remote' }
  assert.equal((await expectJson(second.mobile('send', card), 409)).error, 'host-changed')
  assert.equal((await expectJson(second.mobile('state'))).inbox.itemCount, 0)
  assert.equal((await expectJson(first.mobile('send', { ...card, target: { hostId, scope: 'other' } }), 400)).error, 'bad-target')
  const { item } = await expectJson(first.mobile('send', card))
  assert.equal(item.dir, 'to-inbox')
  const details = await expectJson(first.mobile(itemPath('item', target, item.id)))
  assert.equal(details.item.card.body, card.body.trim())
  assert.deepEqual(details.item.card.tags, ['review', 'remote'])
  assert.equal(details.item.path, undefined)
  assert.equal((await expectJson(first.mobile('plugins'))).entries[0].name, 'example-dsh-addon')
  assert.equal((await first.mobile('skills')).status, 200)
  assert.equal((await expectJson(first.mobile('send', { target, kind: 'pack', names: ['not-installed'] }), 409)).error, 'plugin-list-changed')
  const pack = await expectJson(first.mobile('send', { target, kind: 'pack', names: ['example-dsh-addon'] }))
  const packDetails = await expectJson(first.mobile(itemPath('item', target, pack.item.id)))
  assert.match(packDetails.item.pack.code, /^NSP1-/)
  assert.equal(packDetails.item.pack.names[0], 'example-dsh-addon@1.2.3')
  const preview = await expectJson(first.desktop('preview-plugins', { code: packDetails.item.pack.code }))
  assert.equal(preview.rows[0].name, 'example-dsh-addon')
  assert.equal(preview.rows[0].action, 'skip')
  assert.equal((await expectJson(first.mobile('open', { name: 'Room A', hostId: 'other' }), 409)).error, 'host-changed')
  await expectJson(first.mobile('open', { name: 'Room A', hostId }))
  const active = (await expectJson(first.mobile('state'))).room
  const roomTarget = { hostId, scope: 'room', roomId: active.id }
  await expectJson(first.mobile('send', { target: roomTarget, kind: 'note', text: 'visible to the room' }))
  const joinUrl = new URL(active.joinUrl)
  const guestAddr = new URL(`/api/room/${active.code}/state`, joinUrl)
  guestAddr.hostname = '127.0.0.1'
  guestAddr.search = joinUrl.search
  const guest = await expectJson(fetch(guestAddr))
  assert.deepEqual(guest.items.map((entry) => entry.text), ['visible to the room'])
  assert.equal((await expectJson(first.mobile(itemPath('item', roomTarget, item.id)), 404)).error, 'not-found')
  const started = await expectJson(first.mobile('upload-start', { target: roomTarget, name: 'old-room.bin', size: 0 }))
  await expectJson(first.mobile('open', { name: 'Do not replace', hostId }), 409)
  await expectJson(first.mobile('close', { hostId, roomId: active.id }))
  await expectJson(first.mobile('open', { name: 'Room B', hostId }))
  assert.equal((await expectJson(first.mobile('send', { target: roomTarget, kind: 'note', text: 'stale' }), 409)).error, 'room-changed')
  assert.equal((await expectJson(first.mobile('upload-finish', { uploadId: started.uploadId }), 409)).error, 'room-changed')
  assert.equal((await expectJson(first.mobile('close', { hostId, roomId: active.id }), 409)).error, 'room-changed')
  assert.equal((await expectJson(first.mobile('state'))).room.items.length, 0)
  assert.equal((await expectJson(first.desktop('remote-inbox'))).itemCount, 2)
  await first.stop()

  const restarted = await startHost(t, firstHome)
  const reloaded = await expectJson(restarted.mobile('state'))
  assert.notEqual(reloaded.hostId, hostId)
  assert.equal(reloaded.room, null)
  assert.equal(reloaded.inbox.itemCount, 2)
  assert.equal((await expectJson(restarted.mobile('send', card), 409)).error, 'host-changed')
  assert.equal((await expectJson(restarted.desktop('remote-inbox/item?id=' + item.id))).item.card.body, card.body.trim())
  assert.equal((await expectJson(restarted.desktop('remote-inbox/import', { id: item.id }))).count, 1)
  assert.equal((await restarted.desktop('remote-inbox/remove', { id: item.id }, { 'x-dsh-nearby': '' })).status, 403)
  await expectJson(restarted.desktop('remote-inbox/remove', { id: item.id }))
  assert.equal((await expectJson(restarted.desktop('remote-inbox'))).itemCount, 1)
})

test('retries file chunks and concurrent finish without duplicating a share', async (t) => {
  const { mobile, desktop } = await startHost(t, await fixtureDirectory(t))
  const { hostId } = await expectJson(mobile('state'))
  const target = { hostId, scope: 'inbox' }
  const file = randomBytes(8 * 1024 * 1024)
  await expectJson(mobile('upload-start', { target, name: 'too-large', size: file.length + 1 }), 413)
  const { uploadId, partBytes } = await expectJson(mobile('upload-start', { target, name: '资料.bin', size: file.length }))
  await expectJson(mobile('upload-finish', { uploadId }), 409)
  await expectJson(mobile('upload-part', { uploadId, offset: partBytes, base64: 'AQ==' }), 409)
  for (let offset = 0; offset < file.length; offset += partBytes) {
    const bytes = file.subarray(offset, offset + partBytes)
    const data = { uploadId, offset, base64: bytes.toString('base64') }
    assert.equal((await expectJson(mobile('upload-part', data))).received, offset + bytes.length)
    if (offset === 0) {
      assert.equal((await expectJson(mobile('upload-part', data))).received, bytes.length)
      const different = Buffer.from(bytes)
      different[0] ^= 0xff
      await expectJson(mobile('upload-part', { ...data, base64: different.toString('base64') }), 409)
    }
  }
  const receipts = await Promise.all([1, 2].map(() => expectJson(mobile('upload-finish', { uploadId }))))
  assert.equal(receipts[0].item.id, receipts[1].item.id)
  assert.equal((await expectJson(desktop('remote-inbox'))).itemCount, 1)
  const id = receipts[0].item.id
  const downloaded = await expectJson(mobile(itemPath('download', target, id)))
  assert.equal(downloaded.name, '资料.bin')
  assert.deepEqual(Buffer.from(downloaded.base64, 'base64'), file)
  const desktopFile = await desktop('remote-inbox/file?id=' + id)
  assert.equal(desktopFile.status, 200)
  assert.deepEqual(Buffer.from(await desktopFile.arrayBuffer()), file)
  const cancelled = await expectJson(mobile('upload-start', { target, name: 'cancelled', size: 0 }))
  await expectJson(mobile('upload-cancel', { uploadId: cancelled.uploadId }))
  assert.equal((await expectJson(mobile('upload-finish', { uploadId: cancelled.uploadId }), 404)).error, 'upload-expired')
  await expectJson(desktop('remote-inbox/remove', { id }))
  await expectJson(mobile(itemPath('download', target, id)), 404)
})

async function installationStatus(host, hostId, id) {
  const path = 'install-requests?' + new URLSearchParams({ hostId })
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { requests } = await expectJson(host.mobile(path))
    const request = requests.find((entry) => entry.id === id)
    if (request && request.status !== 'running') return request
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail('The installation request did not finish')
}

async function zipFixture(t, files, link = false) {
  const directory = await fixtureDirectory(t)
  const source = join(directory, 'source')
  const archive = join(directory, 'fixture.zip')
  await mkdir(source)
  for (const [name, text] of Object.entries(files)) await writeFile(join(source, name), text)
  if (link) await symlink(Object.keys(files)[0], join(source, 'link'))
  await execFile('zip', ['-q', '-r', '-y', archive, '.'], { cwd: source })
  return readFile(archive)
}

test('manages room settings, participants and prompt receipts from the paired extension', async (t) => {
  const { mobile, desktop } = await startHost(t, await fixtureDirectory(t))
  const { hostId, features } = await expectJson(mobile('state'))
  assert.deepEqual(features, { manage: true, roomDetails: true, library: true, desktopUnlimitedFiles: true })
  const before = Date.now()
  await expectJson(mobile('open', { hostId, hostName: 'Share host', name: 'Studio', minutes: 35 }))
  const { room } = await expectJson(mobile('state'))
  assert.equal(room.name, 'Studio')
  assert.equal(room.hostName, 'Share host')
  assert.ok(room.expiresAt >= before + 35 * 60_000)
  assert.ok(room.urls.some(({ url }) => url === room.joinUrl))
  const origin = new URL(room.joinUrl)
  const joinRoom = new URL(`/api/room/${room.code}/join`, origin)
  joinRoom.hostname = '127.0.0.1'
  joinRoom.search = origin.search
  const visitor = await expectJson(fetch(joinRoom, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Visitor' }),
  }))
  assert.ok(visitor.guestId || visitor.id)
  assert.equal((await expectJson(mobile('state'))).room.participants[0].name, 'Visitor')
  const target = { hostId, scope: 'room', roomId: room.id }
  assert.equal((await expectJson(mobile('room-relay', { target, enabled: false }))).relay.state, 'idle')
  const { item: prompt } = await expectJson(mobile('send', { target, kind: 'card', title: 'A', body: 'Hello' }))
  const inbox = { hostId, scope: 'inbox' }
  const { item: other } = await expectJson(mobile('send', { target: inbox, kind: 'card', title: 'B', body: 'Hi' }))
  const imports = await Promise.all([
    expectJson(mobile('item-action', { target, id: prompt.id, action: 'import' })),
    expectJson(mobile('item-action', { target: inbox, id: other.id, action: 'import' })),
  ])
  assert.deepEqual(imports.map((entry) => entry.count).sort(), [1, 2])
  assert.ok(imports.every((entry) => !Object.hasOwn(entry, 'path')))
  assert.equal((await expectJson(mobile('item-action', { target, id: prompt.id, action: 'import' }))).duplicate, true)
  await expectJson(mobile('item-action', { target, id: prompt.id, action: 'remove' }), 400)
  await expectJson(mobile('item-action', { target: inbox, id: other.id, action: 'remove' }))
  assert.equal((await expectJson(desktop('remote-inbox'))).itemCount, 0)
})

test('validates received archives and requires a trusted-browser installation decision', async (t) => {
  const directory = await fixtureDirectory(t)
  const host = await startHost(t, directory)
  const { mobile, desktop, upload } = host
  const { hostId } = await expectJson(mobile('state'))
  const target = { hostId, scope: 'inbox' }
  const text = '---\nname: fixture-skill\ndescription: Test skill\n---\n# Example\n'
  const skillZip = await zipFixture(t, { 'SKILL.md': text })
  const linkedZip = await zipFixture(t, { 'SKILL.md': text }, true)
  const { item: invalid } = await expectJson(upload('link.zip', linkedZip))
  assert.equal((await expectJson(mobile('install-request', { target, kind: 'skill', id: invalid.id }), 400)).error, 'archive-invalid')
  const { item: skill } = await expectJson(upload('skill.zip', skillZip))
  const input = { target, kind: 'skill', id: skill.id }
  const { request } = await expectJson(mobile('install-request', input))
  const installed = join(directory, '.dsh', 'skills', 'fixture-skill', 'SKILL.md')
  assert.equal(request.title, 'fixture-skill')
  assert.equal(request.status, 'pending')
  assert.match(request.details.sha256, /^[a-f0-9]{64}$/)
  assert.equal((await expectJson(mobile('install-request', input))).request.id, request.id)
  assert.equal((await mobile('install-requests/decision', { id: request.id, approve: true })).status, 404)
  assert.equal((await desktop('install-requests/decision', { id: request.id, approve: true }, { 'x-dsh-nearby': '' })).status, 403)
  await assert.rejects(readFile(installed), { code: 'ENOENT' })
  const decisions = await Promise.all([1, 2].map(() => expectJson(desktop('install-requests/decision', { id: request.id, approve: true }))))
  assert.ok(decisions.every(({ request: item }) => ['running', 'succeeded'].includes(item.status)))
  const finished = await installationStatus(host, hostId, request.id)
  assert.equal(finished.status, 'succeeded', JSON.stringify(finished.result))
  assert.equal(await readFile(installed, 'utf8'), text)

  const pluginName = 'fixture-local-addon'
  const pluginZip = await zipFixture(t, {
    'package.json': JSON.stringify({ name: pluginName, version: '1.1.0', dsh: { bundle: { patch: './cordis.patch.yml' } } }),
    'cordis.patch.yml': '[]\n',
  })
  const { item: plugin } = await expectJson(upload('addon.zip', pluginZip))
  const installation = { target, kind: 'plugin', id: plugin.id }
  const { request: pending } = await expectJson(mobile('install-request', installation))
  assert.equal(pending.details.version, '1.1.0')
  assert.equal(host.changes.length, 0)
  assert.equal((await expectJson(mobile('install-cancel', { hostId, id: pending.id }))).request.status, 'cancelled')
  assert.equal((await expectJson(desktop('install-requests/decision', { id: pending.id, approve: true }))).request.status, 'cancelled')
  const { request: approved } = await expectJson(mobile('install-request', installation))
  await expectJson(desktop('install-requests/decision', { id: approved.id, approve: true }))
  assert.equal((await installationStatus(host, hostId, approved.id)).status, 'succeeded')
  assert.equal(host.changes.length, 1)
  assert.equal(JSON.parse(await readFile(join(host.changes[0], 'package.json'), 'utf8')).name, pluginName)
})

test('exports and previews plugin codes and refuses a stale installation plan', async (t) => {
  const host = await startHost(t, await fixtureDirectory(t))
  const { mobile, desktop, bundles } = host
  bundles[0].meta = {
    title: { en: 'Example Add-on', zh: '示例插件' },
    description: { en: 'Example description', 'zh-CN': '简体中文简介' },
  }
  const chinese = (await expectJson(desktop('plugins?language=zh-CN'))).entries[0]
  const english = (await expectJson(desktop('plugins?language=en-US'))).entries[0]
  assert.equal(chinese.title, '示例插件')
  assert.equal(chinese.description, '简体中文简介')
  assert.equal(english.title, 'Example Add-on')
  assert.equal(english.description, 'Example description')
  assert.equal((await expectJson(mobile('plugins'))).entries[0].title, '示例插件')
  bundles[0].meta.title = { en: '' }
  assert.equal((await expectJson(desktop('plugins'))).entries[0].title, 'example-dsh-addon')
  const { hostId } = await expectJson(mobile('state'))
  const target = { hostId, scope: 'inbox' }
  const exported = await expectJson(mobile('pack-export', { hostId, names: ['example-dsh-addon'] }))
  assert.match(exported.code, /^NSP1-/)
  assert.deepEqual(exported.names, ['example-dsh-addon@1.2.3'])
  assert.equal((await expectJson(mobile('pack-preview', { target, code: exported.code }))).rows[0].action, 'skip')
  bundles[0].installed = false
  const input = { target, code: exported.code, kind: 'pack' }
  const { request } = await expectJson(mobile('install-request', input))
  assert.equal(request.details.rows[0].spec, 'example-dsh-addon@1.2.3')
  bundles[0].installed = true
  await expectJson(desktop('install-requests/decision', { id: request.id, approve: true }))
  const changed = await installationStatus(host, hostId, request.id)
  assert.equal(changed.status, 'failed')
  assert.equal(host.changes.length, 0)
  bundles[0].installed = false
  const { request: fresh } = await expectJson(mobile('install-request', input))
  await expectJson(desktop('install-requests/decision', { id: fresh.id, approve: true }))
  assert.equal((await installationStatus(host, hostId, fresh.id)).status, 'succeeded')
  assert.deepEqual(host.changes, ['example-dsh-addon@1.2.3'])
})

test('streams attachments above the native picker limit through the browser inbox', async (t) => {
  const { mobile, desktop, upload } = await startHost(t, await fixtureDirectory(t))
  const { hostId } = await expectJson(mobile('state'))
  const target = { hostId, scope: 'inbox' }
  const bytes = randomBytes(12 * 1024 * 1024)
  const { item } = await expectJson(upload('large.bin', bytes))
  assert.equal(item.size, bytes.length)
  await expectJson(mobile(itemPath('download', target, item.id)), 413)
  const response = await desktop('remote-inbox/file?id=' + item.id)
  assert.equal(response.status, 200)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
})


test('accepts base64 chunk uploads from the app bridge', async (t) => {
  const directory = await fixtureDirectory(t)
  const host = await startHost(t, directory)
  const { room } = await expectJson(host.desktop('open', { name: 'Bridge upload' }))
  const token = new URL(room.joinUrl).searchParams.get('k')
  const guestUrl = (action, params = {}) => {
    const url = new URL(`/api/room/${room.code}/${action}`, room.joinUrl)
    url.hostname = '127.0.0.1'
    url.search = new URLSearchParams({ k: token, g: 'g-bridge', n: '手机访客', ...params })
    return url
  }
  const body = Buffer.concat([Buffer.from('桥上传的分片内容。'), randomBytes(300 * 1024)])
  const json = (url, payload) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })

  const init = await expectJson(json(guestUrl('upload-init'), { name: 'bridge.bin', size: body.length, encoding: 'base64' }))
  assert.ok(init.uploadId)
  assert.equal(init.encoding, 'base64')

  const chunk = 128 * 1024
  for (let index = 0, offset = 0; offset < body.length; index += 1, offset += chunk) {
    const piece = body.subarray(offset, Math.min(offset + chunk, body.length))
    const chunkUrl = guestUrl('upload-chunk', { up: init.uploadId, i: String(index) })
    const chunkRes = await json(chunkUrl, { up: init.uploadId, i: index, data: piece.toString('base64') })
    const chunkBody = await chunkRes.json().catch(() => null)
    assert.equal(chunkRes.status, 200, 'CHUNK ' + index + ' ' + chunkUrl.href + ' ' + JSON.stringify(chunkBody))
    assert.equal(chunkBody.chunks, index + 1)
  }

  const { createHash } = await import('node:crypto')
  const done = await expectJson(json(guestUrl('upload-finish', { up: init.uploadId }), { up: init.uploadId }))
  assert.equal(done.item.size, body.length)
  const download = await fetch(guestUrl('download/' + done.item.id))
  assert.equal(download.status, 200)
  const saved = Buffer.from(await download.arrayBuffer())
  assert.deepEqual(saved, body)
  assert.equal(done.item.sha256, createHash('sha256').update(saved).digest('hex').slice(0, 16))
})


test('lists every installed plugin with ui and portable flags', async (t) => {
  const directory = await fixtureDirectory(t)
  const host = await startHost(t, directory)
  const data = await expectJson(host.desktop('plugins?language=zh'))
  assert.equal(data.available, true)
  assert.deepEqual(data.installed.map(({ name }) => name), ['example-dsh-addon'])
  assert.equal(data.installed[0].portable, true)
  assert.equal(data.installed[0].ui, false)
  assert.equal(data.entries.length, 1)
})
