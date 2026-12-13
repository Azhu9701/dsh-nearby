import crypto from 'node:crypto';
import http from 'node:http';

export class SiwnaError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'SiwnaError';
    this.status = status;
    this.code = code;
  }
}

export function normalizeSiteUrl(site) {
  const raw = String(site ?? '').trim();
  if (!raw) throw new SiwnaError('站点地址不能为空', { code: 'invalid_site' });
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return new URL(withScheme).origin;
}

export async function discover(site, { fetchImpl = globalThis.fetch, signal } = {}) {
  const origin = normalizeSiteUrl(site);
  const res = await fetchImpl(`${origin}/.well-known/newapi-auth.json`, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!res.ok) {
    throw new SiwnaError(`站点未提供 SIWNA 发现文档 (HTTP ${res.status})`, { status: res.status, code: 'discovery_failed' });
  }
  const doc = await res.json();
  if (!doc || typeof doc !== 'object' || !doc.authorization_endpoint || !doc.api_base) {
    throw new SiwnaError('站点 SIWNA 发现文档格式无效', { code: 'invalid_discovery' });
  }
  return doc;
}

export function createPkce() {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge, codeChallengeMethod: 'S256' };
}

export function createState() {
  return crypto.randomBytes(16).toString('hex');
}

export function buildAuthorizeUrl(discovery, options = {}) {
  const url = new URL(discovery.authorization_endpoint);
  const set = (k, v) => { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v)); };
  set('app', options.app);
  set('app_name', options.appName);
  set('redirect_uri', options.redirectUri);
  set('state', options.state);
  set('profile', options.profile);
  set('code_challenge', options.codeChallenge);
  set('code_challenge_method', options.codeChallenge ? (options.codeChallengeMethod || 'S256') : undefined);
  set('default_quota', options.defaultQuota);
  set('expires_in_days', options.expiresInDays);
  if (Array.isArray(options.models) && options.models.length) set('models', options.models.join(','));
  set('group', options.group);
  return url.toString();
}

export async function exchangeCode(discovery, { code, codeVerifier, redirectUri, fetchImpl = globalThis.fetch, signal }) {
  if (!discovery.token_endpoint) {
    throw new SiwnaError('站点未启用 PKCE token_endpoint', { code: 'pkce_unsupported' });
  }
  const res = await fetchImpl(discovery.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
    }),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.api_key) {
    throw new SiwnaError(data.message || `换取令牌失败 (HTTP ${res.status})`, { status: res.status, code: data.code || 'exchange_failed' });
  }
  return data;
}

export async function getTokenInfo(discoveryOrEndpoint, apiKey, { fetchImpl = globalThis.fetch, signal } = {}) {
  const endpoint = typeof discoveryOrEndpoint === 'string' ? discoveryOrEndpoint : discoveryOrEndpoint?.token_info_endpoint;
  if (!endpoint) throw new SiwnaError('站点未提供 token_info_endpoint', { code: 'token_info_unsupported' });
  const res = await fetchImpl(endpoint, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new SiwnaError(data.message || `查询令牌状态失败 (HTTP ${res.status})`, { status: res.status, code: data.code || 'token_info_failed' });
  }
  return data;
}

/**
 * 撤销实弹校验（SPEC §7.2）：用该令牌发一次真实 token_info 请求，
 * 当场确认是否 401。UI 只有在 revoked === true 时才允许显示「已撤销」。
 */
export async function verifyRevocation(discoveryOrEndpoint, apiKey, { timeoutMs = 15000, fetchImpl = globalThis.fetch } = {}) {
  const endpoint = typeof discoveryOrEndpoint === 'string' ? discoveryOrEndpoint : discoveryOrEndpoint?.token_info_endpoint;
  if (!endpoint) throw new SiwnaError('站点未提供 token_info_endpoint', { code: 'token_info_unsupported' });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(endpoint, {
      headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json', 'Cache-Control': 'no-store' },
      cache: 'no-store',
      signal: controller.signal,
    });
    return { revoked: res.status === 401, status: res.status };
  } finally {
    clearTimeout(timer);
  }
}

export async function loginWithLoopback(discovery, options = {}) {
  const {
    app,
    appName,
    defaultQuota,
    expiresInDays,
    models,
    group,
    timeoutMs = 180000,
    onAuthorizeUrl,
    fetchImpl = globalThis.fetch,
    signal,
  } = options;
  const usePkce = Boolean(discovery.token_endpoint && (discovery.profiles_supported || []).includes('pkce'));
  const pkce = usePkce ? createPkce() : null;
  const state = createState();

  return new Promise((resolve, reject) => {
    let settled = false;
    let exchanging = false;
    let timer = null;
    const exchange = new AbortController();
    const onAbort = () => finish(new SiwnaError('已取消授权', { code: 'cancelled' }));
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (err) exchange.abort();
      server.close();
      if (err) reject(err); else resolve(val);
    };

    const reply = (res, status, text) => {
      res.writeHead(status, {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      });
      res.end(`<!doctype html><meta charset="utf-8"><title>应用授权</title><p>${text}</p>`);
    };
    const server = http.createServer(async (req, res) => {
      try {
        const cbUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (req.method !== 'GET' || cbUrl.pathname !== '/callback') {
          res.writeHead(404).end('Not Found');
          return;
        }
        const gotState = cbUrl.searchParams.get('state');
        if (gotState !== state) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Invalid state');
          return;
        }
        const code = cbUrl.searchParams.get('code');
        const sk = cbUrl.searchParams.get('sk');
        if (settled || exchanging) {
          reply(res, 409, '授权正在处理或已经结束，请返回应用查看。');
          return;
        }
        if (cbUrl.searchParams.get('error') === 'access_denied') {
          reply(res, 400, '授权已取消，请返回应用。');
          finish(new SiwnaError('已取消授权', { code: 'cancelled' }));
          return;
        }
        if (pkce ? !code : !sk) {
          reply(res, 400, '没有收到有效的授权结果，请返回应用重试。');
          finish(new SiwnaError('回调缺少 code 或 sk 参数', { code: 'invalid_callback' }));
          return;
        }
        exchanging = true;
        const grant = pkce
          ? await exchangeCode(discovery, { code, codeVerifier: pkce.codeVerifier, redirectUri, fetchImpl, signal: exchange.signal })
          : { api_key: sk, api_base: discovery.api_base };
        if (settled) { reply(res, 410, '授权已结束，请返回应用重试。'); return; }
        reply(res, 200, '授权完成，请关闭此页面返回应用。');
        finish(null, grant);
      } catch (err) {
        if (!res.headersSent) reply(res, settled ? 410 : 502, '未能完成授权，请返回应用重试。');
        finish(err instanceof SiwnaError ? err : new SiwnaError('换取令牌失败', { code: 'exchange_failed' }));
      }
    });

    let redirectUri = '';
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    server.on('error', err => finish(err));
    server.listen(0, '127.0.0.1', () => {
      if (settled) { server.close(); return; }
      const addr = server.address();
      redirectUri = `http://127.0.0.1:${addr.port}/callback`;
      const authUrl = buildAuthorizeUrl(discovery, {
        app,
        appName,
        redirectUri,
        state,
        profile: usePkce ? 'pkce' : 'lite',
        codeChallenge: pkce?.codeChallenge,
        codeChallengeMethod: pkce?.codeChallengeMethod,
        defaultQuota,
        expiresInDays,
        models,
        group,
      });
      timer = setTimeout(() => finish(new SiwnaError('等待浏览器授权超时', { code: 'timeout' })), timeoutMs);
      if (onAuthorizeUrl) Promise.resolve().then(() => onAuthorizeUrl(authUrl, redirectUri)).catch(err => finish(err));
    });
  });
}
