import assert from 'node:assert/strict'
import test from 'node:test'
import { claimModelInvite, createRemoteModelReceiver, inviteAddress } from '../remote-model.js'

const ticket = 'a'.repeat(48)
const claimant = 'b'.repeat(48)
const url = `https://remote-fixture.trycloudflare.com/model-invite#${ticket}`
const origin = new URL(url).origin

test('HTTPS invitations are one-use with a private retry and separate model key', () => {
  const now = Date.now()
  const share = { invite: ticket, model: 'fixture/chat', controller: new AbortController(), expiresAt: now + 60_000 }
  const grant = claimModelInvite(share, ticket, claimant, now)
  assert.match(grant.key, /^[a-f0-9]{48}$/)
  assert.notEqual(grant.key, ticket)
  assert.deepEqual(claimModelInvite(share, ticket, claimant, now), grant)
  assert.throws(() => claimModelInvite(share, ticket, 'c'.repeat(48), now), { code: 'model-invite-claimed' })
  assert.throws(() => claimModelInvite(share, ticket, claimant, share.expiresAt), { code: 'model-invite-ended' })
  for (const bad of [url.replace('https:', 'http:'), url.replace('.com', '.com.example.org'), url.replace('/model-invite', '/api'), url.replace('.com/', '.com:444/')]) {
    assert.throws(() => inviteAddress(bad), { code: 'model-invite-invalid' })
  }
})

test('receiving an invitation changes only the requested session and releases the route on restore', async (t) => {
  const selected = new Map([['mine', { provider: 'initial', model: 'current' }], ['other', { provider: 'initial', model: 'other' }]])
  const routes = new Map()
  const credentials = new Map()
  const calls = []
  let status = 200
  let now = Date.now()
  const share = { invite: ticket, model: 'fixture/chat', controller: new AbortController(), expiresAt: Date.now() + 120_000 }
  const services = {
    piAiProviders: { register(id, profile) { routes.set(id, profile); return () => routes.delete(id) } },
    credentials: { set: async (ref, key) => credentials.set(ref, key), unset: async (ref) => credentials.delete(ref) },
    llm: { async resolveCallConfig({ provider, model }) {
      const route = routes.get(provider)
      assert.equal(route.models[0].id, model)
      assert.equal(credentials.get(route.apiKeyEnv), share.claim.key)
    } },
    sessionController: { async resolveAgent(id) {
      if (!selected.has(id)) return { error: 'not-found' }
      return { agent: { model: { current: () => selected.get(id), select: (value) => selected.set(id, value) } } }
    } },
  }
  const receiver = createRemoteModelReceiver({ get: (key) => services[key] }, { now: () => now, async fetcher(address, options) {
    calls.push(address)
    assert.equal(options.redirect, 'error')
    if (address.endsWith('/v1/status')) return Response.json({}, { status })
    const { ticket, claimant } = JSON.parse(options.body)
    try { return Response.json(claimModelInvite(share, ticket, claimant)) } catch (error) {
      return Response.json({}, { status: error.status })
    }
  } })
  t.after(() => receiver.dispose())
  const first = await receiver.claim('mine', url)
  assert.equal(first.model, share.model)
  const active = selected.get('mine')
  assert.match(active.provider, /^nextseat-/)
  assert.doesNotThrow(() => receiver.assertRoute({ provider: active.provider, sessionId: 'mine' }))
  assert.throws(() => receiver.assertRoute({ provider: active.provider, sessionId: 'other' }), /only available/)
  const route = routes.get(active.provider)
  assert.equal(route.baseURL, `${origin}/model-invite/v1`)
  assert.equal(route.baseURL.includes(ticket), false)
  assert.deepEqual(selected.get('other'), { provider: 'initial', model: 'other' })
  assert.deepEqual(await receiver.claim('mine', url), first)
  assert.deepEqual(calls, [`${origin}/model-invite/claim`])
  await assert.rejects(receiver.claim('other', url), { code: 'model-invite-claimed' })
  status = 502
  await receiver.check('mine')
  assert.equal(selected.get('mine').provider, active.provider)
  status = 402
  await receiver.check('mine')
  assert.equal(receiver.status('mine'), null)
  assert.deepEqual(selected.get('mine'), { provider: 'initial', model: 'current' })
  assert.equal(routes.size, 0)
  assert.equal(credentials.size, 0)
  status = 200
  const newSelection = await receiver.claim('mine', url)
  now = newSelection.expiresAt
  await receiver.check('mine')
  assert.deepEqual(selected.get('mine'), { provider: 'initial', model: 'current' })
  assert.equal(routes.size, 0)
  now = Date.now()
  await receiver.claim('mine', url)
  selected.set('mine', { provider: 'manual', model: 'chosen-later' })
  await receiver.restore('mine')
  assert.deepEqual(selected.get('mine'), { provider: 'manual', model: 'chosen-later' })
})

test('startup recovery restores a temporary selection and removes its orphaned credential', async () => {
  const id = 'd'.repeat(24)
  const record = 'dsh-nearby/temporary-model-' + id
  const ref = 'NEXTSEAT_' + id.toUpperCase()
  const previous = { provider: 'original', model: 'chat' }
  let current = { provider: 'nextseat-' + id, model: 'shared' }
  const removed = []
  const credentials = {
    listRecords: async () => [{ key: record }, { key: 'unrelated/keep' }],
    readRecord: async (key) => {
      assert.equal(key, record)
      return { kind: 'grant', payload: { type: 'nextseat-temporary-model', sessionId: 'mine', previous } }
    },
    unset: async (key) => removed.push(key), deleteRecord: async (key) => removed.push(key),
  }
  const receiver = createRemoteModelReceiver({ get() {} })
  await receiver.recover(credentials, { async resolveAgent(sessionId) {
    assert.equal(sessionId, 'mine')
    return { agent: { model: { current: () => current, select: (selection) => { current = selection } } } }
  } })
  assert.deepEqual(current, previous)
  assert.deepEqual(removed, [ref, record])
})
