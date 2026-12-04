import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createLibrarySessions } from '../library-sessions.js'
import { createLibraryStore } from '../library-store.js'

const TIMESTAMP = Date.UTC(2026, 11, 3, 12)
const ISO = new Date(TIMESTAMP).toISOString()
const WORKSPACE = 'test-workspace'
const SESSION = 'session-fixture'
const textBlock = (text) => ({ type: 'text', text })

function event(seq, type, data, surfaceOp) {
  return { seq, type, data, time: TIMESTAMP, ...(surfaceOp ? { surfaceOp } : {}) }
}

function user(seq, text, source = { kind: 'user' }) {
  return event(seq, 'user/message', { id: `user-${seq}`, role: 'user', source, content: [textBlock(text)] }, 'append')
}

function assistant(seq, text, options = {}) {
  const { turn = 1, marker = 'append', blocks = [], interrupted } = options
  const message = { id: `assistant-${seq}`, role: 'assistant', source: { kind: 'model' }, content: [textBlock(text), ...blocks] }
  return event(seq, 'assistant/message', { turn, step: 1, message, stream: [], interrupted }, marker)
}

function present(seq, files, turn = 1) {
  return event(seq, 'deliverables/presented', { turn, callId: `call-${seq}`, files })
}

async function fixture(t, events = []) {
  const base = await mkdtemp(join(await realpath(tmpdir()), 'nearby-session-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'project')
  await mkdir(root)
  const calls = { observed: [], released: [], checked: [], warnings: [] }
  const session = { id: SESSION, header: { id: SESSION, cwd: root } }
  const logs = new Map([[SESSION, { session, events }]])
  const listeners = new Set()
  const workspace = { id: WORKSPACE, path: root, title: '示例工作区', sessionIds: [SESSION] }
  const services = {
    sessionQuery: {
      async observeSession(id, options) {
        assert.deepEqual(options, { projectionMode: 'none' })
        calls.observed.push(id)
        const entry = logs.get(id)
        if (!entry) throw Object.assign(new Error('session absent'), { code: 'SESSION_QUERY_SESSION_NOT_FOUND' })
        return { header: entry.session.header, events: entry.events, [Symbol.dispose]() { calls.released.push(id) } }
      },
    },
    workspaceRegistry: {
      list: () => [workspace],
      resolveByPath: async (path) => path === root ? workspace : undefined,
    },
    sessionTitle: { get: () => ({ title: '发布文件' }) },
    workspaceFiles: {
      async scopeOf(id, signal) {
        assert(signal instanceof AbortSignal)
        return logs.get(id)?.session.header
      },
      async stat(scope, path, signal) {
        assert(scope && signal instanceof AbortSignal)
        calls.checked.push(path)
        return { absolutePath: await realpath(path) }
      },
    },
    fs: {
      processPathFromHostPath: (path) => path,
      resolve: realpath,
      processPath: (path) => path,
    },
  }
  const ctx = {
    get: (name) => services[name],
    logger: { warn: (line) => calls.warnings.push(line) },
    on(type, handler, options) {
      assert.equal(type, 'session/event')
      assert.deepEqual(options, { global: true })
      listeners.add(handler)
      return () => listeners.delete(handler)
    },
  }
  const storePath = join(base, 'library')
  const store = createLibraryStore(storePath)
  const adapter = createLibrarySessions(ctx, store)
  function emit(record, owner = session) {
    for (const listener of listeners) assert.equal(listener(owner, record), undefined)
  }
  return { base, root, calls, session, logs, listeners, workspace, services, ctx, storePath, store, adapter, emit }
}

test('private transcript preserves append-origin human and assistant text with exact coordinates', async (t) => {
  const events = [
    user(0, '用户内容'),
    user(1, '内部提示', { kind: 'skill' }),
    event(2, 'session/title', { title: '  示例标题  ' }),
    event(3, 'system/message', { message: { content: [textBlock('系统')] } }, 'append'),
    event(4, 'assistant/attempt', { stream: [{ text: '流式草稿' }] }),
    assistant(5, '答复\u0000原文', { blocks: [
      { type: 'reasoning', text: '隐藏思考' }, { type: 'file', path: '/private/result' },
      { type: 'tool-call', name: 'test', arguments: '私有参数' }, textBlock('第二段'),
    ] }),
    assistant(6, '替换后的内部摘要', { marker: { op: 'replace', from: 0, to: 5 } }),
    user(7, '再次追问'),
  ]
  const { adapter, calls, logs } = await fixture(t, events)
  assert.equal(adapter.available(), true)
  assert.deepEqual(await adapter.workspaces(), [{ id: WORKSPACE, label: '示例工作区' }])
  assert.deepEqual(await adapter.read(SESSION), {
    id: SESSION, title: '示例标题', workspace: WORKSPACE, messages: [
      { seq: 0, messageId: 'user-0', role: 'user', text: '用户内容', at: ISO },
      { seq: 5, messageId: 'assistant-5', role: 'assistant', text: '答复原文\n第二段', at: ISO },
      { seq: 7, messageId: 'user-7', role: 'user', text: '再次追问', at: ISO },
    ],
  })
  logs.set('standalone', { session: { header: { id: 'standalone' } }, events: [user(0, '独立会话')] })
  assert.equal((await adapter.read('standalone')).workspace, 'local')
  assert.deepEqual(calls.observed, [SESSION, 'standalone'])
  assert.deepEqual(calls.released, calls.observed)
  const missing = createLibrarySessions({}, {})
  assert.equal(missing.available(), false)
  assert.deepEqual(await missing.workspaces(), [])
  await assert.rejects(missing.read(SESSION), { code: 'SESSION_UNAVAILABLE', status: 503 })
})

test('selection rejects ineligible or missing messages and preserves first occurrence order', async (t) => {
  const { adapter, calls, logs } = await fixture(t, [user(0, ' 私人文字\n '), assistant(1, '确定输出'), user(2, '重试', { kind: 'retry' })])
  logs.set('standalone', { session: { header: { id: 'standalone' } }, events: [user(0, '另一会话')] })
  const selected = await adapter.selectMessages([
    { sessionId: SESSION, seq: 1 }, { sessionId: 'standalone', seq: 0 },
    { sessionId: SESSION, seq: 0 }, { sessionId: SESSION, seq: 1 },
  ])
  assert.deepEqual(selected.map(({ sessionId, seq, text }) => [sessionId, seq, text]), [
    [SESSION, 1, '确定输出'], ['standalone', 0, '另一会话'], [SESSION, 0, ' 私人文字\n '],
  ])
  assert.deepEqual(calls.observed, [SESSION, 'standalone'])
  for (const seq of [2, 3]) await assert.rejects(adapter.selectMessages([{ sessionId: SESSION, seq }]), { code: 'SESSION_MESSAGE_NOT_FOUND' })
  await assert.rejects(adapter.selectMessages([{ sessionId: 'absent', seq: 0 }]), { code: 'SESSION_NOT_FOUND' })
  await assert.rejects(adapter.selectMessages([{ sessionId: SESSION, seq: '0' }]), { code: 'INVALID_SESSION_SELECTION' })
  await assert.rejects(adapter.selectMessages([{ sessionId: '../arbitrary', seq: 0 }]), { code: 'INVALID_SESSION_SELECTION' })
  assert.deepEqual(calls.released, calls.observed.filter((id) => id !== 'absent'))
})

test('preview is bounded and explicit selection never silently truncates text', async (t) => {
  const events = Array.from({ length: 81 }, (_, seq) => user(seq, `消息 ${seq}`))
  const { adapter } = await fixture(t, events)
  const preview = await adapter.read(SESSION)
  assert.equal(preview.truncated, true)
  assert.equal(preview.messages.length, 80)
  assert.equal(preview.messages[0].seq, 1)
  assert.equal(preview.nextBefore, 1)
  const earlier = await adapter.read(SESSION, preview.nextBefore)
  assert.deepEqual(earlier.messages.map(({ seq }) => seq), [0])
  assert.equal(earlier.nextBefore, undefined)
  assert.deepEqual((await adapter.read(SESSION, 0)).messages, [])
  await assert.rejects(adapter.read(SESSION, '1'), { code: 'INVALID_SESSION_SELECTION' })
  assert.equal((await adapter.selectMessages([{ sessionId: SESSION, seq: 0 }]))[0].text, '消息 0')
  await assert.rejects(adapter.selectMessages(events.map(({ seq }) => ({ sessionId: SESSION, seq }))), { code: 'SESSION_SELECTION_TOO_LARGE' })

  const largeSeq = events.length
  events.push(assistant(largeSeq, `a${'资料😀'.repeat(145_000)}`))
  const bounded = await adapter.read(SESSION)
  assert.equal(bounded.messages[0].truncated, true)
  assert.equal(bounded.messages[0].text.isWellFormed(), true)
  assert(Buffer.byteLength(bounded.messages[0].text) <= 1024 * 1024)
  await assert.rejects(adapter.selectMessages([{ sessionId: SESSION, seq: largeSeq }]), { code: 'SESSION_SELECTION_TOO_LARGE' })
  await assert.rejects(adapter.saveMessage({ sessionId: SESSION, seq: largeSeq }), { code: 'SESSION_SELECTION_TOO_LARGE' })
})

test('preview advances across an empty event window to older messages', async (t) => {
  const events = [user(0, '较早的消息'), ...Array.from({ length: 8192 }, (_, i) => event(i + 1, 'tool/result', {}))]
  const { adapter } = await fixture(t, events)
  const current = await adapter.read(SESSION)
  assert.deepEqual(current.messages, [])
  assert.equal(current.nextBefore, 1)
  const earlier = await adapter.read(SESSION, current.nextBefore)
  assert.deepEqual(earlier.messages.map(({ text }) => text), ['较早的消息'])
  assert.equal(earlier.nextBefore, undefined)
})

test('manual assistant save resolves durable message IDs and never reads paths from text', async (t) => {
  const { adapter, calls } = await fixture(t, [
    user(0, '输入'), event(1, 'session/title', { title: '会话' }), assistant(2, '# 答案\n/path/from/prose.zip'),
  ])
  const saved = await adapter.saveMessage({ sessionId: SESSION, messageId: 'assistant-2', tags: ['检查'], collections: ['报告'] })
  assert.equal(saved.item.title, '答案')
  assert.deepEqual(saved.item.tags, ['检查'])
  assert.deepEqual(saved.item.collections, ['报告'])
  assert.equal(saved.version.text, '# 答案\n/path/from/prose.zip')
  assert.deepEqual(saved.version.source, { type: 'session', sessionId: SESSION, seq: 2,
    messageId: 'assistant-2', title: '会话', excerpt: '# 答案\n/path/from/prose.zip', at: ISO })
  assert.deepEqual(calls.checked, [])
  await assert.rejects(adapter.saveMessage({ sessionId: SESSION, seq: 0 }), { code: 'SESSION_MESSAGE_NOT_FOUND' })
  await assert.rejects(adapter.saveMessage({ sessionId: SESSION, seq: 2, messageId: 'assistant-3' }), { code: 'SESSION_MESSAGE_NOT_FOUND' })
  const same = await adapter.saveMessage({ sessionId: SESSION, seq: 2, messageId: 'assistant-2' })
  assert.equal(same.version.id, saved.version.id)
})

test('explicit deliverables require a proven local file in the registered workspace', async (t) => {
  const records = []
  const { adapter, base, root, calls, services, store } = await fixture(t, records)
  const outside = join(base, 'project-other')
  await mkdir(outside)
  const outbound = join(outside, 'untouchable.zip')
  const valid = join(root, '导出.univer')
  const link = join(root, 'symlink.zip')
  await writeFile(valid, 'local archive')
  await writeFile(outbound, 'synthetic outside file')
  await symlink(outbound, link)
  records.push(present(0, [
    { path: valid, description: '合成资料' }, { path: outbound }, { path: link }, { path: 'https://example.test/artifact' },
  ]), event(1, 'tool/result', { files: [{ path: valid }] }), present(2, [{ path: join(root, 'missing.zip') }]))
  const saved = await adapter.saveDeliverable({ sessionId: SESSION, seq: 0, fileIndex: 0 })
  const blob = await store.getFile(saved.item.id, saved.version.id, saved.version.files[0].id)
  assert.equal(await readFile(blob.path, 'utf8'), 'local archive')
  assert.deepEqual(saved.version.source, { type: 'session', sessionId: SESSION, seq: 0, fileIndex: 0,
    title: '未命名会话', excerpt: '合成资料', at: ISO })
  await assert.rejects(adapter.saveDeliverable({ sessionId: SESSION, seq: 0, fileIndex: 1 }), { code: 'DELIVERABLE_OUTSIDE_WORKSPACE' })
  await assert.rejects(adapter.saveDeliverable({ sessionId: SESSION, seq: 0, fileIndex: 2 }), { code: 'DELIVERABLE_UNSUPPORTED' })
  await assert.rejects(adapter.saveDeliverable({ sessionId: SESSION, seq: 0, fileIndex: 3 }), { code: 'DELIVERABLE_UNSUPPORTED' })
  await assert.rejects(adapter.saveDeliverable({ sessionId: SESSION, seq: 0, fileIndex: 4 }), { code: 'DELIVERABLE_NOT_FOUND' })
  await assert.rejects(adapter.saveDeliverable({ sessionId: SESSION, seq: 1, fileIndex: 0 }), { code: 'DELIVERABLE_NOT_FOUND' })
  await assert.rejects(adapter.saveDeliverable({ sessionId: SESSION, seq: 2, fileIndex: 0 }), { code: 'DELIVERABLE_UNAVAILABLE' })
  services.fs.processPathFromHostPath = () => undefined
  await assert.rejects(adapter.saveDeliverable({ sessionId: SESSION, seq: 0, fileIndex: 0 }), { code: 'DELIVERABLE_UNSUPPORTED' })
  assert(!calls.checked.includes(outbound))
  assert.equal((await store.list()).items.length, 1)
})

test('postcommit automation defaults on and repeated deliveries retain one item across byte revisions', async (t) => {
  const records = []
  const { adapter, root, calls, emit, listeners, store } = await fixture(t, records)
  const path = join(root, '结果.zip')
  await writeFile(path, 'first')
  records.push(present(0, [{ path }]))
  let stop = adapter.start()
  assert.equal((await store.list()).events.length, 0)
  assert.deepEqual(calls.checked, [])

  const delivered = present(1, [{ path }, { path: 'https://example.test/interactive-artifact' }])
  emit(delivered)
  emit(delivered)
  emit(event(2, 'tool/result', { files: [{ path }] }))
  await stop()
  assert.equal(listeners.size, 0)
  assert.deepEqual(calls.observed, [])
  assert.deepEqual(calls.checked, [path])
  assert.deepEqual(calls.warnings, ['邻座资料库跳过自动收集 (DELIVERABLE_UNSUPPORTED)'])
  const first = (await store.list()).items[0]
  assert.equal(first.versions.length, 1)
  await store.save({ workspace: WORKSPACE, key: `library-item:${first.id}`, kind: 'file', title: '结果.zip', tags: ['人工标记'] })

  await writeFile(path, 'second')
  stop = adapter.start()
  emit(present(3, [{ path }]))
  await stop()
  stop = adapter.start()
  emit(present(4, [{ path }]))
  await stop()
  const state = await store.list()
  assert.equal(state.items.length, 1)
  assert.equal(state.items[0].id, first.id)
  assert.deepEqual(state.items[0].tags, ['人工标记'])
  assert.deepEqual(state.items[0].versions.map((version) => version.source.seq), [1, 3])
  const old = first.versions[0]
  const oldFile = await store.getFile(first.id, old.id, old.files[0].id)
  assert.equal(await readFile(oldFile.path, 'utf8'), 'first')
})

test('opt-out before a queued archive reaches storage preserves manual delivery save', async (t) => {
  const records = []
  const { adapter, root, emit, services, store } = await fixture(t, records)
  const path = join(root, '输出.txt')
  await writeFile(path, 'synthetic')
  await store.setAuto(WORKSPACE, true)
  let signalStarted, signalFinish
  const started = new Promise((resolve) => { signalStarted = resolve })
  const finish = new Promise((resolve) => { signalFinish = resolve })
  const stat = services.workspaceFiles.stat
  services.workspaceFiles.stat = async (...args) => {
    signalStarted()
    await finish
    return stat(...args)
  }
  const delivered = present(0, [{ path }])
  records.push(delivered)
  const stop = adapter.start()
  emit(delivered)
  await started
  await store.setAuto(WORKSPACE, false)
  signalFinish()
  await stop()
  assert.deepEqual((await store.list()).items, [])
  const saved = await adapter.saveDeliverable({ sessionId: SESSION, seq: 0, fileIndex: 0 })
  assert.equal(saved.item.title, '输出.txt')
})

test('successful completed outputs create persistent review suggestions by default', async (t) => {
  const records = []
  const { adapter, emit, storePath, ctx, store, calls } = await fixture(t, records)
  const worthwhile = '# 测试报告\n' + '合成数据用于验证长篇交付建议。'.repeat(18)
  records.push(assistant(0, worthwhile), assistant(1, worthwhile, { turn: 2 }), assistant(2, '简短答复', { turn: 3 }))
  const stop = adapter.start()
  emit(records[0])
  emit(event(3, 'turn/end', { turn: 1, reason: { kind: 'completed' } }))
  emit(records[1])
  emit(event(4, 'turn/end', { turn: 2, reason: { kind: 'aborted' } }))
  emit(records[2])
  emit(event(5, 'turn/end', { turn: 3, reason: { kind: 'completed' } }))
  await stop()
  assert.deepEqual(calls.observed, [])
  assert.equal((await store.list()).items.length, 0)
  const restarted = createLibrarySessions(ctx, createLibraryStore(storePath))
  const [candidate] = await restarted.suggestions(WORKSPACE)
  assert.equal((await restarted.suggestions(WORKSPACE)).length, 1)
  assert.equal(candidate.seq, 0)
  assert.equal(candidate.messageId, 'assistant-0')
  assert.equal(candidate.text, worthwhile)
  await restarted.saveMessage({ sessionId: candidate.sessionId, seq: candidate.seq, messageId: candidate.messageId })
  assert.deepEqual(await restarted.suggestions(WORKSPACE), [])
})

test('disposal removes the postcommit listener and awaits an in-flight copy without holding event dispatch', async (t) => {
  const { ctx, root, emit, listeners, store } = await fixture(t)
  const path = join(root, '输出.txt')
  await writeFile(path, 'synthetic')
  await store.setAuto(WORKSPACE, true)
  let signalStarted, signalFinish
  const started = new Promise((resolve) => { signalStarted = resolve })
  const finish = new Promise((resolve) => { signalFinish = resolve })
  const adapter = createLibrarySessions(ctx, { ...store, async save(input) {
    signalStarted()
    await finish
    return store.save(input)
  } })
  const stop = adapter.start()
  emit(present(0, [{ path }]))
  await started
  let stopped = false
  const drained = stop().then(() => { stopped = true })
  assert.equal(listeners.size, 0)
  assert.equal(stopped, false)
  signalFinish()
  await drained
  assert.equal((await store.list()).items.length, 1)
})
