import { createHmac, randomBytes } from 'node:crypto'

export const INVITE_PATH = '/model-invite'
const TOKEN = /^[a-f0-9]{48}$/
const MAX_LIFETIME = 8 * 60 * 60_000

function failure(code, status) {
  return Object.assign(new Error(code), { code, status })
}

export function inviteAddress(input, landing = false) {
  const url = new URL(input)
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search ||
      !/^[a-z0-9-]+\.trycloudflare\.com$/.test(url.hostname) ||
      (landing ? url.pathname !== '/' || url.hash !== '' : url.pathname !== INVITE_PATH || !TOKEN.test(url.hash.slice(1)))) {
    throw failure('model-invite-invalid', 400)
  }
  return url
}

export function claimModelInvite(share, ticket, claimant, now = Date.now()) {
  if (!share?.invite || ticket !== share.invite || share.controller.signal.aborted || share.expiresAt <= now) {
    throw failure('model-invite-ended', 410)
  }
  if (typeof claimant !== 'string' || !TOKEN.test(claimant)) throw failure('model-invite-invalid', 400)
  if (share.claim?.claimant !== claimant) {
    if (share.claim) throw failure('model-invite-claimed', 409)
    share.claim = { claimant, key: randomBytes(24).toString('hex') }
  }
  return { key: share.claim.key, model: share.model, expiresAt: share.expiresAt, serverNow: now }
}

export function createRemoteModelReceiver(ctx, { fetcher = globalThis.fetch, now = Date.now } = {}) {
  const active = new Map()
  const routes = new Map()
  const pending = new Set()
  const instance = randomBytes(32)
  let disposed = false
  let recovery = Promise.resolve()

  async function remove(entry, restore = true) {
    if (active.get(entry.sessionId) !== entry) return
    active.delete(entry.sessionId)
    clearTimeout(entry.timer)
    clearTimeout(entry.monitor)
    const current = entry.agent.model.current()
    try {
      if (restore && current?.provider === entry.provider) entry.agent.model.select(entry.previous)
    } finally {
      entry.dispose()
      routes.delete(entry.provider)
    }
    await entry.credentials.unset(entry.ref)
    await entry.credentials.deleteRecord?.(entry.record)
  }

  async function check(entry) {
    if (active.get(entry.sessionId) !== entry) return
    if (!entry.checking) {
      entry.checking = (async () => {
        if (entry.expiresAt <= now()) return remove(entry)
        try {
          const response = await fetcher(entry.statusUrl, {
            headers: { authorization: `Bearer ${entry.key}` }, redirect: 'error', signal: AbortSignal.timeout(3000),
          })
          void response.body?.cancel().catch(() => {})
          if ([401, 402, 403, 410].includes(response.status)) await remove(entry)
        } catch { /* Connection errors alone do not mean the allowance ended. */ }
      })().finally(() => { entry.checking = null })
    }
    await entry.checking
  }

  function monitor(entry) {
    if (active.get(entry.sessionId) !== entry) return
    entry.monitor = setTimeout(() => {
      void check(entry).catch(() => {}).finally(() => monitor(entry))
    }, 8000)
    entry.monitor.unref?.()
  }

  return {
    async check(sessionId) {
      const entry = active.get(sessionId)
      if (entry && entry.agent.model.current()?.provider === entry.provider) await check(entry).catch(() => {})
    },

    assertRoute(request) {
      if (!request.provider.startsWith('nextseat-')) return
      const route = routes.get(request.provider)
      if (!route || request.sessionId !== route.sessionId || route.expiresAt <= now()) {
        throw new Error('This NextSeat model is only available in the session that claimed it.')
      }
    },

    recover(credentials, controller) {
      recovery = (async () => {
        const records = await credentials.listRecords()
        for (const { key } of records) {
          const id = /^dsh-nearby\/temporary-model-([a-f0-9]{24})$/.exec(key)?.[1]
          if (!id) continue
          // The credential store records the prior selection before the temporary route replaces it.
          try {
            const record = await credentials.readRecord(key)
            const { sessionId, previous } = record?.payload ?? {}
            if (record?.kind !== 'grant' || record.payload?.type !== 'nextseat-temporary-model' ||
                typeof sessionId !== 'string' || !previous?.provider || !previous?.model) continue
            const { agent } = await controller.resolveAgent(sessionId)
            if (!agent) continue
            if (agent.model.current()?.provider === 'nextseat-' + id) agent.model.select(previous)
            await credentials.unset('NEXTSEAT_' + id.toUpperCase())
            await credentials.deleteRecord(key)
          } catch { /* A session that cannot be restored keeps its recovery record. */ }
        }
      })().catch(() => {})
      return recovery
    },

    status(sessionId) {
      const entry = active.get(sessionId)
      if (!entry || entry.expiresAt <= now() || entry.agent.model.current()?.provider !== entry.provider) return null
      const { model, expiresAt } = entry
      return { model, expiresAt }
    },

    async claim(sessionId, link) {
      await recovery
      if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 128 || typeof link !== 'string' || link.length > 512) {
        throw failure('model-invite-invalid', 400)
      }
      let url
      try { url = inviteAddress(link.trim()) } catch { throw failure('model-invite-invalid', 400) }
      const pi = ctx.get('piAiProviders')
      const credentials = ctx.get('credentials')
      const llm = ctx.get('llm')
      const controller = ctx.get('sessionController')
      if (!pi || !credentials || !llm || !controller) throw failure('model-session-unsupported', 503)
      if (pending.has(sessionId)) throw failure('model-invite-busy', 409)
      if (disposed || active.size + pending.size >= 32 && !active.has(sessionId)) throw failure('model-invite-busy', 409)
      pending.add(sessionId)
      try {
        const { agent } = await controller.resolveAgent(sessionId)
        if (!agent?.model) throw failure('model-session-unavailable', 409)
        const existing = active.get(sessionId)
        const inviteHash = createHmac('sha256', instance).update(`${sessionId}\0${url}`).digest('hex').slice(0, 48)
        if (existing?.inviteHash === inviteHash && existing.expiresAt > now()) {
          agent.model.select({ provider: existing.provider, model: existing.model })
          return { model: existing.model, expiresAt: existing.expiresAt }
        }
        let response
        let grant
        try {
          response = await fetcher(`${url.origin}${INVITE_PATH}/claim`, {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ticket: url.hash.slice(1), claimant: inviteHash }),
          })
          grant = await response.json()
        } catch {
          throw failure('model-invite-unreachable', 502)
        }
        if (!response.ok) {
          if (response.status === 409) throw failure('model-invite-claimed', 409)
          if (response.status === 410) throw failure('model-invite-ended', 410)
          throw failure('model-invite-unreachable', 502)
        }
        const { key, model } = grant || {}
        const lifetime = grant?.expiresAt - grant?.serverNow
        if (typeof key !== 'string' || !TOKEN.test(key) || typeof model !== 'string' || !model || model.length > 160 ||
            /\s/.test(model) || !Number.isSafeInteger(lifetime) || lifetime <= 0 || lifetime > MAX_LIFETIME) {
          throw failure('model-invite-invalid', 400)
        }
        if (disposed) throw failure('model-session-unavailable', 409)
        const expiresAt = now() + lifetime
        const live = agent.model.current()
        const previous = (existing && live?.provider === existing.provider ? existing.previous : live)
          ?? ctx.get('agentDefaultModel')?.currentSelection()
        if (!previous?.provider || !previous?.model || previous.provider.startsWith('nextseat-')) throw failure('model-session-unavailable', 409)
        const id = randomBytes(12).toString('hex')
        const provider = 'nextseat-' + id
        const ref = 'NEXTSEAT_' + id.toUpperCase()
        const record = 'dsh-nearby/temporary-model-' + id
        let dispose
        try {
          await credentials.modifyRecord?.(record, () => ({ kind: 'grant', payload: { type: 'nextseat-temporary-model', sessionId, previous } }))
          await credentials.set(ref, key)
          if (disposed) throw failure('model-session-unavailable', 409)
          dispose = pi.register(provider, {
            api: 'openai-completions', displayName: 'NextSeat', baseURL: `${url.origin}${INVITE_PATH}/v1`, apiKeyEnv: ref,
            models: [{ id: model, name: model, input: ['text'], contextWindow: 32768, maxTokens: 8192 }],
            retryPolicy: { mode: 'normal', maxRetries: 0 },
          })
          const selection = { provider, model }
          await llm.resolveCallConfig(selection)
          if (disposed || expiresAt <= now()) throw failure('model-invite-ended', 410)
          routes.set(provider, { sessionId, expiresAt })
          agent.model.select(selection)
        } catch (error) {
          routes.delete(provider)
          try { dispose?.() } finally {
            await credentials.unset(ref)
            await credentials.deleteRecord?.(record)
          }
          throw error
        }
        if (existing) await remove(existing, false).catch(() => {})
        const entry = {
          agent, provider, model, previous, credentials, ref, record, dispose, sessionId, inviteHash, expiresAt, key,
          statusUrl: `${url.origin}${INVITE_PATH}/v1/status`,
        }
        active.set(sessionId, entry)
        entry.timer = setTimeout(() => void remove(entry).catch(() => {}), Math.max(0, expiresAt - now()))
        entry.timer.unref?.()
        monitor(entry)
        return { model, expiresAt }
      } finally {
        pending.delete(sessionId)
      }
    },

    async restore(sessionId) {
      if (pending.has(sessionId)) throw failure('model-invite-busy', 409)
      const entry = active.get(sessionId)
      if (entry) await remove(entry)
    },

    async dispose() {
      disposed = true
      await Promise.allSettled([...active.values()].map((entry) => remove(entry)))
    },
  }
}
