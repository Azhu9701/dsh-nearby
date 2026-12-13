import assert from 'node:assert/strict'
import test from 'node:test'
import { createMagpieChat } from '../magpie-chat.js'
import { createModelChat } from '../model-chat.js'

const model = 'fixture/text'
const key = 'sk-magpie-key-test-fixture'

function fixture({ localStrict = false, shared = true } = {}) {
  const calls = []
  let time = Date.parse('2026-12-12T00:00:00Z')
  let issue
  let exhausted = false
  let revoked = false
  const magpie = createMagpieChat({ now: () => time, async call(path, options) {
    calls.push({ path, ...options })
    if (path === '/v1/models') return { status: 200, data: { data: [
      { id: model, modalities: { input: ['text'], output: ['text'] } },
      { id: 'fixture/image', modalities: { input: ['text'], output: ['image'] } },
    ] } }
    if (path === '/v1/magpie/keys') {
      issue = options.body
      revoked = false
      return { status: 201, data: { id: 'test-id', key } }
    }
    if (path === '/v1/magpie/keys/test-id') {
      assert.equal(options.method, 'DELETE')
      revoked = true
      return { status: 200 }
    }
    if (path === '/v1/magpie/limit') {
      if (options.forward && !shared) return { status: 403 }
      if (options.key !== key || revoked) return localStrict || options.forward ? { status: 401 } : { status: 200, data: { limited: false } }
      return { status: 200, data: {
        key: issue.name, limited: true, models: issue.models, expires: new Date(time + 120_000).toISOString(),
        limit: { tokenLimit: issue.tokens, tokensLeft: exhausted ? 0 : issue.tokens, spent: exhausted },
      } }
    }
    assert.equal(path, '/v1/chat/completions')
    assert.equal(options.key, key)
    assert.equal(options.forward, !localStrict)
    assert.equal(options.body.model, model)
    return { status: 200, data: { choices: [{ message: { content: 'Fixture reply' } }] } }
  } })
  const chat = createModelChat({ magpie, now: () => time })
  return {
    calls, chat, now: () => time, advance: (ms) => { time += ms },
    exhaust: () => { exhausted = true }, externalRevoke: () => { revoked = true },
    create: (options = {}) => chat.create({ source: 'magpie', model, tokens: 1500, minutes: 10,
      roomExpiresAt: time + 125_000, ...options }),
  }
}

const input = { messages: [{ role: 'user', content: 'Hi' }], model: 'different/model' }
const disconnect = () => new AbortController().signal

test('issues one model with a verified budget, forwards strictly, and stops at exhaustion', async () => {
  const host = fixture()
  assert.deepEqual(await host.chat.models(), [{ id: model, label: model }])
  const share = await host.create()
  const sent = host.calls.find(({ method, path }) => method === 'POST' && path === '/v1/magpie/keys')
  assert.deepEqual(sent.body.models, [model])
  assert.equal(sent.body.ttl, '125s')
  assert.equal(sent.body.tokens, 1500)
  assert.equal(share.expiresAt, host.now() + 120_000)
  assert.equal(JSON.stringify(host.chat.status(share)).includes(key), false)
  assert.deepEqual(await host.chat.send(share, input, disconnect()), { reply: 'Fixture reply' })
  host.exhaust()
  await assert.rejects(host.chat.send(share, input, disconnect()), { code: 'chat-quota-used' })
  assert.equal(host.calls.filter(({ path }) => path === '/v1/chat/completions').length, 1)
  assert.equal(host.chat.status(share).remaining, 0)
  await host.chat.revoke(share)
  assert.equal(host.calls.at(-1).path, '/v1/magpie/keys/test-id')
})

test('blocks fallback, and uses local mode when Magpie itself rejects invalid keys', async () => {
  const unshared = fixture({ shared: false })
  await assert.rejects(unshared.create(), { code: 'magpie-sharing-required' })
  assert.ok(unshared.calls.every(({ method }) => method !== 'POST'))
  const host = fixture({ localStrict: true, shared: false })
  await assert.rejects(host.create({ model: 'fixture/image' }), { code: 'magpie-model-denied' })
  await assert.rejects(host.create({ tokens: 0 }), { code: 'magpie-invalid-budget' })
  const share = await host.create()
  assert.equal(share.forward, false)
  host.externalRevoke()
  await assert.rejects(host.chat.send(share, input, disconnect()), { code: 'magpie-key-ended' })
  assert.equal(host.calls.some(({ path }) => path === '/v1/chat/completions'), false)
  host.advance(120_000)
  const calls = host.calls.length
  await assert.rejects(host.chat.send(share, input, disconnect()), { code: 'chat-ended' })
  assert.equal(host.calls.length, calls)
})
