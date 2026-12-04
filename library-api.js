import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const LOCAL = 'local'
const MAX_SHARE_ITEMS = 24
const MAX_SHARE_MESSAGES = 80
const MAX_SHARE_BYTES = 1024 * 1024
const MAX_SAVE_BODY_BYTES = 2 * 1024 * 1024
const PREVIEW_TTL = 10 * 60_000
const MAX_PREVIEWS = 12
const MOBILE_CODE_TTL = 10 * 60_000
const MOBILE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MOBILE_TOKEN = /^nl1\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/
const LIST_FILTERS = ['workspace', 'sessionId', 'collection', 'q', 'before', 'since', 'until']

function fail(code, status = 400) {
  return Object.assign(new Error(code), { code, status })
}

function roomIdentity(room) {
  return room && { id: room.id, code: room.code, name: room.name || `邻座 ${room.code}` }
}

function sourceOfMessage(message) {
  return {
    type: 'session', sessionId: message.sessionId, seq: message.seq, messageId: message.messageId,
    title: message.title, excerpt: message.text.slice(0, 320), at: message.at,
  }
}

function fileName(file) {
  return file.name || 'file'
}

function webLink(text) {
  if (typeof text !== 'string' || text.length > 4096) throw fail('invalid-link')
  const value = text.trim()
  let url
  try { url = new URL(value) } catch { throw fail('invalid-link') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw fail('invalid-link')
  return value
}

function receivedMaterial(item) {
  if (!item) throw fail('not-found', 404)
  switch (item.kind) {
    case 'note': return { kind: 'note', title: item.text.trim().slice(0, 80), text: item.text }
    case 'card': return { kind: 'card', title: item.card.title, text: item.card.body, tags: item.card.tags }
    case 'pack': return { kind: 'pack', title: '插件包', text: item.pack.code }
    case 'file':
    case 'skill':
    case 'plugin':
      if (!item.path) throw fail('not-found', 404)
      return {
        kind: item.kind,
        title: item.skill?.name || item.plugin?.name || fileName(item),
        text: item.skill?.description || item.plugin?.description,
        files: [{ path: item.path, name: fileName(item) }],
      }
    default: throw fail('unsupported-material')
  }
}

function codeHash(code) {
  return createHash('sha256').update(code).digest()
}

function accessSignature(key, nonce) {
  return createHmac('sha256', key).update('nextseat/mobile-library/' + nonce).digest()
}

function roomLabel({ name, code }) {
  return { name, code }
}

function mobileSource(source, details = false) {
  if (!source) return undefined
  const { type, title, at, seq, fileIndex, excerpt } = source
  return details ? { type, title, at, seq, fileIndex, excerpt } : { type, title }
}

function mobileVersion({ id, number, title, at }) {
  return { id, number, title, at }
}

export function createLibraryRoutes({
  store, sessions, collector, getRoom, getInboxItem, withUpload, publish, sendJson, readBody, streamFile,
  requireMobileHost, mobileFileData,
}) {
  const previews = new Map()
  let mobileCode = null
  let codeRevision = 0
  let revocation = 0

  const queryOf = (req) => new URL(req.url, 'http://localhost').searchParams
  const ok = (res, data = {}) => sendJson(res, 200, { ok: true, ...data })

  function requireRoom(id) {
    if (typeof id !== 'string' || !id) throw fail('no-room', 409)
    const current = getRoom()
    if (!current || current.id !== id) throw fail('room-changed', 409)
    return current
  }

  async function registeredWorkspaces() {
    return await sessions.workspaces()
  }

  async function requireWorkspace(id = LOCAL) {
    if (id !== LOCAL && !(await registeredWorkspaces()).some((entry) => entry.id === id)) {
      throw fail('workspace-not-found', 404)
    }
    return id
  }

  async function requireItem(id, versionId) {
    const entry = await store.get(id, versionId)
    if (!entry) throw fail('not-found', 404)
    return entry
  }

  function revisionFor(item, workspace, kind) {
    if (item.kind !== kind || (workspace && workspace !== item.workspace)) throw fail('invalid-revision', 409)
    return { workspace: item.workspace, key: `library-item:${item.id}` }
  }

  function libraryWorkspaces(items, registered) {
    const workspaces = new Map(items.map((entry) => [entry.id, { ...entry, label: entry.id }]))
    for (const { id, label } of registered) {
      workspaces.set(id, { id, label, automatic: workspaces.get(id)?.automatic ?? true, canAutomate: true })
    }
    workspaces.set(LOCAL, { id: LOCAL, label: '本机资料', automatic: false, canAutomate: false })
    return [...workspaces.values()]
  }

  async function state(req, res) {
    const query = queryOf(req)
    const filters = Object.fromEntries(LIST_FILTERS.filter((key) => query.has(key)).map((key) => [key, query.get(key)]))
    const [result, registered, suggestions] = await Promise.all([
      store.list(filters), registeredWorkspaces(), sessions.suggestions(filters.workspace),
    ])
    const sessionAvailable = sessions.available()
    ok(res, {
      ...result,
      workspaces: libraryWorkspaces(result.workspaces, registered),
      suggestions: suggestions.filter(({ sessionId }) => !filters.sessionId || sessionId === filters.sessionId)
        .map((suggestion) => ({ ...suggestion, excerpt: suggestion.excerpt || suggestion.text?.slice(0, 320) })),
      room: roomIdentity(getRoom()),
      sessionAvailable,
      collectionAvailable: collector.available(),
      workspaceAutomationAvailable: sessionAvailable && registered.some(({ id }) => id !== LOCAL),
      maxFileBytes: null,
    })
  }

  async function detail(req, res) {
    const query = queryOf(req)
    ok(res, await requireItem(query.get('id'), query.get('versionId') || undefined))
  }

  async function file(req, res) {
    const query = queryOf(req)
    const attachment = await store.getFile(query.get('id'), query.get('versionId'), query.get('fileId'))
    if (!attachment) throw fail('not-found', 404)
    return streamFile(req, res, attachment.path, attachment.name, { inline: query.get('inline') === '1' })
  }

  async function auto(req, res) {
    const { workspace, enabled } = await readBody(req)
    if (!workspace || workspace === LOCAL || typeof enabled !== 'boolean') throw fail('bad-request')
    if (enabled) {
      if (!sessions.available()) throw fail('sessions-unavailable', 503)
      await requireWorkspace(workspace)
    } else if (!(await store.list()).workspaces.some(({ id }) => id === workspace)) {
      await requireWorkspace(workspace)
    }
    await store.setAuto(workspace, enabled)
    ok(res)
  }

  async function saveReceived(body) {
    const isRoom = body.bucket === 'room'
    if ((!isRoom && body.bucket !== 'inbox') || typeof body.id !== 'string' || body.itemId) throw fail('bad-request')
    const selected = isRoom ? requireRoom(body.roomId) : null
    const received = selected ? selected.items.find(({ id }) => id === body.id) : await getInboxItem(body.id)
    const material = receivedMaterial(received)
    const workspace = await requireWorkspace(body.workspace)
    if (selected) requireRoom(selected.id)
    const id = selected ? `${selected.id}:${received.id}` : received.id
    return await store.save({
      ...material, workspace, key: `${body.bucket}:${id}`,
      tags: body.tags ?? material.tags, collections: body.collections,
      source: { type: body.bucket, id, title: roomIdentity(selected)?.name || '电脑收件箱', at: received.at },
    })
  }

  async function save(req, res) {
    const body = await readBody(req, MAX_SAVE_BODY_BYTES)
    if (body.bucket) return ok(res, await saveReceived(body))
    const current = body.itemId && await requireItem(body.itemId)
    const kind = body.kind ?? current?.item.kind
    const editable = ['note', 'link', 'card'].includes(kind)
    if (!current && !editable) throw fail('unsupported-material')
    const revision = current
      ? revisionFor(current.item, body.workspace, kind)
      : { workspace: await requireWorkspace(body.workspace) }
    const url = kind === 'link' && (!current || body.url !== undefined) ? webLink(body.url) : undefined
    ok(res, await store.save({
      ...revision, kind, title: body.title ?? current?.version.title,
      text: editable ? body.text : undefined, url, tags: body.tags, collections: body.collections,
    }))
  }

  async function upload(req, res) {
    if (!/^application\/octet-stream(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw fail('file-required', 415)
    const query = queryOf(req)
    const id = query.get('itemId')
    const workspace = query.get('workspace') || undefined
    const current = id && await requireItem(id)
    const revision = current
      ? revisionFor(current.item, workspace, 'file')
      : { workspace: await requireWorkspace(workspace) }
    const name = query.get('name') || 'file'
    const result = await withUpload(req, name, (attachment) => store.save({
      ...revision, kind: 'file', title: query.get('title') || current?.item.title || attachment.name, files: [attachment],
      tags: query.has('tag') ? query.getAll('tag').filter(Boolean) : undefined,
      collections: query.has('collection') ? query.getAll('collection').filter(Boolean) : undefined,
    }))
    ok(res, result)
  }

  async function message(req, res) {
    const { sessionId, messageId, seq, tags, collections } = await readBody(req)
    ok(res, await sessions.saveMessage({ sessionId, messageId, seq, tags, collections }))
  }

  async function deliverable(req, res) {
    const { sessionId, seq, fileIndex, tags, collections } = await readBody(req)
    if (typeof sessions.saveDeliverable !== 'function') throw fail('sessions-unavailable', 503)
    ok(res, await sessions.saveDeliverable({ sessionId, seq, fileIndex, tags, collections }))
  }

  async function session(req, res) {
    const query = queryOf(req)
    const cursor = query.get('before')
    if (cursor !== null && !/^(?:0|[1-9]\d*)$/.test(cursor)) throw fail('invalid-selection')
    ok(res, { session: await sessions.read(query.get('id'), cursor === null ? undefined : Number(cursor)) })
  }

  async function collect(req, res) {
    const { sessionId } = await readBody(req)
    const request = new AbortController()
    const disconnect = () => request.abort()
    res.once('close', disconnect)
    if (res.destroyed) disconnect()
    try {
      const result = await collector.collect(sessionId, request.signal)
      if (!request.signal.aborted) ok(res, result)
    } catch (error) {
      if (!request.signal.aborted) throw error
    } finally {
      res.off('close', disconnect)
    }
  }

  async function ignore(req, res) {
    const { key } = await readBody(req)
    await store.ignoreSuggestion(key)
    ok(res)
  }

  async function projectEntry(selection, attachments) {
    if (typeof selection?.id !== 'string' || typeof selection?.versionId !== 'string') throw fail('invalid-selection')
    const { item, version } = await requireItem(selection.id, selection.versionId)
    const files = []
    for (const metadata of version.files) {
      const attachment = await store.getFile(item.id, version.id, metadata.id)
      if (!attachment) throw fail('not-found', 404)
      const id = randomBytes(8).toString('hex')
      files.push({ id, name: metadata.name, size: metadata.size })
      attachments.set(id, attachment)
    }
    const entry = { kind: item.kind, title: version.title, version: version.number, text: version.text, files }
    if (version.url) entry.url = webLink(version.url)
    if (selection.includeSource === true && version.source?.excerpt) {
      entry.excerpt = version.source.excerpt
      entry.sourceTitle = version.source.title
    }
    return { entry, ref: { id: item.id, versionId: version.id } }
  }

  function prunePreviews() {
    const now = Date.now()
    for (const [id, entry] of previews) {
      if (!entry.sending && entry.expiresAt <= now) previews.delete(id)
    }
  }

  async function preview(req, res) {
    const { roomId, entries = [], messages = [] } = await readBody(req)
    const current = requireRoom(roomId)
    if (!Array.isArray(entries) || !Array.isArray(messages) || (!entries.length && !messages.length)) throw fail('invalid-selection')
    if (entries.length > MAX_SHARE_ITEMS || messages.length > MAX_SHARE_MESSAGES) throw fail('selection-too-large', 413)
    const attachments = new Map()
    const selected = []
    const seen = new Set()
    for (const selection of entries) {
      const ref = JSON.stringify([selection?.id, selection?.versionId])
      if (seen.has(ref)) throw fail('invalid-selection')
      seen.add(ref)
      selected.push(await projectEntry(selection, attachments))
    }
    const selectedMessages = messages.length ? await sessions.selectMessages(messages) : []
    const title = selected[0]?.entry.title || selectedMessages[0]?.title || '会话摘录'
    const snapshot = {
      title,
      entries: selected.map(({ entry }) => entry),
      messages: selectedMessages.map(({ role, text, at, title }) => ({ role, text, at, title })),
    }
    if (Buffer.byteLength(JSON.stringify(snapshot)) > MAX_SHARE_BYTES) throw fail('selection-too-large', 413)
    requireRoom(roomId)
    prunePreviews()
    if (previews.size >= MAX_PREVIEWS) {
      const unused = [...previews].find(([, entry]) => !entry.sending)
      if (!unused) throw fail('share-busy', 429)
      previews.delete(unused[0])
    }
    const id = randomBytes(16).toString('hex')
    const expiresAt = Date.now() + PREVIEW_TTL
    const room = roomIdentity(current)
    const first = selectedMessages[0]
    previews.set(id, {
      id, current, room, snapshot, expiresAt, attachments,
      entries: selected.map(({ ref }) => ref), workspace: first?.workspace,
      source: first && sourceOfMessage(first), messagesCount: selectedMessages.length,
    })
    ok(res, { preview: { id, room, expiresAt, ...snapshot } })
  }

  async function share(req, res) {
    const { previewId } = await readBody(req)
    prunePreviews()
    const selected = previews.get(previewId)
    if (!selected) throw fail('preview-expired', 409)
    if (!selected.sending && !selected.item) {
      requireRoom(selected.room.id)
      const { id, room, entries, source, workspace, snapshot, messagesCount } = selected
      const at = Date.now()
      selected.sending = publish(selected.current, { id, at, snapshot, attachments: selected.attachments }, (commit) => store.recordShare({
        id, at, room, entries, source, workspace, snapshot, messagesCount, title: snapshot.title,
      }, commit)).then((item) => { selected.item = item }).finally(() => { selected.sending = null })
    }
    if (selected.sending) await selected.sending
    ok(res, { item: selected.item })
  }

  async function getHistory(id) {
    const record = await store.getShare(id)
    if (!record) throw fail('not-found', 404)
    return record
  }

  async function history(req, res) {
    ok(res, { share: await getHistory(queryOf(req).get('id')) })
  }

  async function historyAttachment(shareId, fileId) {
    const record = await getHistory(shareId)
    const index = record.snapshot?.entries.findIndex(({ files }) => files.some((entry) => entry.id === fileId)) ?? -1
    if (index < 0) throw fail('not-found', 404)
    const { id: itemId, versionId } = record.entries[index]
    const { version } = await requireItem(itemId, versionId)
    const fileIndex = record.snapshot.entries[index].files.findIndex((entry) => entry.id === fileId)
    const attachment = await store.getFile(itemId, versionId, version.files[fileIndex]?.id)
    if (!attachment) throw fail('not-found', 404)
    return attachment
  }

  async function historyFile(req, res) {
    const query = queryOf(req)
    const attachment = await historyAttachment(query.get('id'), query.get('fileId'))
    return streamFile(req, res, attachment.path, attachment.name)
  }

  async function manageMobileAccess(req, res) {
    const { action } = await readBody(req, 8192)
    if (action !== 'issue' && action !== 'revoke') throw fail('bad-request')
    const revision = ++codeRevision
    mobileCode = null
    if (action === 'revoke') {
      ++revocation
      await store.revokeMobileAccess()
      return ok(res)
    }

    const key = await store.mobileAccessKey(true)
    if (revision !== codeRevision) throw fail('library-access-changed', 409)
    const code = Array.from(randomBytes(8), (byte) => MOBILE_CODE_ALPHABET[byte & 31]).join('')
    const expiresAt = Date.now() + MOBILE_CODE_TTL
    mobileCode = { expected: codeHash(code), key, expiresAt, attempts: 5 }
    ok(res, { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt })
  }

  async function unlockMobile(req, res) {
    const { hostId, code } = await readBody(req, 8192)
    requireMobileHost(hostId)
    const challenge = mobileCode
    if (!challenge || challenge.expiresAt <= Date.now()) {
      mobileCode = null
      throw fail('library-code-invalid', 403)
    }
    const value = typeof code === 'string' ? code.toUpperCase().replace(/[\s-]/g, '') : ''
    if (!timingSafeEqual(codeHash(value), challenge.expected)) {
      if (--challenge.attempts === 0) mobileCode = null
      throw fail('library-code-invalid', 403)
    }
    mobileCode = null
    const nonce = randomBytes(32).toString('base64url')
    const signature = accessSignature(challenge.key, nonce).toString('base64url')
    ok(res, { token: `nl1.${nonce}.${signature}` })
  }

  function mobileAccess(handler) {
    return async (req, res) => {
      const body = await readBody(req, 8192)
      requireMobileHost(body.hostId)
      const match = typeof body.token === 'string' && MOBILE_TOKEN.exec(body.token)
      if (!match) throw fail('library-access-required', 403)
      const revision = revocation
      const key = await store.mobileAccessKey()
      if (!key || !timingSafeEqual(Buffer.from(match[2]), Buffer.from(accessSignature(key, match[1]).toString('base64url')))) {
        throw fail('library-access-required', 403)
      }
      const result = await handler(body)
      if (revision !== revocation) throw fail('library-access-required', 403)
      ok(res, result)
    }
  }

  async function mobileList(body) {
    const filters = Object.fromEntries(LIST_FILTERS.filter((key) => key !== 'sessionId' && body[key] !== undefined)
      .map((key) => [key, body[key]]))
    const [result, registered] = await Promise.all([store.list(filters), registeredWorkspaces()])
    const kinds = new Map(result.items.map(({ id, kind }) => [id, kind]))
    const events = result.events.map(({ id, type, title, at, itemId, versionId, number, source, room, shareId }) => ({
      id, type, title, at, itemId, versionId, number, kind: kinds.get(itemId),
      source: mobileSource(source), room: room && roomLabel(room), shareId,
    }))
    const workspaces = libraryWorkspaces(result.workspaces, registered).map(({ id, label }) => ({ id, label }))
    return { events, workspaces, collections: result.collections, nextBefore: result.nextBefore }
  }

  async function mobileDetail({ id, versionId }) {
    const { item, version } = await requireItem(id, versionId)
    const { kind, title, workspace, tags, collections, versions } = item
    return {
      item: { id: item.id, kind, title, workspace, tags, collections, versions: versions.map(mobileVersion) },
      version: {
        ...mobileVersion(version), text: version.text, url: version.url, source: mobileSource(version.source, true),
        files: version.files.map(({ id, name, size }) => ({ id, name, size })),
      },
    }
  }

  async function mobileLibraryFile({ id, versionId, fileId }) {
    if (typeof versionId !== 'string' || !versionId) throw fail('invalid-selection')
    const attachment = await store.getFile(id, versionId, fileId)
    if (!attachment) throw fail('not-found', 404)
    return mobileFileData(attachment)
  }

  async function mobileHistory({ id }) {
    const { at, room, snapshot } = await getHistory(id)
    return { share: { at, room: roomLabel(room), snapshot } }
  }

  return {
    desktop: [
      ['/state', 'GET', state], ['/item', 'GET', detail], ['/file', 'GET', file],
      ['/save', 'POST', save], ['/upload', 'POST', upload, true], ['/auto', 'POST', auto],
      ['/session', 'GET', session], ['/message', 'POST', message], ['/deliverable', 'POST', deliverable],
      ['/collect', 'POST', collect], ['/ignore', 'POST', ignore],
      ['/preview', 'POST', preview], ['/share', 'POST', share],
      ['/history', 'GET', history], ['/history-file', 'GET', historyFile],
      ['/mobile-access', 'POST', manageMobileAccess],
    ],
    mobile: [
      ['unlock', unlockMobile], ['list', mobileAccess(mobileList)], ['item', mobileAccess(mobileDetail)],
      ['download', mobileAccess(mobileLibraryFile)], ['history', mobileAccess(mobileHistory)],
      ['history-download', mobileAccess(async ({ id, fileId }) => mobileFileData(await historyAttachment(id, fileId)))],
    ],
  }
}
