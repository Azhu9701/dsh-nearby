import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createLibraryStore } from '../library-store.js'

async function fixture(t, options) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'nextseat-library-test-')))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const root = join(directory, 'library')
  return { directory, root, store: createLibraryStore(root, options) }
}

function note(overrides = {}) {
  return { workspace: 'local', kind: 'note', title: '工作记录', text: '交付内容', ...overrides }
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

test('captures independent versions and reuses attachments for a metadata edit', async (t) => {
  const { directory, root, store } = await fixture(t)
  const path = join(directory, 'report.txt')
  const input = {
    workspace: 'project-a', key: 'deliverable:12', kind: 'file', title: '报告', files: [{ path, name: '报告.txt' }],
    source: { type: 'session', sessionId: 's-a', seq: 12, fileIndex: 0, title: '报告会话', at: 1721000000000 },
  }
  const firstBytes = Buffer.alloc(300 * 1024, 'A')
  await writeFile(path, firstBytes)
  const first = await store.save(input)
  assert.equal(first.version.number, 1)
  assert.equal(first.version.files[0].sha256, sha256(firstBytes))
  assert.equal(first.version.files[0].size, firstBytes.length)
  assert.deepEqual(await store.save(input), first)
  const anotherDelivery = { ...input, source: { ...input.source, seq: 13 } }
  assert.equal((await store.save(anotherDelivery)).version.id, first.version.id)

  await writeFile(path, 'second revision')
  const second = await store.save(input)
  assert.equal(second.item.id, first.item.id)
  assert.equal(second.version.number, 2)
  assert.deepEqual(second.item.versions.map(({ id }) => id), [first.version.id, second.version.id])
  await writeFile(path, firstBytes)
  assert.equal((await store.save(input)).version.id, first.version.id)
  assert.equal((await store.save(anotherDelivery)).version.id, first.version.id)
  assert.equal((await store.get(first.item.id)).version.id, second.version.id)
  await unlink(path)

  const metadata = await store.save({
    ...input, key: `library-item:${first.item.id}`, tags: ['收件', '项目', '收件'], collections: ['资料'],
    files: undefined, source: undefined,
  })
  assert.equal(metadata.item.versions.length, 2)
  assert.equal(metadata.version.id, second.version.id)
  assert.deepEqual(new Set(metadata.item.tags), new Set(['收件', '项目']))
  assert.deepEqual(metadata.item.collections, ['资料'])
  assert.deepEqual(metadata.version, second.version)
  const explicitKeyRetry = await store.save({ ...input, files: undefined })
  assert.deepEqual(explicitKeyRetry.item, metadata.item)
  assert.equal(explicitKeyRetry.version.id, second.version.id)
  assert.deepEqual(await readdir(join(root, 'blobs')).then((files) => files.sort()), [sha256(firstBytes), sha256('second revision')].sort())

  const reopened = createLibraryStore(root)
  assert.deepEqual(await reopened.collectedSources('s-a'), new Set(['12:0', '13:0']))
  const already = await reopened.save({ ...anotherDelivery, once: true, title: '未采用的新标题', tags: ['未采用的新标签'] })
  assert.equal(already.already, true)
  assert.equal(already.version.id, first.version.id)
  assert.deepEqual(already.item, metadata.item)
  const oldAttachment = await reopened.getFile(first.item.id, first.version.id, first.version.files[0].id)
  const newAttachment = await reopened.getFile(first.item.id, second.version.id, second.version.files[0].id)
  assert.deepEqual(await readFile(oldAttachment.path), firstBytes)
  assert.equal(await readFile(newAttachment.path, 'utf8'), 'second revision')
  assert.equal(await reopened.getFile(first.item.id, second.version.id, first.version.files[0].id), null)
  assert.doesNotMatch(JSON.stringify(await reopened.list()), /deliverable:12|report\.txt|\/blobs\//)
  assert.doesNotMatch(await readFile(join(root, 'index.json'), 'utf8'), /report\.txt/)
  if (process.platform !== 'win32') {
    assert.equal((await stat(root)).mode & 0o777, 0o700)
    assert.equal((await stat(join(root, 'blobs'))).mode & 0o777, 0o700)
    assert.equal((await stat(join(root, 'index.json'))).mode & 0o777, 0o600)
    assert.equal((await stat(oldAttachment.path)).mode & 0o777, 0o600)
  }
})

test('serializes simultaneous writes across store instances and scopes keys to a workspace', async (t) => {
  const { directory, root, store } = await fixture(t)
  const other = createLibraryStore(root)
  const input = note({ key: 'report' })
  const attempts = await Promise.all([store.save(input), other.save(input), store.save(input)])
  assert.equal(new Set(attempts.map(({ version }) => version.id)).size, 1)
  const [second, third, outside] = await Promise.all([
    other.save({ ...input, text: '第二版' }),
    store.save({ ...input, text: '第三版' }),
    other.save({ ...input, workspace: 'project-b' }),
  ])
  assert.equal(second.version.number, 2)
  assert.equal(third.version.number, 3)
  assert.notEqual(outside.item.id, third.item.id)
  assert.equal(outside.version.number, 1)
  assert.equal((await store.get(third.item.id, second.version.id)).version.text, '第二版')
  assert.equal((await other.get(third.item.id)).version.text, '第三版')
  const nativeSource = { type: 'session', sessionId: 's-a', seq: 15 }
  const path = join(directory, 'report.md')
  await writeFile(path, '# Report')
  const delivery = { workspace: 'local', kind: 'file', title: '报告', files: [{ path, name: 'report.md' }] }
  const [oldShape, firstAttachment, secondAttachment] = await Promise.all([
    store.save(note({ source: nativeSource })),
    store.save({ ...delivery, source: { ...nativeSource, fileIndex: 0 } }),
    other.save({ ...delivery, source: { ...nativeSource, fileIndex: 1 } }),
  ])
  assert.equal(new Set([oldShape.item.id, firstAttachment.item.id, secondAttachment.item.id]).size, 3)
  assert.equal(await other.get(oldShape.item.id), null)
  assert.equal((await other.get(firstAttachment.item.id)).version.source.fileIndex, 0)
  assert.equal((await store.get(secondAttachment.item.id)).version.source.fileIndex, 1)
  await assert.rejects(store.save({ ...delivery, source: { ...nativeSource, fileIndex: -1 } }), { code: 'LIBRARY_INVALID' })
  await assert.rejects(other.save({ ...input, workspace: 'project-b', key: `library-item:${third.item.id}` }), {
    code: 'LIBRARY_NOT_FOUND',
  })
  const one = await store.save(note({ title: '没有提供键' }))
  const two = await other.save(note({ title: '没有提供键' }))
  assert.equal(one.version.id, two.version.id)
})

test('records immutable share receipts and filters the paginated timeline', async (t) => {
  const { directory, root, store } = await fixture(t)
  const path = join(directory, 'plan.md')
  await writeFile(path, '原始方案')
  const source = { type: 'session', sessionId: 's-a', seq: 4, fileIndex: 0, title: '需求讨论', excerpt: '成果说明' }
  const { item, version } = await store.save({
    workspace: 'project-a', kind: 'file', title: '方案', text: '机器人选型', tags: ['robot'], collections: ['方案库'],
    source, files: [{ path, name: 'plan.md' }],
  })
  await store.save(note({ workspace: 'project-b', collections: ['其他资料'] }))
  const room = { id: 'room-a', code: 'abcdef', name: '演示' }
  const snapshot = {
    title: '分享版本', entries: [{ kind: 'file', title: version.title, version: 1, text: version.text,
      excerpt: '过去附带的会话文字', files: [{ id: 'sent-file', name: 'plan.md', size: version.files[0].size }] }],
    messages: [{ role: 'assistant', text: ' 一段原文\n', at: 1701000000000, title: '需求讨论' }],
  }
  const input = { id: 'delivery-a', at: Date.UTC(2026, 4, 1), room, title: snapshot.title, entries: [{ id: item.id, versionId: version.id }] }
  await store.recordShare({ ...input, snapshot })
  snapshot.messages[0].text = '外部修改'
  await store.recordShare({ ...input, title: '修改同一个分享', snapshot })
  await store.recordShare({
    id: 'delivery-b', at: '2026-05-02', room, entries: [], workspace: 'project-a',
    messagesCount: 1, source: { ...source, sessionId: 's-b', title: '第二段会话' }, title: '会话原文',
  })
  await store.save({ workspace: 'project-a', key: `library-item:${item.id}`, kind: 'file', title: '方案第二版', text: '新的选型依据' })
  const reopened = createLibraryStore(root)
  const receipt = await reopened.getShare('delivery-a')
  assert.equal(receipt.title, version.title)
  assert.equal(receipt.at, '2026-05-01T00:00:00.000Z')
  assert.deepEqual(receipt.entries, [{ id: item.id, versionId: version.id }])
  assert.deepEqual(receipt.snapshot.messages, [])
  assert.equal(receipt.snapshot.entries[0].files[0].id, 'sent-file')
  assert.doesNotMatch(JSON.stringify(receipt), /过去附带的会话文字|一段原文|外部修改/)
  const storedReceipt = JSON.parse(await readFile(join(root, 'index.json'), 'utf8')).shares[0]
  assert.equal(storedReceipt.snapshot.entries[0].excerpt, '过去附带的会话文字')
  assert.equal(storedReceipt.snapshot.messages[0].text, ' 一段原文\n')
  assert.equal(await reopened.getShare('delivery-b'), null)
  assert.equal((await reopened.get(item.id, receipt.entries[0].versionId)).version.text, '机器人选型')

  const filtered = await reopened.list({ workspace: 'project-a', collection: '方案库', sessionId: 's-a', q: 'ROBOT' })
  assert.equal(filtered.items.length, 1)
  assert.equal(filtered.events.length, 3)
  assert.deepEqual(filtered.collections, ['方案库'])
  assert.deepEqual(new Set(filtered.sessions.map(({ id }) => id)), new Set(['s-a']))
  assert.doesNotMatch(JSON.stringify(filtered), /机器人选型|一段原文|其他资料/)
  assert.deepEqual((await reopened.list({ since: '2026-05-01', until: '2026-05-02' })).events.map(({ shareId }) => shareId), ['delivery-a'])
  assert.deepEqual((await reopened.list({ since: '2026-05-02', until: '2026-05-03', sessionId: 's-b' })).events, [])

  const all = await reopened.list()
  const pages = []
  let nextBefore
  do {
    const page = await reopened.list({ limit: 1, before: nextBefore })
    pages.push(...page.events)
    nextBefore = page.nextBefore
  } while (nextBefore)
  assert.deepEqual(pages, all.events)
  assert.equal(new Set(pages.map(({ id }) => id)).size, 4)
  await assert.rejects(reopened.list({ before: 'bad cursor' }), { code: 'LIBRARY_INVALID' })
  await assert.rejects(reopened.list({ since: '2026-02-31' }), { code: 'LIBRARY_INVALID' })
  await assert.rejects(reopened.recordShare({ ...input, entries: [{ id: item.id, versionId: randomUUID() }], id: 'bad-reference' }), {
    code: 'LIBRARY_NOT_FOUND',
  })
})

test('only projects visible artifacts from an older mixed share after its room guard commits', async (t) => {
  const { directory, root, store } = await fixture(t)
  const path = join(directory, 'report.pdf')
  await writeFile(path, 'report bytes')
  const material = await store.save({ workspace: 'files-workspace', kind: 'file', title: 'Workshop report',
    files: [{ path, name: 'report.pdf' }] })
  const source = { type: 'session', sessionId: 'workshop-session', seq: 4, excerpt: 'First message' }
  const legacyNote = await store.save(note({ workspace: 'conversation-workspace', source, text: 'Legacy note' }))
  const legacyConversation = await store.save(note({ workspace: 'conversation-workspace', kind: 'conversation',
    source: { ...source, seq: 5 }, text: 'Legacy conversation' }))
  const entries = [legacyNote, legacyConversation, material].map(({ item, version }) => ({ id: item.id, versionId: version.id }))
  const share = {
    id: 'mixed-share', room: { id: 'room-a', code: '4826', name: 'Workshop' }, entries,
    workspace: 'conversation-workspace', source, messagesCount: 2,
    snapshot: {
      title: 'Legacy title',
      entries: [
        { kind: 'note', title: legacyNote.version.title, version: 1, text: 'Legacy note', files: [] },
        { kind: 'conversation', title: legacyConversation.version.title, version: 1, text: 'Legacy conversation', files: [] },
        { kind: 'file', title: material.version.title, version: 1, files: [{ id: 'room-file', name: 'report.pdf', size: 12 }] },
      ],
      messages: [{ text: 'First message' }, { text: 'Distinct second excerpt' }],
    },
  }
  await assert.rejects(store.recordShare(share, () => { throw new Error('Room closed before commit') }), /Room closed before commit/)
  assert.equal(await store.getShare(share.id), null)
  await store.recordShare(share, (commit) => commit())

  const beforeRead = await readFile(join(root, 'index.json'), 'utf8')
  for (const q of ['legacy note', 'legacy conversation', 'distinct second']) assert.deepEqual((await store.list({ q })).events, [])
  assert.deepEqual((await store.list({ workspace: 'conversation-workspace' })).events, [])
  const receipt = await store.getShare(share.id)
  assert.deepEqual(receipt.entries, [entries[2]])
  assert.deepEqual(receipt.snapshot.messages, [])
  assert.equal(receipt.snapshot.entries[0].files[0].id, 'room-file')
  assert.equal(await store.get(legacyNote.item.id), null)
  assert.equal(await store.get(legacyConversation.item.id), null)
  assert.equal(await readFile(join(root, 'index.json'), 'utf8'), beforeRead)
  const byFile = await store.list({ workspace: 'files-workspace', q: 'workshop report' })
  assert.equal(byFile.events.length, 2)
  assert.ok(byFile.events.some(({ shareId, versionId }) => shareId === share.id && versionId === material.version.id))
})

test('defaults new workspaces on and retains local-only and opt-out behavior across reloads', async (t) => {
  const { directory, root, store } = await fixture(t)
  const path = join(directory, 'result.md')
  await writeFile(path, '成果原件')
  const input = { automatic: true, kind: 'file', title: '交付', files: [{ path, name: 'result.md' }] }
  assert.equal(await store.isAuto('project-a'), true)
  assert.equal(await store.isAuto('local'), false)
  await store.setAuto('project-b', false)
  const reopened = createLibraryStore(root)
  assert.equal(await reopened.isAuto('project-b'), false)
  assert.equal(await reopened.save({ ...input, workspace: 'local' }), null)
  assert.equal(await reopened.save({ ...input, workspace: 'project-b' }), null)
  assert.ok(await reopened.save({ ...input, workspace: 'project-a' }))
  await reopened.setAuto('project-a', false)
  assert.deepEqual((await store.list()).workspaces, [{ id: 'project-a', automatic: false }, { id: 'project-b', automatic: false }])
})

test('orders automatic saves with opt-out before opening any source attachment', async (t) => {
  const { directory, root, store } = await fixture(t)
  const workspace = 'project-a'
  const automatic = createLibraryStore(root)
  assert.equal(await automatic.save(note({ workspace: 'local', automatic: true })), null)
  assert.ok(await automatic.save(note({ workspace, automatic: true })))

  const disabling = store.setAuto(workspace, false)
  const archive = automatic.save({
    workspace, automatic: true, kind: 'file', title: '已关闭自动收集',
    files: [{ path: join(directory, 'missing.txt'), name: 'missing.txt' }],
  })
  assert.deepEqual(await Promise.all([disabling, archive]), [false, null])
  assert.ok(await store.save(note({ workspace, title: '手动保存' })))
  assert.equal((await store.list({ workspace })).items.length, 2)
})

test('rejects unsafe paths and oversized inputs without committing partial attachments', async (t) => {
  const { directory, root, store } = await fixture(t, { maxFileBytes: 20 })
  const path = join(directory, 'safe.txt')
  const oversized = join(directory, 'large.txt')
  await writeFile(path, 'safe data')
  await writeFile(oversized, 'x'.repeat(21))
  const link = join(directory, 'link.txt')
  const parentLink = join(directory, 'parent-link')
  const privateSource = join(directory, 'source')
  await mkdir(privateSource)
  await writeFile(join(privateSource, 'other.txt'), 'other')
  await symlink(path, link)
  await symlink(privateSource, parentLink, 'dir')
  function files(...paths) {
    return { workspace: 'local', title: '测试', kind: 'file', files: paths.map((path) => ({ path, name: 'test.txt' })) }
  }
  await assert.rejects(store.save(files(path, oversized)), { code: 'LIBRARY_TOO_LARGE' })
  await assert.rejects(store.save(files(link)), { code: 'LIBRARY_UNSAFE_FILE' })
  await assert.rejects(store.save(files(join(parentLink, 'other.txt'))), { code: 'LIBRARY_UNSAFE_FILE' })
  await assert.rejects(store.save(files(privateSource)), { code: 'LIBRARY_UNSAFE_FILE' })
  await assert.rejects(store.save(files('./safe.txt')), { code: 'LIBRARY_INVALID' })
  await assert.rejects(store.save({ ...files(), files: [{ path, name: '../safe.txt' }] }), { code: 'LIBRARY_INVALID' })
  const { dev, ino } = await stat(path, { bigint: true })
  await assert.rejects(store.save({ ...files(), files: [{ path, name: 'safe.txt', identity: { dev, ino: ino + 1n } }] }), {
    code: 'LIBRARY_FILE_CHANGED',
  })
  await assert.rejects(store.save(note({ key: 'bad\nkey' })), { code: 'LIBRARY_INVALID' })
  await assert.rejects(store.save(note({ text: '中'.repeat(90_000) })), { code: 'LIBRARY_TOO_LARGE' })
  await assert.rejects(store.save(note({ kind: 'link', url: 'javascript:alert(1)' })), { code: 'LIBRARY_INVALID' })
  await assert.rejects(store.recordShare({
    id: 'big-snapshot', room: { id: 'r', code: 'c', name: '房间' }, entries: [], snapshot: { text: 'x'.repeat(1024 ** 2) },
  }), { code: 'LIBRARY_TOO_LARGE' })
  assert.deepEqual((await store.list()).items, [])
  assert.deepEqual(await readdir(join(root, 'blobs')), [])
  assert.deepEqual(await readdir(root), ['blobs'])

  const saved = await store.save({ ...files(), files: [{ path, name: 'safe.txt', identity: { dev: String(dev), ino: String(ino) } }] })
  const ref = saved.version.files[0]
  const blob = join(root, 'blobs', ref.sha256)
  await unlink(blob)
  await symlink(path, blob)
  await assert.rejects(store.getFile(saved.item.id, saved.version.id, ref.id), { code: 'LIBRARY_UNSAFE_FILE' })
  const alias = join(directory, 'alias')
  await symlink(root, alias, 'dir')
  await assert.rejects(createLibraryStore(alias).list(), { code: 'LIBRARY_UNSAFE_FILE' })
  assert.equal(await store.get('../index.json'), null)
  assert.equal(await store.getFile(saved.item.id, saved.version.id, '../index.json'), null)
})
