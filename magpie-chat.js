import { randomBytes } from 'node:crypto'
import { request } from 'node:http'

const ORIGIN = 'http://127.0.0.1:3425'
const KEY_PATH = '/v1/magpie/keys'
const LIMIT_PATH = '/v1/magpie/limit'
const MAX_BYTES = 4 * 1024 * 1024

function failure(code, status) {
  return Object.assign(new Error(code), { code, status })
}

// Use a server-side request without browser metadata for the loopback-only key API.
function localRequest(path, { key, forward, method = 'GET', body, signal, raw = false } = {}) {
  const payload = body && JSON.stringify(body)
  const deadline = AbortSignal.timeout(path === '/v1/chat/completions' ? 45_000 : 8000)
  return new Promise((resolve, reject) => {
    const req = request(new URL(path, ORIGIN), {
      method, signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
      headers: {
        ...(key && { authorization: `Bearer ${key}` }),
        ...(forward && { forwarded: 'for=127.0.0.1' }),
        ...(payload && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }),
      },
    }, async (res) => {
      if (raw && res.statusCode === 200) {
        resolve({ status: res.statusCode, data: res, contentType: res.headers['content-type'] })
        return
      }
      try {
        let size = 0
        const chunks = []
        for await (const chunk of res) {
          size += chunk.length
          if (size > MAX_BYTES) throw failure('magpie-unavailable', 502)
          chunks.push(chunk)
        }
        const text = Buffer.concat(chunks).toString()
        let data
        try { data = JSON.parse(text) } catch { data = null }
        resolve({ status: res.statusCode, data })
      } catch (error) { reject(error) }
    })
    req.once('error', reject)
    req.end(payload)
  }).catch(() => { throw failure('magpie-unavailable', 502) })
}

export function createMagpieChat({ call = localRequest, now = Date.now } = {}) {
  async function models(signal) {
    const { status, data } = await call('/v1/models', { signal })
    if (status !== 200 || !Array.isArray(data?.data)) throw failure('magpie-unavailable', 502)
    return data.data.filter((entry) => typeof entry?.id === 'string' && entry.modalities?.output?.includes('text') &&
      entry.modalities?.input?.includes('text')).map(({ id, display_name }) => ({ id, label: display_name || id }))
  }

  async function strictMode(signal) {
    const key = 'sk-magpie-key-' + randomBytes(32).toString('hex')
    const local = await call(LIMIT_PATH, { key, signal })
    if (local.status === 401) return false
    const proxied = await call(LIMIT_PATH, { key, forward: true, signal })
    if (proxied.status === 401) return true
    if (proxied.status === 403) throw failure('magpie-sharing-required', 409)
    throw failure('magpie-strict-auth-required', 409)
  }

  async function revoke(share) {
    const { status } = await call(`${KEY_PATH}/${encodeURIComponent(share.keyId)}`, { method: 'DELETE' })
    if (status !== 200 && status !== 204 && status !== 404) throw failure('magpie-revoke-failed', 502)
  }

  async function quota(share, signal) {
    const { status, data } = await call(LIMIT_PATH, { key: share.key, forward: share.forward, signal })
    if (status === 401 || status === 403) throw failure('magpie-key-ended', 410)
    if (status !== 200) throw failure('magpie-unavailable', 502)
    const expiresAt = Date.parse(data?.expires)
    const { tokenLimit, tokensLeft, spent } = data?.limit ?? {}
    if (data?.limited !== true || data.key !== share.keyName || data.models?.length !== 1 || data.models[0] !== share.model ||
        !Number.isFinite(expiresAt) || tokenLimit !== share.tokenLimit || !Number.isSafeInteger(tokensLeft)) {
      throw failure('magpie-key-ended', 410)
    }
    if (expiresAt <= now()) throw failure('chat-ended', 410)
    if (spent || tokensLeft <= 0) throw failure('chat-quota-used', 402)
    return { expiresAt, remaining: tokensLeft }
  }

  return {
    models,
    quota,
    revoke,
    async issue({ model, tokens, minutes, roomExpiresAt, signal }) {
      if (!Number.isSafeInteger(tokens) || tokens < 1 || tokens > 1_000_000_000 ||
          !Number.isSafeInteger(minutes) || minutes < 1 || minutes > 480) throw failure('magpie-invalid-budget', 400)
      const forward = await strictMode(signal)
      if (!(await models(signal)).some(({ id }) => id === model)) throw failure('magpie-model-denied', 400)
      const seconds = Math.min(minutes * 60, Math.floor((roomExpiresAt - now()) / 1000))
      if (seconds < 60) throw failure('magpie-room-too-short', 409)
      const keyName = 'NextSeat ' + randomBytes(8).toString('hex')
      // Let issuance finish even if the room closes, so any issued key can be revoked.
      const { status, data } = await call(KEY_PATH, {
        method: 'POST', body: { name: keyName, models: [model], tokens, ttl: `${seconds}s` },
      })
      if (status !== 201 || typeof data?.id !== 'string') throw failure('magpie-issue-failed', 502)
      const share = { key: data.key, keyId: data.id, keyName, forward, model, tokenLimit: tokens }
      try {
        if (typeof share.key !== 'string' || !share.key.startsWith('sk-magpie-key-')) throw failure('magpie-issue-failed', 502)
        const limit = await quota(share, signal)
        return { ...share, ...limit, expiresAt: Math.min(limit.expiresAt, now() + seconds * 1000) }
      } catch (error) {
        await revoke(share).catch(() => {})
        throw error
      }
    },

    async complete(share, body, signal, raw = false) {
      const result = await call('/v1/chat/completions', {
        key: share.key, forward: share.forward, method: 'POST', body, signal, raw,
      })
      const { status, data } = result
      if (status === 401 || status === 403) throw failure('magpie-key-ended', 410)
      if (status === 402) throw failure('chat-quota-used', 402)
      if (status === 429) {
        await quota(share, signal)
        throw failure('magpie-rate-limited', 429)
      }
      if (status !== 200) throw failure('magpie-unavailable', 502)
      return raw ? { body: data, contentType: result.contentType } : data
    },
  }
}
