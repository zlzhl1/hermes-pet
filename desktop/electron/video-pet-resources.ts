import { randomUUID } from 'node:crypto'
import { lstat, readdir, readFile, writeFile, unlink } from 'node:fs/promises'
import path from 'node:path'
import { petImageType } from './video-pet-chat-image'
export interface PetResource {
  userOverride?: boolean
  id: string
  name: string
  extension: string
  contentType: string
  url: string
}
export interface PetResourceSource {
  file: string
  extension: string
  contentType: string
}
const imageTypes: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
}
const types: Record<string, Record<string, string>> = {
  font: { '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf' },
  sound: { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' },
  pic: imageTypes
}
async function info(file: string) {
  return lstat(file).catch(error => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
}
export async function collectPetResources(configPath: string): Promise<Map<string, PetResourceSource>> {
  const root = path.dirname(configPath),
    result = new Map<string, PetResourceSource>()
  let total = 0
  const add = async (name: string, file: string, contentType: string) => {
    const stat = await info(file)
    if (!stat?.isFile()) return false
    if (stat.size > 20 * 1024 * 1024 || total + stat.size > 64 * 1024 * 1024 || result.size >= 256)
      throw Error('Pet fonts, images and sounds exceed the import budget.')
    if (contentType.startsWith('image/') && petImageType(await readFile(file)) !== contentType)
      throw Error('Invalid pet image: ' + path.basename(file))
    total += stat.size
    result.set(name, { file, extension: path.extname(file).toLowerCase(), contentType })
    return true
  }
  for (const [kind, extensions] of Object.entries(types)) {
    const directory = path.join(root, kind === 'font' ? 'fonts' : kind)
    if (!(await info(directory))?.isDirectory()) continue
    for (const name of await readdir(directory)) {
      const contentType = extensions[path.extname(name).toLowerCase()]
      if (contentType) await add(kind + '/' + name, path.join(directory, name), contentType)
    }
  }
  const stem = path.basename(configPath).replace(/(?:-config)?\.jsonc?$/i, '')
  const assetRoot = stem === 'config' ? 'main' : stem
  for (const kind of ['logo', 'character']) {
    const names = kind === 'logo' ? [assetRoot + '-avatar', 'logo'] : [assetRoot + '-character', 'character']
    for (const name of names) {
      let found = false
      for (const [extension, contentType] of Object.entries(imageTypes)) {
        if (await add(kind, path.join(root, name + extension), contentType)) {
          found = true
          break
        }
      }
      if (found) break
    }
  }
  return result
}
/** Immutable UUID filenames keep old readers valid while a new pack version is saved. */
export async function importPetResources(
  source: Map<string, PetResourceSource>,
  directory: string,
  previous: PetResource[] = []
): Promise<PetResource[]> {
  const created: string[] = [],
    result: PetResource[] = []
  try {
    for (const [name, item] of source) {
      const override = previous.find(resource => resource.name === name && resource.userOverride)
      if (override) {
        result.push(override)
        continue
      }
      const bytes = await readFile(item.file),
        old = previous.find(resource => resource.name === name && resource.extension === item.extension)
      const oldBytes = old
        ? await readFile(path.join(directory, old.id + old.extension)).catch(error => {
            if (error.code === 'ENOENT') return null
            throw error
          })
        : null
      if (old && oldBytes?.equals(bytes)) {
        result.push(old)
        continue
      }
      const id = randomUUID(),
        file = path.join(directory, id + item.extension)
      await writeFile(file, bytes, { flag: 'wx' })
      created.push(file)
      result.push({
        id,
        name,
        extension: item.extension,
        contentType: item.contentType,
        url: 'hermes-pet://video/' + id + item.extension
      })
    }
    result.push(
      ...previous.filter(resource => resource.userOverride && !result.some(item => item.name === resource.name))
    )
    return result
  } catch (error) {
    await Promise.all(created.map(file => unlink(file)))
    throw error
  }
}

export class PetAvatarError extends Error {
  constructor(
    readonly reason: 'bad-request' | 'unsupported' | 'payload-too-large',
    message: string
  ) {
    super(message)
  }
}
export function petAvatarBytes(value: unknown): { bytes: Buffer; contentType: string; extension: string } {
  if (typeof value === 'string' && value.length > 1048576)
    throw new PetAvatarError('payload-too-large', 'Avatar exceeds 768 KiB.')
  if (typeof value !== 'string' || !value) throw new PetAvatarError('bad-request', 'Invalid avatar base64.')
  const bytes = Buffer.from(value, 'base64')
  if (!bytes.length || bytes.toString('base64') !== value)
    throw new PetAvatarError('bad-request', 'Invalid avatar base64.')
  if (bytes.length > 768 * 1024) throw new PetAvatarError('payload-too-large', 'Avatar exceeds 768 KiB.')
  const contentType = petImageType(bytes)
  if (!contentType) throw new PetAvatarError('unsupported', 'Use PNG, JPEG, WebP or GIF.')
  return { bytes, contentType, extension: contentType === 'image/jpeg' ? '.jpg' : '.' + contentType.slice(6) }
}
