import { createHash } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, normalize, relative, sep } from 'node:path'

const LOCAL = 'local'
const MAX_MESSAGES = 80
const MAX_SELECTION_BYTES = 1024 * 1024
const MAX_NOTE_BYTES = 256 * 1024
const MAX_PREVIEW_EVENTS = 8192
const RECENT_EVENTS = 2048
const MAX_COLLECTION_ITEMS = 32
const MAX_COLLECTION_FILE_CHECKS = 64
const MAX_COLLECTION_EXCERPT = 1200
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g

function failure(code, status) {
  return Object.assign(new Error(code), { code, status })
}

function validId(value) {
  return typeof value === 'string' && value.length > 0 && value === value.trim() && value.isWellFormed() &&
    Buffer.byteLength(value) <= 1024 && !/[\u0000-\u001f\u007f]/.test(value)
}

function validSessionId(value) {
  return validId(value) && value !== '.' && value !== '..' && !/[\\/]/.test(value)
}

function coordinate(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function eventTime(event) {
  if (!Number.isFinite(event?.time)) return undefined
  const date = new Date(event.time)
  if (date.getUTCFullYear() >= 0 && date.getUTCFullYear() <= 9999) return date.toISOString()
}

function clip(text, bytes) {
  if (Buffer.byteLength(text) <= bytes) return text
  const buffer = Buffer.from(text.slice(0, bytes))
  let end = bytes
  while ((buffer[end] & 0xc0) === 0x80) end--
  return buffer.subarray(0, end).toString('utf8')
}

function safeText(text) {
  return text.replace(CONTROL, '').toWellFormed()
}

function label(text, fallback) {
  return (typeof text === 'string' && clip(safeText(text).replace(/\s+/g, ' ').trim(), 512)) || fallback
}

function messageOf(event) {
  // Append-origin events are Chat's durable transcript. Surface replacements are model-only.
  if (event?.surfaceOp !== 'append' || !coordinate(event.seq)) return undefined
  const role = event.type === 'user/message' ? 'user' : event.type === 'assistant/message' ? 'assistant' : undefined
  if (!role) return undefined
  const message = role === 'user' ? event.data : event.data?.message
  const at = eventTime(event)
  if (!at || !validId(message?.id) || message.source?.kind !== (role === 'user' ? 'user' : 'model') ||
      message.role !== role || !Array.isArray(message.content)) return undefined
  const text = message.content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => safeText(block.text)).join('\n')
  if (!text.trim()) return undefined
  return { seq: event.seq, messageId: message.id, role, text, at }
}

function keyOf(kind, ...parts) {
  return `session-${kind}:${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`
}

function messageKey({ sessionId, messageId }) {
  return keyOf('message', sessionId, messageId)
}

function messageTitle(text, fallback) {
  return label(text.trimStart().split('\n', 1)[0].replace(/^#{1,6}\s+/, ''), fallback)
}

function atDelivery({ identity }, event) {
  // Presentation timestamps have millisecond precision, unlike filesystem timestamps.
  const time = BigInt(Math.trunc(event.time))
  return BigInt(identity.mtimeNs) / 1_000_000n <= time && BigInt(identity.ctimeNs) / 1_000_000n <= time
}

function presentedAtPath(file, path) {
  return hostPath(file?.path) && normalize(file.path) === path
}

function isWithin(root, path) {
  const suffix = relative(root, path)
  return suffix === '' || (suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix))
}

function hostPath(path) {
  return typeof path === 'string' && isAbsolute(path) && !path.includes('\u0000')
}

function privateRoots() {
  return [process.env.DSH_HOME, join(homedir(), '.dsh')].filter(hostPath)
}

function presentedFiles(event) {
  const { type, seq, data } = event ?? {}
  if (type !== 'deliverables/presented' || !coordinate(seq) || !eventTime(event) ||
      !coordinate(data?.turn) || !validId(data.callId) || !Array.isArray(data.files)) return undefined
  return data.files
}

function artifactProposal(message) {
  if (!message || message.text.length < 160 || Buffer.byteLength(message.text) > MAX_NOTE_BYTES) return false
  // Product-like long forms can be suggested for review. A suggestion never saves a document.
  return /(?:^|\n)#{1,4}\s+\S/.test(message.text) || /\n\s*\n[\s\S]*\n\s*\n/.test(message.text)
}

export function createLibrarySessions(ctx, store) {
  function service(name) {
    try { return typeof ctx.get === 'function' ? ctx.get(name) : ctx[name] } catch { return undefined }
  }

  function available() {
    return typeof service('sessionQuery')?.observeSession === 'function'
  }

  function workspaces() {
    return (service('workspaceRegistry')?.list?.() ?? [])
      .filter((workspace) => validId(workspace.id) && workspace.id !== LOCAL)
      .map((workspace) => ({ id: workspace.id, label: label(workspace.title, workspace.id) }))
  }

  async function registeredWorkspace(sessionId, cwd) {
    const registry = service('workspaceRegistry')
    const members = (registry?.list?.() ?? []).filter((workspace) => workspace.sessionIds?.includes(sessionId))
    if (members.length === 1) return members[0]
    if (!hostPath(cwd)) return undefined
    try { return await registry?.resolveByPath?.(cwd) } catch { return undefined }
  }

  function stillRegistered(workspace) {
    if (!workspace) return false
    const registry = service('workspaceRegistry')
    const current = typeof registry?.get === 'function'
      ? registry.get(workspace.id)
      : registry?.list?.().find(({ id }) => id === workspace.id)
    return current?.path === workspace.path
  }

  async function observe(sessionId, use) {
    if (!validSessionId(sessionId)) throw failure('INVALID_SESSION_SELECTION', 400)
    const query = service('sessionQuery')
    if (typeof query?.observeSession !== 'function') throw failure('SESSION_UNAVAILABLE', 503)
    let observation
    try {
      observation = await query.observeSession(sessionId, { projectionMode: 'none' })
    } catch (error) {
      if (error?.code === 'SESSION_QUERY_SESSION_NOT_FOUND') throw failure('SESSION_NOT_FOUND', 404)
      throw error
    }
    if (!observation) throw failure('SESSION_NOT_FOUND', 404)
    try {
      if (observation.header?.id !== sessionId) throw failure('SESSION_NOT_FOUND', 404)
      const events = observation.events
      const title = label(events.findLast((event) => event.type === 'session/title')?.data?.title, '未命名会话')
      const workspace = await registeredWorkspace(sessionId, observation.header.cwd)
      return await use(events, { sessionId, title, workspace: workspace?.id ?? LOCAL }, workspace)
    } finally {
      observation[Symbol.dispose]?.()
    }
  }

  async function read(sessionId, before) {
    if (before !== undefined && !coordinate(before)) throw failure('INVALID_SESSION_SELECTION', 400)
    return observe(sessionId, (events, metadata) => {
      const messages = []
      let bytes = 0
      let clipped = false
      const end = Math.min(before ?? events.length, events.length)
      const start = Math.max(0, end - MAX_PREVIEW_EVENTS)
      let nextBefore = start || undefined
      for (let index = end - 1; index >= start; index--) {
        const message = messageOf(events[index])
        if (!message) continue
        const size = Buffer.byteLength(message.text)
        if (messages.length >= MAX_MESSAGES || (bytes > 0 && bytes + size > MAX_SELECTION_BYTES)) {
          nextBefore = messages.at(-1).seq
          break
        }
        if (size > MAX_SELECTION_BYTES) {
          messages.push({ ...message, text: clip(message.text, MAX_SELECTION_BYTES), truncated: true })
          clipped = true
        } else {
          messages.push(message)
        }
        bytes += size
      }
      return { id: sessionId, title: metadata.title, workspace: metadata.workspace, messages: messages.reverse(),
        ...(nextBefore !== undefined ? { nextBefore } : {}),
        ...(clipped || nextBefore !== undefined ? { truncated: true } : {}) }
    })
  }

  async function selectMessages(refs) {
    if (!Array.isArray(refs)) throw failure('INVALID_SESSION_SELECTION', 400)
    if (refs.length > MAX_MESSAGES) throw failure('SESSION_SELECTION_TOO_LARGE', 413)
    const bySession = new Map()
    const order = []
    for (const ref of refs) {
      if (!validSessionId(ref?.sessionId) || !coordinate(ref.seq)) throw failure('INVALID_SESSION_SELECTION', 400)
      if (!bySession.has(ref.sessionId)) bySession.set(ref.sessionId, new Map())
      const messages = bySession.get(ref.sessionId)
      if (!messages.has(ref.seq)) order.push({ messages, seq: ref.seq })
      messages.set(ref.seq, undefined)
    }
    let bytes = 0
    for (const [sessionId, messages] of bySession) {
      await observe(sessionId, (events, metadata) => {
        for (const seq of messages.keys()) {
          const message = events[seq]?.seq === seq ? messageOf(events[seq]) : undefined
          if (!message) throw failure('SESSION_MESSAGE_NOT_FOUND', 404)
          bytes += Buffer.byteLength(message.text)
          if (bytes > MAX_SELECTION_BYTES) throw failure('SESSION_SELECTION_TOO_LARGE', 413)
          messages.set(seq, { ...metadata, ...message })
        }
      })
    }
    return order.map(({ messages, seq }) => messages.get(seq))
  }

  async function saveMessage({ sessionId, messageId, seq, tags, collections, once } = {}) {
    if ((messageId === undefined && seq === undefined) || (seq !== undefined && !coordinate(seq)) ||
        (messageId !== undefined && !validId(messageId))) throw failure('INVALID_SESSION_SELECTION', 400)
    const message = await observe(sessionId, (events, metadata) => {
      const event = seq === undefined
        ? events.findLast((entry) => entry.type === 'assistant/message' && entry.surfaceOp === 'append' &&
          entry.data?.message?.id === messageId)
        : events[seq]?.seq === seq ? events[seq] : undefined
      const textMessage = messageOf(event)
      if (textMessage?.role !== 'assistant' || (messageId !== undefined && messageId !== textMessage.messageId)) {
        throw failure('SESSION_MESSAGE_NOT_FOUND', 404)
      }
      return { ...metadata, ...textMessage }
    })
    if (Buffer.byteLength(message.text) > MAX_NOTE_BYTES) throw failure('SESSION_SELECTION_TOO_LARGE', 413)
    const { title, text, at } = message
    return store.save({ workspace: message.workspace, key: messageKey(message), kind: 'note',
      title: messageTitle(text, title), text,
      source: { type: 'session', sessionId, seq: message.seq, messageId: message.messageId, title, excerpt: clip(text, 8 * 1024), at },
      files: [], tags, collections, once })
  }

  async function localFile(sessionId, workspace, file, signal = new AbortController().signal) {
    if (!hostPath(file?.path)) throw failure('DELIVERABLE_UNSUPPORTED', 422)
    if (!hostPath(workspace?.path)) throw failure('DELIVERABLE_OUTSIDE_WORKSPACE', 403)
    const path = normalize(file.path)
    const root = normalize(workspace.path)
    if (path === root || !isWithin(root, path)) throw failure('DELIVERABLE_OUTSIDE_WORKSPACE', 403)
    const workspaceFiles = service('workspaceFiles')
    const fs = service('fs')
    if (!workspaceFiles?.scopeOf || !workspaceFiles.stat || !fs?.processPathFromHostPath || !fs.resolve || !fs.processPath) {
      throw failure('DELIVERABLE_UNSUPPORTED', 422)
    }
    try {
      const inputPath = fs.processPathFromHostPath(path)
      if (inputPath === undefined || fs.processPath(await fs.resolve(inputPath)) !== path) {
        throw failure('DELIVERABLE_UNSUPPORTED', 422)
      }
      const roots = await Promise.all(privateRoots().map((directory) => realpath(directory).catch(() => normalize(directory))))
      if (roots.some((directory) => isWithin(directory, path)) || relative(root, path).split(sep).includes('.git')) {
        throw failure('DELIVERABLE_OUTSIDE_WORKSPACE', 403)
      }
      signal.throwIfAborted()
      const scope = await workspaceFiles.scopeOf(sessionId, signal)
      if (!scope) throw failure('DELIVERABLE_UNAVAILABLE', 422)
      const info = await workspaceFiles.stat(scope, file.path, signal)
      if (info.absolutePath !== path || await realpath(root) !== root || await realpath(path) !== path) {
        throw failure('DELIVERABLE_OUTSIDE_WORKSPACE', 403)
      }
      const entry = await lstat(path, { bigint: true })
      const name = basename(path)
      if (!entry.isFile() || !validId(name) || /\\/.test(name) || Buffer.byteLength(name) > 512) {
        throw failure('DELIVERABLE_UNAVAILABLE', 422)
      }
      return { path, name, identity: {
        dev: String(entry.dev), ino: String(entry.ino), mtimeNs: String(entry.mtimeNs), ctimeNs: String(entry.ctimeNs),
      } }
    } catch (error) {
      signal.throwIfAborted()
      if (error?.status) throw error
      throw failure('DELIVERABLE_UNAVAILABLE', 422)
    }
  }

  async function persistFile(metadata, workspace, event, file, fileIndex, { automatic, tags, collections, candidate, signal } = {}) {
    if (!stillRegistered(workspace)) throw failure('DELIVERABLE_OUTSIDE_WORKSPACE', 403)
    if (automatic && !await store.isAuto(workspace.id)) return undefined
    const sourceFile = await localFile(metadata.sessionId, workspace, file, signal)
    if (!stillRegistered(workspace)) throw failure('DELIVERABLE_OUTSIDE_WORKSPACE', 403)
    if (candidate && (!atDelivery(sourceFile, event) || sourceFile.path !== candidate.path ||
        Object.keys(sourceFile.identity).some((key) => sourceFile.identity[key] !== candidate.identity[key]))) {
      throw failure('LIBRARY_FILE_CHANGED', 409)
    }
    signal?.throwIfAborted()
    const description = typeof file.description === 'string' ? clip(safeText(file.description), 8 * 1024) : undefined
    return store.save({ workspace: workspace.id, key: keyOf('file', relative(workspace.path, sourceFile.path)), kind: 'file',
      title: sourceFile.name, source: { type: 'session', sessionId: metadata.sessionId, seq: event.seq, fileIndex,
        title: metadata.title, at: eventTime(event), ...(description ? { excerpt: description } : {}) },
      files: [sourceFile], tags, collections, automatic, once: Boolean(candidate) })
  }

  async function saveDeliverable({ sessionId, seq, fileIndex, tags, collections } = {}) {
    if (!coordinate(seq) || !coordinate(fileIndex)) throw failure('INVALID_SESSION_SELECTION', 400)
    const { metadata, workspace, event, file } = await observe(sessionId, (events, metadata, workspace) => {
      const event = events[seq]
      const file = event?.seq === seq ? presentedFiles(event)?.[fileIndex] : undefined
      if (file === undefined) throw failure('DELIVERABLE_NOT_FOUND', 404)
      return { metadata, workspace, event, file }
    })
    return persistFile(metadata, workspace, event, file, fileIndex, { tags, collections })
  }

  async function collectCandidates(sessionId, signal) {
    return observe(sessionId, async (events, metadata, workspace) => {
      const { saved, ignored } = await store.collectedSources(sessionId)
      const candidates = []
      const completed = new Set()
      const seenFiles = new Set()
      let fileChecks = 0
      const start = Math.max(0, events.length - MAX_PREVIEW_EVENTS)
      for (let index = events.length - 1; index >= start && candidates.length < MAX_COLLECTION_ITEMS; index--) {
        signal?.throwIfAborted()
        const event = events[index]
        const turn = event.data?.turn
        if (event.type === 'turn/end' && event.data?.reason?.kind === 'completed' && coordinate(turn)) {
          completed.add(turn)
          continue
        }
        if (event.type === 'assistant/message' && event.surfaceOp === 'append') {
          if (!completed.delete(turn) || event.data.interrupted || saved.has(String(event.seq))) continue
          const message = messageOf(event)
          if (!message || Buffer.byteLength(message.text) > MAX_NOTE_BYTES ||
              ignored.has(messageKey({ sessionId, messageId: message.messageId }))) continue
          candidates.push({ kind: 'note', seq: message.seq, messageId: message.messageId,
            title: messageTitle(message.text, metadata.title), text: clip(message.text, MAX_COLLECTION_EXCERPT) })
          continue
        }
        if (!workspace || fileChecks >= MAX_COLLECTION_FILE_CHECKS) continue
        const files = presentedFiles(event)
        if (!files) continue
        // The last presentation of a path is the only one that can still match the live file.
        for (let fileIndex = files.length - 1; fileIndex >= 0 && candidates.length < MAX_COLLECTION_ITEMS &&
            fileChecks < MAX_COLLECTION_FILE_CHECKS; fileIndex--) {
          const file = files[fileIndex]
          if (!hostPath(file?.path)) continue
          const path = normalize(file.path)
          if (seenFiles.has(path)) continue
          seenFiles.add(path)
          if (saved.has(`${event.seq}:${fileIndex}`)) continue
          fileChecks++
          try {
            const source = await localFile(sessionId, workspace, file, signal)
            if (!atDelivery(source, event)) continue
            const text = typeof file.description === 'string' ? clip(safeText(file.description), MAX_COLLECTION_EXCERPT) : undefined
            candidates.push({ kind: 'file', seq: event.seq, fileIndex, title: source.name, text, path: source.path, identity: source.identity })
          } catch (error) {
            signal?.throwIfAborted()
            if (!error?.status) throw error
          }
        }
      }
      return candidates
    })
  }

  async function importCandidate(sessionId, candidate, signal) {
    signal?.throwIfAborted()
    const { kind, seq, fileIndex, messageId, path } = candidate
    if (kind === 'note') return saveMessage({ sessionId, seq, messageId, once: true })
    return observe(sessionId, (events, metadata, workspace) => {
      const event = events[seq]
      const files = event?.seq === seq ? presentedFiles(event) : undefined
      const file = files?.[fileIndex]
      if (!presentedAtPath(file, path)) throw failure('DELIVERABLE_NOT_FOUND', 404)
      if (files.findLastIndex((entry) => presentedAtPath(entry, path)) !== fileIndex) {
        throw failure('LIBRARY_FILE_CHANGED', 409)
      }
      for (let index = seq + 1; index < events.length; index++) {
        if (presentedFiles(events[index])?.some((entry) => presentedAtPath(entry, path))) {
          throw failure('LIBRARY_FILE_CHANGED', 409)
        }
      }
      return persistFile(metadata, workspace, event, file, fileIndex, { candidate, signal })
    })
  }

  async function suggestions(workspace) {
    return await store.listSuggestions?.(workspace) ?? []
  }

  function start() {
    if (typeof ctx.on !== 'function') return undefined
    const lastAssistant = new WeakMap()
    const seen = new Set()
    let tail = Promise.resolve()
    let stopped = false

    function report(error) {
      const code = typeof error?.code === 'string' && /^[A-Z_]+$/.test(error.code) ? error.code : 'SESSION_INGEST_FAILED'
      ctx.logger?.warn?.(`邻座资料库跳过自动收集 (${code})`)
    }

    function enqueue(session, event, run) {
      const key = JSON.stringify([session.id, event.seq])
      if (seen.has(key)) return
      seen.add(key)
      if (seen.size > RECENT_EVENTS) seen.delete(seen.values().next().value)
      const ready = Promise.resolve().then(async () => {
        const workspace = await registeredWorkspace(session.id, session.header?.cwd)
        if (!workspace || !await store.isAuto(workspace.id)) return undefined
        const title = label(service('sessionTitle')?.get?.(session)?.title, '未命名会话')
        return { workspace, title }
      }).catch(report)
      // DSH awaits session/flush before model and tool calls. Archiving uses its own queue.
      tail = tail.then(async () => {
        const source = await ready
        if (source) await run(source)
      }).catch(report)
    }

    const remove = ctx.on('session/event', (session, event) => {
      if (stopped || !validSessionId(session?.id)) return
      if (event.type === 'turn/start') {
        lastAssistant.delete(session)
        return
      }
      if (event.type === 'assistant/message' && event.surfaceOp === 'append') {
        lastAssistant.set(session, event)
        return
      }
      if (event.type === 'turn/end') {
        const last = lastAssistant.get(session)
        lastAssistant.delete(session)
        if (!store.recordSuggestion || event.data?.reason?.kind !== 'completed' ||
            !last || last.data?.turn !== event.data.turn || last.data.interrupted) return
        enqueue(session, event, async ({ workspace, title }) => {
          if (!await store.isAuto(workspace.id)) return
          const message = messageOf(last)
          if (!artifactProposal(message)) return
          await store.recordSuggestion({ workspace: workspace.id, key: messageKey({ sessionId: session.id, ...message }),
            sessionId: session.id, seq: message.seq, messageId: message.messageId, title, text: message.text, at: message.at })
        })
        return
      }
      const files = presentedFiles(event)
      if (!files) return
      enqueue(session, event, async ({ workspace, title }) => {
        const metadata = { sessionId: session.id, title }
        for (const [fileIndex, file] of files.entries()) {
          try { await persistFile(metadata, workspace, event, file, fileIndex, { automatic: true }) } catch (error) { report(error) }
        }
      })
    }, { global: true })

    return async () => {
      stopped = true
      await remove?.()
      await tail
    }
  }

  return { start, available, workspaces, read, selectMessages, saveMessage, saveDeliverable, suggestions, collectCandidates, importCandidate }
}
