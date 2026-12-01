import { promises as fs } from 'node:fs'
import { basename, join } from 'node:path'

const ITEM_ID = /^[a-f0-9]{12}$/

export function createRemoteInbox(directory, limit) {
  const records = join(directory, 'items')
  const files = join(directory, 'files')
  let queue = Promise.resolve()

  function serialize(run) {
    const next = queue.then(run)
    queue = next.catch(() => {})
    return next
  }

  async function ids() {
    try {
      return (await fs.readdir(records))
        .filter((name) => name.endsWith('.json') && ITEM_ID.test(name.slice(0, -5)))
        .map((name) => name.slice(0, -5))
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }
  }

  async function get(id) {
    if (typeof id !== 'string' || !ITEM_ID.test(id)) return null
    let data
    try {
      data = await fs.readFile(join(records, `${id}.json`), 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
    const { file, ...item } = JSON.parse(data)
    if (item.id !== id) throw new Error('收件记录与文件名不一致')
    if (file && basename(file) === file && file !== '.' && file !== '..') {
      item.path = join(files, file)
    }
    return item
  }

  return {
    get,
    async list() {
      const items = []
      const entries = await ids()
      for (let offset = 0; offset < entries.length; offset += 32) {
        items.push(...(await Promise.all(entries.slice(offset, offset + 32).map(get))).filter(Boolean))
      }
      return items.sort((a, b) => b.at - a.at)
    },
    add(createItem) {
      return serialize(async () => {
        if ((await ids()).length >= limit) {
          throw Object.assign(new Error('收件箱已满，请在电脑上清理收件'), { code: 'INBOX_FULL' })
        }
        await Promise.all([records, files].map((dir) => fs.mkdir(dir, { mode: 0o700, recursive: true })))
        const item = await createItem({ dir: directory, items: [] })
        const { path, ...metadata } = item
        const draft = join(records, `${item.id}.part`)
        try {
          await fs.writeFile(draft, JSON.stringify({ ...metadata, file: path && basename(path) }), { mode: 0o600, flag: 'wx' })
          await fs.rename(draft, join(records, `${item.id}.json`))
        } catch (error) {
          await Promise.allSettled([draft, path].filter(Boolean).map((file) => fs.rm(file, { force: true })))
          throw error
        }
        return item
      })
    },
    remove(id) {
      return serialize(async () => {
        const item = await get(id)
        if (!item) return false
        if (item.path) await fs.rm(item.path, { force: true })
        await fs.unlink(join(records, `${id}.json`))
        return true
      })
    },
  }
}
