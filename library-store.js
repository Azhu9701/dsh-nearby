import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { constants, promises as fs, renameSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'

const KINDS = new Set(['file', 'note', 'link', 'card', 'skill', 'plugin', 'pack', 'conversation'])
const SOURCES = new Set(['session', 'room', 'inbox', 'manual'])
const ITEM_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const SHA256 = /^[a-f0-9]{64}$/
const REVISION_PREFIX = 'library-item:'
const MAX_FILES = 32
const MAX_LABELS = 24
const MAX_TEXT_BYTES = 256 * 1024
const MAX_SNAPSHOT_BYTES = 1024 ** 2
const MAX_INDEX_BYTES = 48 * 1024 ** 2
const MAX_SUGGESTIONS = 100
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
const WRITE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0)
const writeQueues = new Map()

function invalid(message, code = 'LIBRARY_INVALID') {
  return Object.assign(new Error(message), { code })
}

function tooLarge(name) {
  return invalid(`${name}超出邻座资料库大小限制`, 'LIBRARY_TOO_LARGE')
}

function unsafeFile() {
  return invalid('邻座资料库只接受普通文件和目录，不接受符号链接', 'LIBRARY_UNSAFE_FILE')
}

function object(value, name) {
  if (!value || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw invalid(`${name}必须是对象`)
  }
  return value
}

function string(value, name, maxBytes, { optional = false, trim = true } = {}) {
  if (value === undefined && optional) return undefined
  if (typeof value !== 'string' || /\u0000/.test(value) || !value.isWellFormed()) throw invalid(`${name}无效`)
  if (Buffer.byteLength(value) > maxBytes) throw tooLarge(name)
  const result = trim ? value.trim() : value
  if (!result && !optional) throw invalid(`${name}不能为空`)
  return result
}

function identifier(value, name, maxBytes = 1024, optional = false) {
  const result = string(value, name, maxBytes, { optional, trim: false })
  if (result !== undefined && (!result || result !== result.trim() || /[\u0000-\u001f\u007f]/.test(result))) {
    throw invalid(`${name}无效`)
  }
  return result
}

function array(value, name, maxItems) {
  if (!Array.isArray(value)) throw invalid(`${name}必须是数组`)
  if (value.length > maxItems) throw tooLarge(name)
  return value
}

function labels(value, name) {
  return [...new Set(Array.from(array(value, name, MAX_LABELS), (label) => string(label, name, 128)))].sort()
}

function at(value, name) {
  if (typeof value !== 'number' && (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value))) {
    throw invalid(`${name}必须是 ISO 日期或毫秒时间戳`)
  }
  const date = new Date(value)
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 0 || date.getUTCFullYear() > 9999) {
    throw invalid(`${name}无效`)
  }
  if (typeof value === 'string') {
    const year = Number(value.slice(0, 4))
    const month = Number(value.slice(5, 7))
    const day = Number(value.slice(8, 10))
    const endOfMonth = new Date(0)
    endOfMonth.setUTCFullYear(year, month, 0)
    if (day > endOfMonth.getUTCDate()) throw invalid(`${name}无效`)
  }
  return date.toISOString()
}

function integer(value, name, min = 0) {
  if (!Number.isSafeInteger(value) || value < min) throw invalid(`${name}无效`)
  return value
}

function sourceOf(value = { type: 'manual' }) {
  object(value, '来源')
  const { type, sessionId, seq, messageId, fileIndex, title, excerpt, at: occurredAt, id } = value
  if (!SOURCES.has(type)) throw invalid('资料来源无效')
  return {
    type,
    ...(sessionId === undefined ? {} : { sessionId: identifier(sessionId, '会话 ID') }),
    ...(seq === undefined ? {} : { seq: integer(seq, '消息序号') }),
    ...(messageId === undefined ? {} : { messageId: identifier(messageId, '消息 ID') }),
    ...(type === 'session' && fileIndex !== undefined ? { fileIndex: integer(fileIndex, '附件序号') } : {}),
    ...(title === undefined ? {} : { title: string(title, '来源标题', 512, { optional: true }) }),
    ...(excerpt === undefined ? {} : { excerpt: string(excerpt, '来源摘录', 8 * 1024, { optional: true, trim: false }) }),
    ...(occurredAt === undefined ? {} : { at: at(occurredAt, '来源时间') }),
    ...(id === undefined ? {} : { id: identifier(id, '来源 ID') }),
  }
}

function deliveryKey(source) {
  if (source?.type === 'session' && source.sessionId && (source.messageId !== undefined || source.seq !== undefined)) {
    const message = [source.type, source.sessionId, source.messageId ?? source.seq]
    if (source.fileIndex !== undefined) message.push(source.fileIndex)
    return JSON.stringify(message)
  }
  if (source?.id !== undefined) return JSON.stringify([source.type, source.id])
}

function explicitKey(key) {
  return `key:${key}`
}

function sameLabels(left, right) {
  return left.length === right.length && left.every((label, index) => label === right[index])
}

function webUrl(value) {
  const result = string(value, '链接', 4096, { optional: true })
  if (!result) return undefined
  let parsed
  try {
    parsed = new URL(result)
  } catch {
    throw invalid('链接无效')
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw invalid('链接无效')
  return result
}

function fileName(value) {
  const name = string(value, '文件名', 512)
  if (name !== basename(name) || /[\\/\u0000-\u001f\u007f]/.test(name) || name === '.' || name === '..') {
    throw invalid('文件名无效')
  }
  return name
}

function filesystemId(value) {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value)
  if (typeof value === 'string' && /^-?\d{1,20}$/.test(value)) return BigInt(value)
  throw invalid('文件标识无效')
}

function canonicalPath(path) {
  const absolute = resolve(path)
  // macOS exposes its system directories under both /private and these fixed aliases.
  if (process.platform === 'darwin' && /^\/(?:var|tmp|etc)(?:\/|$)/.test(absolute)) return `/private${absolute}`
  return absolute
}

async function directoryInfo(path, create = false) {
  try {
    const info = await fs.lstat(path)
    if (!info.isDirectory()) throw unsafeFile()
    return info
  } catch (error) {
    if (error.code !== 'ENOENT' || !create) throw error
    try {
      await fs.mkdir(path, { mode: 0o700 })
    } catch (mkdirError) {
      if (mkdirError.code !== 'EEXIST') throw mkdirError
    }
    return directoryInfo(path)
  }
}

async function validateDirectories(directory, create = false) {
  const { root } = parse(directory)
  let current = root
  for (const part of directory.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, part)
    await directoryInfo(current, create)
  }
}

async function openRegular(path) {
  const before = await fs.lstat(path, { bigint: true })
  if (!before.isFile()) throw unsafeFile()
  let handle
  try {
    handle = await fs.open(path, READ_FLAGS)
    const info = await handle.stat({ bigint: true })
    if (!info.isFile() || before.dev !== info.dev || before.ino !== info.ino) throw unsafeFile()
    return { handle, info }
  } catch (error) {
    await handle?.close()
    if (error.code === 'ELOOP') throw unsafeFile()
    throw error
  }
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function summarizeVersion({ id, number, at: savedAt, title, source, files }) {
  return { id, number, at: savedAt, title, source, files }
}

function summarizeItem({ id, workspace, kind, title, tags, collections, createdAt, updatedAt, versions }) {
  return { id, workspace, kind, title, tags, collections, createdAt, updatedAt, versions: versions.map(summarizeVersion) }
}

function describe(item, version) {
  const visible = summarizeVersion(version)
  if (version.text !== undefined) visible.text = version.text
  if (version.url !== undefined) visible.url = version.url
  return { item: summarizeItem(item), version: visible }
}

function matchVersion(item, versionId) {
  return versionId === undefined ? item.versions.at(-1) : item.versions.find((version) => version.id === versionId)
}

function emptyState() {
  return { schema: 1, items: [], shares: [], workspaces: [], suggestions: [], ignoredSuggestions: [] }
}

function autoEnabled(state, workspace) {
  return workspace !== 'local' && !state.workspaces.some((setting) => setting.id === workspace && setting.automatic === false)
}

function descending(left, right) {
  if (left.at !== right.at) return left.at > right.at ? -1 : 1
  if (left.id === right.id) return 0
  return left.id > right.id ? -1 : 1
}

function encodeBefore({ at: savedAt, id }) {
  return Buffer.from(JSON.stringify([savedAt, id])).toString('base64url')
}

function decodeBefore(value) {
  if (value === undefined || value === '') return undefined
  try {
    const raw = identifier(value, '游标', 4096)
    if (!/^[\w-]+$/.test(raw)) throw invalid('游标无效')
    const parts = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    if (!Array.isArray(parts) || parts.length !== 2) throw invalid('游标无效')
    const cursor = { at: at(parts[0], '游标时间'), id: identifier(parts[1], '游标 ID') }
    if (encodeBefore(cursor) !== raw) throw invalid('游标无效')
    return cursor
  } catch {
    throw invalid('游标无效')
  }
}

function savedEvent(item, version) {
  const { id: versionId, number, at: savedAt, title, source } = version
  return { id: versionId, at: savedAt, type: number === 1 ? 'saved' : 'revised', itemId: item.id, versionId, title, number, source }
}

function sharedEvent(share, item, version, entryIndex) {
  return {
    id: `share:${share.id}:${entryIndex}`,
    at: share.at,
    type: 'shared',
    itemId: item?.id ?? null,
    versionId: version?.id ?? null,
    title: share.title ?? version?.title ?? share.room.name,
    ...(version ? { number: version.number } : {}),
    source: version?.source ?? share.source,
    room: share.room,
    shareId: share.id,
    ...(share.messagesCount === undefined ? {} : { messagesCount: share.messagesCount }),
  }
}

function hasQuery(query, ...fields) {
  return !query || fields.some((field) => typeof field === 'string' && field.toLowerCase().includes(query))
}

function snapshotOf(value) {
  if (value === undefined) return undefined
  object(value, '送达快照')
  let json
  try {
    json = JSON.stringify(value)
  } catch {
    throw invalid('送达快照无效')
  }
  if (typeof json !== 'string') throw invalid('送达快照无效')
  if (Buffer.byteLength(json) > MAX_SNAPSHOT_BYTES) throw tooLarge('送达快照')
  // Only the Host supplies a projection of what was actually sent.
  // Round-trip it without normalizing delivery text or introducing references to caller state.
  return object(JSON.parse(json), '送达快照')
}

export function createLibraryStore(directory, { maxFileBytes } = {}) {
  if (maxFileBytes !== undefined) integer(maxFileBytes, '文件大小限制', 1)
  const fileLimit = maxFileBytes ?? Infinity
  const root = canonicalPath(directory)
  if (root === parse(root).root) throw invalid('资料库目录无效')
  const blobs = join(root, 'blobs')
  const index = join(root, 'index.json')
  const mobileKeyPath = join(root, 'mobile-access.key')

  function serialize(update, queue = root) {
    // During a plugin reload, an old and a new instance may briefly share a directory.
    const result = (writeQueues.get(queue) ?? Promise.resolve()).then(update)
    const settled = result.then(() => {}, () => {})
    writeQueues.set(queue, settled)
    void settled.then(() => {
      if (writeQueues.get(queue) === settled) writeQueues.delete(queue)
    })
    return result
  }

  async function load() {
    let record
    try {
      await validateDirectories(root)
      record = await openRegular(index)
    } catch (error) {
      if (error.code === 'ENOENT') return emptyState()
      throw error
    }
    const { handle, info } = record
    try {
      if (info.size > MAX_INDEX_BYTES) throw tooLarge('资料库索引')
      const data = Buffer.alloc(Number(info.size))
      let offset = 0
      while (offset < data.length) {
        const { bytesRead } = await handle.read(data, offset, data.length - offset, offset)
        if (!bytesRead) throw invalid('资料库索引读取不完整', 'LIBRARY_CORRUPT')
        offset += bytesRead
      }
      let state
      try {
        state = JSON.parse(data.toString('utf8'))
      } catch {
        throw invalid('资料库索引格式无效', 'LIBRARY_CORRUPT')
      }
      if (state?.schema !== 1 || !['items', 'shares', 'workspaces', 'suggestions', 'ignoredSuggestions'].every((key) => Array.isArray(state[key]))) {
        throw invalid('资料库索引格式无效', 'LIBRARY_CORRUPT')
      }
      return state
    } finally {
      await handle.close()
    }
  }

  async function prepareRoot() {
    await validateDirectories(root, true)
    const info = await directoryInfo(root)
    if (process.platform !== 'win32' && (info.mode & 0o077)) await fs.chmod(root, 0o700)
  }

  async function writePrivate(destination, data, commit) {
    await prepareRoot()
    const draft = join(root, `.${randomUUID()}.part`)
    const handle = await fs.open(draft, WRITE_FLAGS, 0o600)
    try {
      try {
        await handle.writeFile(data)
        await handle.sync()
      } finally {
        await handle.close()
      }
      if (commit) {
        // A room share commits its receipt and live item in the same event-loop turn.
        commit(() => renameSync(draft, destination))
      } else {
        await fs.rename(draft, destination)
      }
    } catch (error) {
      await fs.rm(draft, { force: true })
      throw error
    }
  }

  async function persist(state, commit) {
    const json = JSON.stringify(state)
    if (Buffer.byteLength(json) > MAX_INDEX_BYTES) throw tooLarge('资料库索引')
    await writePrivate(index, json, commit)
  }

  async function readMobileAccessKey() {
    let file
    try {
      await validateDirectories(root)
      file = await openRegular(mobileKeyPath)
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
    try {
      const key = Buffer.alloc(32)
      const { bytesRead } = await file.handle.read(key)
      if (file.info.size !== 32n || bytesRead !== key.length) throw invalid('手机访问授权文件无效', 'LIBRARY_CORRUPT')
      return key
    } finally {
      await file.handle.close()
    }
  }

  async function writeMobileAccessKey() {
    const key = randomBytes(32)
    await writePrivate(mobileKeyPath, key)
    return key
  }

  function mobileAccessKey(create = false) {
    if (!create) return serialize(readMobileAccessKey, mobileKeyPath)
    return serialize(async () => (await readMobileAccessKey()) ?? writeMobileAccessKey(), mobileKeyPath)
  }

  function revokeMobileAccess() {
    return serialize(writeMobileAccessKey, mobileKeyPath)
  }

  async function stageFile(file, staged) {
    object(file, '文件')
    if (typeof file.path !== 'string' || !isAbsolute(file.path) || /\u0000/.test(file.path)) throw invalid('文件路径无效')
    const path = canonicalPath(file.path)
    const name = fileName(file.name ?? basename(path))
    const identity = file.identity === undefined ? undefined : object(file.identity, '文件标识')
    await validateDirectories(dirname(path))
    const { handle: input, info } = await openRegular(path)
    try {
      if (identity && (info.dev !== filesystemId(identity.dev) || info.ino !== filesystemId(identity.ino) ||
          (identity.mtimeNs !== undefined && info.mtimeNs !== filesystemId(identity.mtimeNs)) ||
          (identity.ctimeNs !== undefined && info.ctimeNs !== filesystemId(identity.ctimeNs)))) {
        throw invalid('待保存文件已发生变化，请重新选择', 'LIBRARY_FILE_CHANGED')
      }
      if (info.size > fileLimit) throw tooLarge('文件')
      await prepareRoot()
      await directoryInfo(blobs, true)
      const draft = join(blobs, `.${randomUUID()}.part`)
      const output = await fs.open(draft, WRITE_FLAGS, 0o600)
      staged.push(draft)
      const hash = createHash('sha256')
      const buffer = Buffer.allocUnsafe(256 * 1024)
      let size = 0
      try {
        while (true) {
          const { bytesRead } = await input.read(buffer, 0, buffer.length, size)
          if (!bytesRead) break
          size += bytesRead
          if (size > fileLimit) throw tooLarge('文件')
          const chunk = buffer.subarray(0, bytesRead)
          hash.update(chunk)
          await output.writeFile(chunk)
        }
        const after = await input.stat({ bigint: true })
        if (BigInt(size) !== info.size || after.size !== info.size || after.mtimeNs !== info.mtimeNs || after.ctimeNs !== info.ctimeNs) {
          throw invalid('复制期间文件已发生变化，请重新保存', 'LIBRARY_FILE_CHANGED')
        }
        await output.sync()
      } finally {
        await output.close()
      }
      return { draft, id: randomUUID(), name, size, sha256: hash.digest('hex') }
    } finally {
      await input.close()
    }
  }

  async function linkBlob({ draft, sha256, size }, created) {
    const path = join(blobs, sha256)
    try {
      await fs.link(draft, path)
      created.push(path)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      const { handle, info } = await openRegular(path)
      await handle.close()
      if (info.size !== BigInt(size)) throw invalid('资料库文件与索引大小不一致', 'LIBRARY_CORRUPT')
    }
  }

  async function removeDrafts(paths) {
    await Promise.allSettled(paths.map((path) => fs.rm(path, { force: true })))
  }

  async function save(input) {
    object(input, '资料')
    const workspace = identifier(input.workspace, '工作区', 4096)
    const key = identifier(input.key, '资料键', 4096, true)
    const { kind } = input
    if (!KINDS.has(kind)) throw invalid('资料类型无效')
    const title = string(input.title, '标题', 512)
    const revisedId = key?.startsWith(REVISION_PREFIX) ? key.slice(REVISION_PREFIX.length) : undefined
    if (revisedId !== undefined && !ITEM_ID.test(revisedId)) throw invalid('修改的资料 ID 无效')
    const source = input.source === undefined ? undefined : sourceOf(input.source)
    const files = input.files === undefined ? undefined : array(input.files, '文件', MAX_FILES)
    const tags = input.tags === undefined ? undefined : labels(input.tags, '标签')
    const collections = input.collections === undefined ? undefined : labels(input.collections, '收藏组')
    const text = string(input.text, '正文', MAX_TEXT_BYTES, { optional: true, trim: false })
    const url = webUrl(input.url)
    const automatic = input.automatic === true

    return serialize(async () => {
      const state = await load()
      if (automatic && !autoEnabled(state, workspace)) return null
      const incomingDelivery = deliveryKey(source)
      if (input.once === true && incomingDelivery) {
        if (key && state.ignoredSuggestions.includes(key)) return { already: true }
        for (const saved of state.items) {
          const version = saved.versions.findLast((entry) => entry.deliveries.includes(incomingDelivery))
          if (version) return { ...describe(saved, version), already: true }
        }
      }
      const workspaceItems = state.items.filter((entry) => entry.workspace === workspace)
      let matchKey = key ? explicitKey(key) : incomingDelivery ? `delivery:${digest(incomingDelivery)}` : undefined
      let item = revisedId === undefined
        ? workspaceItems.find((entry) => entry.key === matchKey)
        : workspaceItems.find((entry) => entry.id === revisedId)
      if (revisedId !== undefined && !item) throw invalid('找不到要修改的资料', 'LIBRARY_NOT_FOUND')
      if (item && item.kind !== kind) throw invalid('资料类型不能修改')
      if (item) matchKey = item.key
      const previous = item?.versions.at(-1)
      const content = {
        title,
        text: text ?? previous?.text,
        url: input.url === undefined ? previous?.url : url,
        source: source ?? previous?.source ?? sourceOf(),
      }
      if (kind === 'link' && !content.url) throw invalid('链接资料必须包含链接')
      if (kind === 'file' && !(files ?? previous?.files)?.length) throw invalid('文件资料必须包含文件')

      const staged = []
      const created = []
      let committed = false
      try {
        const additions = []
        for (const file of files ?? []) additions.push(await stageFile(file, staged))
        const versionFiles = files === undefined ? previous?.files ?? [] : additions.map(({ draft, ...file }) => file)
        const signature = digest([
          kind, content.title, content.text, content.url,
          versionFiles.map(({ name, size, sha256 }) => [name, size, sha256]),
        ])
        if (!matchKey) {
          matchKey = `content:${signature}`
          item = workspaceItems.find((entry) => entry.key === matchKey)
        }
        const latest = item?.versions.at(-1)
        const itemTags = tags ?? item?.tags ?? []
        const itemCollections = collections ?? item?.collections ?? []
        if (latest?.signature === signature) {
          const labelsChanged = !sameLabels(item.tags, itemTags) || !sameLabels(item.collections, itemCollections)
          const newDelivery = incomingDelivery && !latest.deliveries.includes(incomingDelivery)
          if (newDelivery) latest.deliveries.push(incomingDelivery)
          if (labelsChanged) {
            Object.assign(item, { tags: itemTags, collections: itemCollections, updatedAt: new Date().toISOString() })
          }
          if (labelsChanged || newDelivery) await persist(state)
          return describe(item, latest)
        }
        if (incomingDelivery && !revisedId) {
          const retry = item?.versions.findLast((version) => version.signature === signature && version.deliveries.includes(incomingDelivery))
          if (retry) return describe(item, retry)
        }

        const savedAt = new Date().toISOString()
        const version = {
          id: randomUUID(), number: (latest?.number ?? 0) + 1, at: savedAt, ...content,
          files: versionFiles, signature, deliveries: incomingDelivery ? [incomingDelivery] : [],
        }
        if (!item) {
          item = { id: randomUUID(), key: matchKey, workspace, kind, createdAt: savedAt, versions: [] }
          state.items.push(item)
        }
        Object.assign(item, { title, tags: itemTags, collections: itemCollections, updatedAt: savedAt })
        item.versions.push(version)
        state.suggestions = state.suggestions.filter((candidate) => candidate.workspace !== workspace || explicitKey(candidate.key) !== matchKey)
        for (const addition of additions) await linkBlob(addition, created)
        await persist(state)
        committed = true
        return describe(item, version)
      } finally {
        await removeDrafts(committed ? staged : [...staged, ...created])
      }
    })
  }

  async function get(itemId, versionId) {
    if (typeof itemId !== 'string' || !ITEM_ID.test(itemId)) return null
    const item = (await load()).items.find((entry) => entry.id === itemId)
    const version = item && matchVersion(item, versionId)
    return version ? describe(item, version) : null
  }

  async function getFile(itemId, versionId, fileId) {
    if (typeof fileId !== 'string' || !ITEM_ID.test(fileId)) return null
    const detail = await get(itemId, versionId)
    const file = detail?.version.files.find(({ id }) => id === fileId)
    if (!file || !SHA256.test(file.sha256)) return null
    const path = join(blobs, file.sha256)
    try {
      await validateDirectories(blobs)
      const { handle, info } = await openRegular(path)
      await handle.close()
      if (info.size !== BigInt(file.size)) throw invalid('资料库文件与索引大小不一致', 'LIBRARY_CORRUPT')
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
    return { path, name: file.name, size: file.size, sha256: file.sha256 }
  }

  async function list(filters = {}) {
    object(filters, '查找条件')
    const { since, until, before } = filters
    const workspace = identifier(filters.workspace, '工作区', 4096, true)
    const sessionId = identifier(filters.sessionId, '会话 ID', 1024, true)
    const collection = string(filters.collection, '收藏组', 128, { optional: true })
    const q = string(filters.q, '关键词', 1024, { optional: true })?.toLowerCase()
    const rawLimit = typeof filters.limit === 'string' && /^\d+$/.test(filters.limit) ? Number(filters.limit) : filters.limit
    const limit = rawLimit === undefined ? 30 : Math.min(integer(rawLimit, '条数', 1), 100)
    const cursor = decodeBefore(before)
    const start = since === undefined ? undefined : at(since, '开始时间')
    const end = until === undefined ? undefined : at(until, '结束时间')
    if (start && end && start > end) throw invalid('开始时间不能晚于结束时间')
    const state = await load()
    const items = new Map(state.items.map((item) => [item.id, item]))
    const workspaces = new Map(state.workspaces.map(({ id, automatic }) => [id, id !== 'local' && automatic !== false]))
    const collections = new Set()
    const sessions = new Map()
    const events = []

    function addSession(source, savedAt) {
      if (!source?.sessionId) return
      const previous = sessions.get(source.sessionId)
      if (!previous || savedAt > previous.at) {
        sessions.set(source.sessionId, { id: source.sessionId, title: source.title || previous?.title || source.sessionId, at: savedAt })
      }
    }

    for (const item of state.items) {
      if (!workspaces.has(item.workspace)) workspaces.set(item.workspace, item.workspace !== 'local')
      if (workspace && workspace !== item.workspace) continue
      for (const label of item.collections) collections.add(label)
      for (const version of item.versions) {
        addSession(version.source, version.at)
        if (collection && !item.collections.includes(collection)) continue
        if (sessionId && version.source.sessionId !== sessionId) continue
        if (!hasQuery(q, version.title, version.text, version.url, version.source.title, version.source.excerpt,
          ...item.tags, ...item.collections, ...version.files.map((file) => file.name))) continue
        events.push(savedEvent(item, version))
      }
    }
    for (const share of state.shares) {
      if (share.workspace && !workspaces.has(share.workspace)) workspaces.set(share.workspace, share.workspace !== 'local')
      if (!workspace || share.workspace === workspace) addSession(share.source, share.at)
      const excerptMatches = Boolean(q && Array.isArray(share.snapshot?.messages) &&
        share.snapshot.messages.some((message) => hasQuery(q, message?.text, message?.title)))
      const firstRow = events.length
      for (const [entryIndex, entry] of share.entries.entries()) {
        const item = items.get(entry.id)
        const version = item && matchVersion(item, entry.versionId)
        if (!version || (workspace && item.workspace !== workspace) || (collection && !item.collections.includes(collection))) continue
        if (sessionId && version.source.sessionId !== sessionId && share.source?.sessionId !== sessionId) continue
        if (!excerptMatches && !hasQuery(q, share.title, share.room.name, version.title, version.text, version.url,
          version.source.title, version.source.excerpt, ...item.tags, ...item.collections, ...version.files.map((file) => file.name))) continue
        events.push(sharedEvent(share, item, version, entryIndex))
      }
      if (events.length === firstRow && (!share.entries.length || share.messagesCount > 0) && !collection &&
          (!workspace || share.workspace === workspace) && (!sessionId || share.source?.sessionId === sessionId) &&
          (excerptMatches || hasQuery(q, share.title, share.room.name, share.source?.title, share.source?.excerpt))) {
        events.push(sharedEvent(share, undefined, undefined, share.entries.length))
      }
    }
    const ordered = events.filter((event) => (!start || event.at >= start) && (!end || event.at < end) &&
      (!cursor || descending(event, cursor) > 0)).sort(descending)
    const page = ordered.slice(0, limit)
    const itemIds = new Set(page.map((event) => event.itemId).filter(Boolean))
    return {
      items: [...itemIds].map((id) => summarizeItem(items.get(id))),
      events: page,
      workspaces: [...workspaces].sort(([left], [right]) => left.localeCompare(right)).map(([id, automatic]) => ({ id, automatic })),
      collections: [...collections].sort(),
      sessions: [...sessions.values()].sort(descending).slice(0, 200).map(({ id, title }) => ({ id, title })),
      ...(ordered.length > limit ? { nextBefore: encodeBefore(page.at(-1)) } : {}),
    }
  }

  async function setAuto(workspace, enabled) {
    const id = identifier(workspace, '工作区', 4096)
    if (typeof enabled !== 'boolean') throw invalid('自动收集状态无效')
    return serialize(async () => {
      const state = await load()
      const setting = state.workspaces.find((entry) => entry.id === id)
      if (setting?.automatic === enabled) return enabled
      if (setting) setting.automatic = enabled
      else state.workspaces.push({ id, automatic: enabled })
      if (!enabled) state.suggestions = state.suggestions.filter((candidate) => candidate.workspace !== id)
      await persist(state)
      return enabled
    })
  }

  async function isAuto(workspace) {
    const id = identifier(workspace, '工作区', 4096)
    return autoEnabled(await load(), id)
  }

  async function collectedSources(sessionId) {
    const id = identifier(sessionId, '会话 ID')
    const prefix = JSON.stringify(['session', id]).slice(0, -1) + ','
    const { items, ignoredSuggestions } = await load()
    const sources = new Set()
    for (const item of items) {
      for (const version of item.versions) {
        const { source } = version
        if (source.type === 'session' && source.sessionId === id && Number.isSafeInteger(source.seq)) {
          if (source.fileIndex !== undefined) sources.add(`${source.seq}:${source.fileIndex}`)
          else sources.add(String(source.seq))
        }
        // Identical bytes can have several delivery coordinates without making another version.
        for (const delivery of version.deliveries) {
          if (!delivery.startsWith(prefix)) continue
          const [, , seq, index] = JSON.parse(delivery)
          if (Number.isSafeInteger(seq) && Number.isSafeInteger(index)) sources.add(`${seq}:${index}`)
        }
      }
    }
    return { saved: sources, ignored: new Set(ignoredSuggestions) }
  }

  async function recordShare(input, commit) {
    object(input, '分享')
    const id = identifier(input.id, '分享 ID', 512)
    const workspace = identifier(input.workspace, '工作区', 4096, true)
    const title = string(input.title, '分享标题', 512, { optional: true })
    const room = object(input.room, '房间')
    const source = input.source === undefined ? undefined : sourceOf(input.source)
    const occurredAt = input.at === undefined ? undefined : at(input.at, '分享时间')
    const messagesCount = input.messagesCount === undefined ? undefined : integer(input.messagesCount, '选中消息数量')
    const shareRoom = {
      id: identifier(room.id, '房间 ID', 512),
      code: identifier(room.code, '房间码', 128),
      name: string(room.name, '房间名称', 512),
    }
    const entries = Array.from(array(input.entries, '分享资料', 100), (entry) => {
      object(entry, '分享资料')
      if (typeof entry.id !== 'string' || !ITEM_ID.test(entry.id) ||
          typeof entry.versionId !== 'string' || !ITEM_ID.test(entry.versionId)) throw invalid('分享资料引用无效')
      return { id: entry.id, versionId: entry.versionId }
    })
    const snapshot = snapshotOf(input.snapshot)
    return serialize(async () => {
      const state = await load()
      const previous = state.shares.find((share) => share.id === id)
      if (previous) return previous
      for (const entry of entries) {
        const item = state.items.find((candidate) => candidate.id === entry.id)
        if (!item || !matchVersion(item, entry.versionId)) throw invalid('找不到要分享的资料版本', 'LIBRARY_NOT_FOUND')
      }
      const share = {
        id, at: occurredAt ?? new Date().toISOString(), room: shareRoom, entries,
        ...(title === undefined ? {} : { title }),
        ...(workspace === undefined ? {} : { workspace }),
        ...(source === undefined ? {} : { source }),
        ...(messagesCount === undefined ? {} : { messagesCount }),
        ...(snapshot === undefined ? {} : { snapshot }),
      }
      state.shares.push(share)
      await persist(state, commit)
      return share
    })
  }

  async function getShare(shareId) {
    if (typeof shareId !== 'string' || !shareId || Buffer.byteLength(shareId) > 512) return null
    return (await load()).shares.find((share) => share.id === shareId) ?? null
  }

  async function ignoreSuggestion(key) {
    key = identifier(key, '收集建议键', 4096)
    return serialize(async () => {
      const state = await load()
      if (state.ignoredSuggestions.includes(key)) return
      state.ignoredSuggestions.push(key)
      state.suggestions = state.suggestions.filter((candidate) => candidate.key !== key)
      await persist(state)
    })
  }

  async function isSuggestionIgnored(key) {
    key = identifier(key, '收集建议键', 4096)
    return (await load()).ignoredSuggestions.includes(key)
  }

  async function recordSuggestion(input) {
    object(input, '收集建议')
    const candidate = {
      key: identifier(input.key, '收集建议键', 4096),
      workspace: identifier(input.workspace, '工作区', 4096),
      sessionId: identifier(input.sessionId, '会话 ID'),
      seq: integer(input.seq, '消息序号'),
      ...(input.messageId === undefined ? {} : { messageId: identifier(input.messageId, '消息 ID') }),
      title: string(input.title, '建议标题', 512),
      text: string(input.text, '建议正文', MAX_TEXT_BYTES, { trim: false }),
      at: at(input.at, '建议时间'),
    }
    return serialize(async () => {
      const state = await load()
      const { key, workspace } = candidate
      if (!autoEnabled(state, workspace) || state.ignoredSuggestions.includes(key) ||
          state.items.some((item) => item.key === explicitKey(key) && item.workspace === workspace)) return null
      const existing = state.suggestions.find((suggestion) => suggestion.key === key && suggestion.workspace === workspace)
      if (existing) return existing
      state.suggestions.unshift(candidate)
      state.suggestions.sort((left, right) => right.at.localeCompare(left.at))
      state.suggestions.length = Math.min(state.suggestions.length, MAX_SUGGESTIONS)
      await persist(state)
      return candidate
    })
  }

  async function listSuggestions(workspace) {
    const id = identifier(workspace, '工作区', 4096, true)
    return (await load()).suggestions.filter((candidate) => !id || candidate.workspace === id)
  }

  return {
    list, get, save, setAuto, isAuto, collectedSources, recordShare, getShare, getFile,
    ignoreSuggestion, isSuggestionIgnored, recordSuggestion, listSuggestions, mobileAccessKey, revokeMobileAccess,
  }
}
