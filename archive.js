import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import yauzl from 'yauzl'

const MAX_ENTRIES = 20_000
const MAX_EXPANDED_BYTES = 2 * 1024 ** 3
const MAX_MANIFEST_BYTES = 1024 ** 2
const UNSAFE_COMPONENT = /[\u0000-\u001f\u007f\\:<>"|?*]|[ .]$/u
const RESERVED_COMPONENT = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/iu

function invalid(message) {
  return Object.assign(new Error(message), { code: 'BAD_ZIP' })
}

function entryName(fileName) {
  const path = fileName.replace(/^\.\//, '').replace(/\/$/, '')
  const parts = path.split('/')
  if (!path || parts.some((part) => !part || part === '..' || UNSAFE_COMPONENT.test(part) || RESERVED_COMPONENT.test(part))) {
    throw invalid('ZIP 中含有不安全的文件名')
  }
  return parts.join('/')
}

async function visitZip(path, visit) {
  let zip
  try {
    zip = await yauzl.openPromise(path, { autoClose: false, strictFileNames: true })
    if (zip.entryCount === 0 || zip.entryCount > MAX_ENTRIES) throw invalid('ZIP 的文件数量超出范围')
    let total = 0
    const paths = new Set()
    for await (const entry of zip.eachEntry()) {
      const directory = entry.fileName.endsWith('/')
      const name = entryName(entry.fileName)
      const key = name.normalize('NFC').toLowerCase()
      const mode = entry.externalFileAttributes >>> 16
      const type = mode & 0o170000
      if (paths.has(key) || (type && type !== (directory ? 0o040000 : 0o100000))) {
        throw invalid('ZIP 中含有重复文件名、链接或特殊文件')
      }
      paths.add(key)
      total += entry.uncompressedSize
      if (total > MAX_EXPANDED_BYTES || (directory && entry.uncompressedSize)) throw invalid('ZIP 解包大小超出范围')
      if (!directory && (entry.generalPurposeBitFlag & 1 || ![0, 8].includes(entry.compressionMethod))) {
        throw invalid('ZIP 使用了加密或不支持的压缩方式')
      }
      await visit({ name, directory, mode, size: entry.uncompressedSize, read: () => zip.openReadStreamPromise(entry) })
    }
  } catch (error) {
    if (error?.code === 'BAD_ZIP' || error?.code === 'ENOENT') throw error
    throw invalid('ZIP 文件已损坏或无法读取')
  } finally {
    zip?.close()
  }
}

export async function readArchiveManifest(path, manifestName) {
  let manifest = null
  const files = new Set()
  await visitZip(path, async (entry) => {
    if (entry.directory) return
    files.add(entry.name)
    if (entry.name !== manifestName) return
    if (entry.size > MAX_MANIFEST_BYTES) throw invalid('ZIP 的清单文件太大')
    const data = []
    for await (const chunk of await entry.read()) data.push(chunk)
    manifest = Buffer.concat(data).toString('utf8')
  })
  return { manifest, files }
}

export function unpackArchive(path, directory) {
  return visitZip(path, async (entry) => {
    const target = join(directory, ...entry.name.split('/'))
    await fs.mkdir(entry.directory ? target : dirname(target), { recursive: true, mode: 0o700 })
    if (entry.directory) return
    const stream = await entry.read()
    await pipeline(stream, createWriteStream(target, { flags: 'wx', mode: entry.mode & 0o111 ? 0o700 : 0o600 }))
  })
}

export async function archiveDigest(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}
