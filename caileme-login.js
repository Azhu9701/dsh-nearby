import { randomBytes } from 'node:crypto'
import { discover, loginWithLoopback } from './vendor/siwna.mjs'

const ORIGIN = 'https://ai.caileme.top'
const LOGIN_TIMEOUT = 120000

export function startCailemeLogin(room, budget, { fetcher = globalThis.fetch, restart = false } = {}) {
  if (!Number.isInteger(budget) || budget < 1 || budget > 100000) {
    throw Object.assign(new Error('caileme-invalid-budget'), { code: 'caileme-invalid-budget', status: 400 })
  }
  if (room.cailemeLogin?.status === 'waiting' && !restart) return room.cailemeLogin.ready
  room.cailemeLogin?.controller.abort()
  const controller = new AbortController()
  const signal = AbortSignal.any([room.transfer.signal, controller.signal])
  const login = { status: 'waiting', controller }
  room.cailemeLogin = login
  const fetchImpl = (url, options = {}) => {
    if (new URL(url).origin !== ORIGIN) throw new Error('Unexpected Caileme endpoint')
    return fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(10000), ...(options.signal ? [options.signal] : [])]) })
  }
  let setReady
  login.ready = new Promise((resolve) => { setReady = resolve })
  void (async () => {
    try {
      const settings = await discover(ORIGIN, { fetchImpl })
      if (settings.issuer !== ORIGIN || settings.api_base !== ORIGIN + '/v1' ||
          settings.authorization_endpoint !== ORIGIN + '/authorize' || settings.token_endpoint !== ORIGIN + '/siwna/token' ||
          !settings.profiles_supported?.includes('pkce') || !settings.code_challenge_methods_supported?.includes('S256')) {
        throw new Error('Unexpected Caileme PKCE configuration')
      }
      signal.throwIfAborted()
      const grant = await loginWithLoopback(settings, {
        appName: `邻座 NextSeat ${randomBytes(4).toString('hex')}`, defaultQuota: budget, expiresInDays: 1, timeoutMs: LOGIN_TIMEOUT, fetchImpl, signal,
        onAuthorizeUrl(url) { login.url = url; login.expiresAt = Date.now() + LOGIN_TIMEOUT; setReady() },
      })
      signal.throwIfAborted()
      if (grant.api_base !== ORIGIN + '/v1' || typeof grant.api_key !== 'string' ||
          !/^sk-[A-Za-z0-9_-]{12,160}$/.test(grant.api_key) || grant.unlimited_quota !== false ||
          !Number.isFinite(grant.remaining_quota) || grant.remaining_quota <= 0 ||
          !Number.isSafeInteger(grant.expires_at) || grant.expires_at * 1000 <= Date.now()) throw new Error('Invalid Caileme grant')
      const response = await fetchImpl(ORIGIN + '/v1/models', { headers: { authorization: `Bearer ${grant.api_key}` } })
      const { data } = await response.json()
      if (!response.ok || !Array.isArray(data)) throw new Error('Caileme model list unavailable')
      const models = data.filter(({ id }) => typeof id === 'string' && id.length <= 160 && !/\s/.test(id)).map(({ id }) => id)
      if (!models.length) throw new Error('No Caileme models')
      signal.throwIfAborted()
      Object.assign(login, { status: 'ready', key: grant.api_key, models })
    } catch (error) {
      login.status = ({ timeout: 'expired', cancelled: 'cancelled', exchange_failed: 'exchange-failed' })[error?.code]
        || (error?.status ? 'exchange-failed' : 'failed')
    } finally {
      delete login.url
      setReady()
    }
  })()
  return login.ready
}

export function cailemeLoginView(room) {
  const login = room.cailemeLogin
  if (!login) return { status: 'idle' }
  const { status, url, models, expiresAt } = login
  return { status, url, models, ...(status === 'waiting' && expiresAt ? { expiresAt } : {}) }
}
