import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import { createMagpieChat } from './magpie-chat.js'

const ORIGIN = 'https://ai.caileme.top'
const MAX_MESSAGE = 4000
const MAX_MESSAGES = 11

function failure(code, status) {
  return Object.assign(new Error(code), { code, status })
}

export function createModelChat({ fetcher = globalThis.fetch, now = Date.now, magpie = createMagpieChat({ now }) } = {}) {
  async function request(path, key, { body, signal, tokenCheck = false, raw = false } = {}) {
    const deadline = AbortSignal.timeout(body ? 45_000 : 8_000)
    const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
    let response
    let data
    try {
      response = await fetcher(ORIGIN + path, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${key}`, ...(body && { 'content-type': 'application/json' }) },
        body: body && JSON.stringify(body), redirect: 'error', signal: requestSignal,
      })
      if (raw && response.ok && response.body) {
        return { body: Readable.fromWeb(response.body), contentType: response.headers.get('content-type') }
      }
      data = await response.json()
    } catch {
      throw failure('caileme-unavailable', 502)
    }
    if (response.status === 402) throw failure('chat-quota-used', 402)
    if (response.status === 403 && !tokenCheck) throw failure('caileme-denied', 403)
    if ([401, 403].includes(response.status)) throw failure('caileme-token-rejected', 403)
    if (response.status === 429) throw failure('caileme-rate-limited', 429)
    if (!response.ok) throw failure('caileme-unavailable', 502)
    return data
  }

  async function readQuota(key, signal) {
    const result = await request('/api/usage/token/', key, { signal, tokenCheck: true })
    const quota = result?.data
    if (quota?.object !== 'token_usage') throw failure('caileme-token-rejected', 403)
    if (quota.unlimited_quota !== false || !Number.isSafeInteger(quota.expires_at) || quota.expires_at <= 0) {
      throw failure('caileme-token-needs-limits', 400)
    }
    const expiresAt = quota.expires_at * 1000
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= now()) throw failure('chat-ended', 410)
    const remaining = quota.total_available
    if (!Number.isSafeInteger(remaining)) throw failure('caileme-unavailable', 502)
    if (remaining <= 0) throw failure('chat-quota-used', 402)
    return { expiresAt, remaining, models: quota.model_limits_enabled ? Object.keys(quota.model_limits || {}) : null }
  }

  function ensureAlive(share) {
    if (!share || share.controller.signal.aborted || share.expiresAt <= now()) throw failure('chat-ended', 410)
  }

  function ensureActive(share) {
    ensureAlive(share)
    if (share.remaining === 0) throw failure('chat-quota-used', 402)
  }

  function validateModel(model, models) {
    if (!models.includes(model)) throw failure('caileme-model-denied', 400)
  }

  async function cailemeCredentials({ key, model, signal }) {
    if (typeof key !== 'string' || !/^sk-[A-Za-z0-9_-]{12,160}$/.test(key)) throw failure('caileme-token-invalid', 400)
    const quota = await readQuota(key, signal)
    const models = quota.models ?? (await request('/v1/models', key, { signal, tokenCheck: true }))?.data?.map?.(({ id }) => id)
    validateModel(model, models || [])
    return { ...quota, key }
  }

  async function refreshQuota(share, signal) {
    ensureActive(share)
    try {
      const quota = share.source === 'magpie' ? await magpie.quota(share, signal) : await readQuota(share.key, signal)
      ensureActive(share)
      share.remaining = quota.remaining
      share.expiresAt = Math.min(share.expiresAt, quota.expiresAt)
      if (quota.models) validateModel(share.model, quota.models)
      ensureActive(share)
    } catch (error) {
      if (error.code === 'chat-quota-used') share.remaining = 0
      throw error
    }
  }

  async function withQuota(share, disconnect, run) {
    ensureActive(share)
    if (share.busy) throw failure('chat-busy', 429)
    share.busy = true
    const deadline = AbortSignal.timeout(Math.max(1, Math.min(45_000, share.expiresAt - now())))
    const signal = AbortSignal.any([share.controller.signal, disconnect, deadline])
    try {
      const isMagpie = share.source === 'magpie'
      await refreshQuota(share, signal)
      const remainingTime = AbortSignal.timeout(Math.max(1, Math.min(45_000, share.expiresAt - now())))
      const completionSignal = AbortSignal.any([signal, remainingTime])
      const complete = (body, raw) => isMagpie
        ? magpie.complete(share, body, completionSignal, raw)
        : request('/v1/chat/completions', share.key, { signal: completionSignal, body, raw })
      return await run(complete, completionSignal)
    } catch (error) {
      if (error.code === 'chat-quota-used') share.remaining = 0
      ensureAlive(share)
      throw error
    } finally {
      share.busy = false
    }
  }

  return {
    models: magpie.models,
    revoke: (share) => share.source === 'magpie' ? magpie.revoke(share) : Promise.resolve(),

    async create({ source = 'caileme', key, model, tokens, minutes, roomExpiresAt, signal }) {
      if (!['caileme', 'magpie'].includes(source)) throw failure('chat-source-invalid', 400)
      if (typeof model !== 'string' || !model || model.length > 160 || /\s/.test(model)) throw failure(`${source}-model-denied`, 400)
      const credentials = source === 'magpie'
        ? await magpie.issue({ model, tokens, minutes, roomExpiresAt, signal })
        : await cailemeCredentials({ key, model, signal })
      const share = {
        ...credentials, source, model, ticket: randomBytes(24).toString('hex'), controller: new AbortController(),
        expiresAt: Math.min(credentials.expiresAt, roomExpiresAt), busy: false,
      }
      return share
    },

    status(share) {
      ensureAlive(share)
      const { model, expiresAt, remaining, source } = share
      return { model, expiresAt, remaining, source }
    },

    async refresh(share) {
      if (!share.quotaRead) {
        // The final response may have consumed the allowance. Read the provider's
        // settled balance even when the recipient has sent no further message.
        share.quotaRead = refreshQuota(share, share.controller.signal).finally(() => { share.quotaRead = null })
      }
      await share.quotaRead
      return this.status(share)
    },

    async send(share, input, disconnect) {
      ensureActive(share)
      const messages = input?.messages
      if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES || messages.length % 2 !== 1 ||
          messages.some((message, index) => message?.role !== (index % 2 ? 'assistant' : 'user') ||
            typeof message.content !== 'string' || (index % 2 === 0 && !message.content.trim()) || message.content.length > MAX_MESSAGE)) {
        throw failure('chat-invalid-message', 400)
      }
      const reply = await withQuota(share, disconnect, async (complete) => {
        const body = {
          model: share.model, stream: false, max_tokens: 1024,
          messages: messages.map(({ role, content }) => ({ role, content })),
        }
        const result = await complete(body)
        ensureAlive(share)
        const reply = result?.choices?.[0]?.message?.content
        if (typeof reply !== 'string' || !reply.trim()) throw failure('chat-empty-reply', 502)
        return { reply }
      })
      void this.refresh(share).catch(() => {})
      return reply
    },

    relay(share, input, disconnect, write) {
      if (!Array.isArray(input?.messages) || !input.messages.length || input.messages.length > 512 || input.model !== share.model) {
        throw failure('chat-invalid-message', 400)
      }
      const { messages, tools, tool_choice, stream } = input
      const requested = input.max_tokens ?? input.max_completion_tokens
      const max_tokens = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, 8192) : 8192
      const body = {
        model: share.model, messages, stream: stream === true, max_tokens,
        ...(Array.isArray(tools) && { tools, ...(tool_choice === undefined ? {} : { tool_choice }) }),
      }
      return withQuota(share, disconnect, async (complete, signal) => {
        const upstream = await complete(body, true)
        await write(upstream, signal)
      })
    },
  }
}
