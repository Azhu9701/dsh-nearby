import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const prefix = '/api/dsh-nearby/mobile/'
const root = new URL('../', import.meta.url)

test('ships an installable mobile extension with a restricted data service', async () => {
  const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'))
  const pkg = await readJson('package.json')
  const manifest = await readJson('extensions/nextseat/manifest.json')
  assert.equal(manifest.version, pkg.version)
  assert.equal(pkg.exports['./package.json'], './package.json')
  assert.equal(pkg.dshMobileExtensions, 'extensions')
  assert.ok(pkg.files.includes('extensions/**'))
  assert.deepEqual(manifest.hostData, { service: 'dsh-nearby', match: [prefix] })
  assert.deepEqual(pkg.dshMobileDataServices, [{ service: 'dsh-nearby', allow: [prefix] }])
})

test('authenticated mobile requests share the desktop room without exposing installation routes', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'nextseat-mobile-test-'))
  const require = createRequire(import.meta.url)
  const os = require('node:os')
  let plugin
  try {
    const mock = t.mock.method(os, 'homedir', () => dir)
    syncBuiltinESMExports()
    try {
      plugin = await import('../index.js')
    } finally {
      mock.mock.restore()
      syncBuiltinESMExports()
    }
  } catch (error) {
    await rm(dir, { recursive: true, force: true })
    throw error
  }
  const routes = new Map()
  const disposers = []
  let gate = { admit: (req) => req.headers.cookie === 'fixture-session' ? { peer: {} } : { rejection: 401 } }
  plugin.apply({
    get: (key) => key === 'connection' ? gate : undefined,
    effect(register) { disposers.push(register()) },
    inject() {},
    tools: { register() {} },
    webServer: { register(route) { routes.set(route.path, route.handler) } },
  })
  const server = createServer((req, res) => {
    const handler = routes.get(new URL(req.url, 'http://localhost').pathname)
    if (handler) return void handler(req, res)
    res.writeHead(404).end()
  })
  t.after(async () => {
    for (const dispose of disposers) dispose?.()
    await new Promise((resolve) => server.close(resolve))
    await rm(dir, { recursive: true, force: true })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const call = (path, data, cookie = 'fixture-session', contentType = 'application/json') => fetch(origin + prefix + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { cookie, 'content-type': contentType },
    body: data === undefined ? undefined : JSON.stringify(data),
  })
  assert.equal((await call('state', undefined, '')).status, 401)
  const admit = gate.admit
  gate = undefined
  assert.equal((await call('state')).status, 503)
  gate = { requestRejection: (req) => req.headers.cookie === 'fixture-session' ? undefined : 401 }
  assert.equal((await call('state')).status, 200)
  gate = { admit }
  assert.equal((await call('open', {}, 'fixture-session', 'text/plain')).status, 415)
  const opened = await (await call('open', { name: 'Mobile test' })).json()
  assert.equal(opened.room.name, 'Mobile test')
  assert.equal((await (await call('match-room?code=' + opened.room.code)).json()).found, true)
  assert.match((await (await call('qr')).json()).dataUrl, /^data:image\/svg\+xml/)
  assert.equal((await call('note', { text: 'from the phone' })).status, 200)
  assert.equal((await call('share-card', { title: 'Card', body: 'Prompt' })).status, 200)
  assert.equal((await call('upload', { name: 'bad', base64: '!' })).status, 400)
  const base64 = Buffer.from([0, 37, 255]).toString('base64')
  const uploaded = await (await call('upload', { name: '测试.bin', base64 })).json()
  assert.equal(uploaded.item.size, 3)
  const downloaded = await (await call('download?id=' + uploaded.item.id)).json()
  assert.deepEqual(downloaded, { ok: true, name: '测试.bin', base64 })
  assert.equal((await call('install-local-plugin', { id: uploaded.item.id })).status, 404)
  const desktop = await (await fetch(origin + '/dsh-nearby/api/state', { headers: { cookie: 'fixture-session' } })).json()
  assert.equal(desktop.room.code, opened.room.code)
  assert.equal(desktop.room.items.length, 3)
  assert.equal((await call('close', {})).status, 200)
  assert.equal((await (await call('state')).json()).room, null)
})
