import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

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

async function startHost(t, directory) {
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
  const disposers = []
  const admit = (req) => req.headers.cookie === cookie ? { peer: {} } : { rejection: 401 }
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
    plugin.apply({
      get: (key) => ({ connection: gate, pluginManager: manager })[key],
      effect(register) { disposers.push(register()) },
      inject(keys, apply) {
        if (keys.includes('skills')) apply({ skills: { list: async () => skills } })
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
    bundles,
    changes,
    skills,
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
  assert.equal(desktopState.room.maxFileBytes, 2 * 1024 ** 3)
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
  assert.deepEqual(features, { manage: true, roomDetails: true })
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
