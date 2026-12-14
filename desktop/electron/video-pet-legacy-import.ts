import { readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { mergeLegacyPetHistory, type LegacyPetHistoryPlan } from './video-pet-legacy-history'
import { petChatImage, type PetChatImage } from './video-pet-chat-image'
import type { PetChatMemory } from './video-pet-chat'
import type { VideoPet } from './video-pet-types'
export interface LegacyPetHistorySource extends LegacyPetHistoryPlan {
  sourcePath: string
  sourceHash: string
  previousHash: string
  imageFiles: { id: string; path: string }[]
  missingImages: number
}
function hash(value: string | Buffer) {
  return createHash('sha256').update(value).digest('hex')
}
function memoryHash(value: unknown) {
  return hash(JSON.stringify(value ?? {}))
}
function readHistory(file: string) {
  if (statSync(file).size > 16 * 1024 * 1024) throw Error('The history file exceeds 16 MiB')
  return readFileSync(file)
}
async function imagePaths(directory: string, wanted: Set<string>): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  const queue = [directory]
  let visited = 0
  while (queue.length && found.size < wanted.size) {
    const folder = queue.shift()!
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (++visited > 40000) throw Error('The directory is too large; select the exported pet data directory')
      if (entry.isSymbolicLink()) continue
      const file = path.join(folder, entry.name)
      if (entry.isDirectory()) {
        queue.push(file)
        continue
      }
      if (!entry.isFile()) continue
      const name = entry.name.split('.')[0]
      const candidate = /^[a-f0-9]{64}$/.test(name)
        ? name
        : /^[a-f0-9]{62}$/.test(name) && /^[a-f0-9]{2}$/.test(path.basename(folder))
          ? path.basename(folder) + name
          : ''
      const id = 'sha256:' + candidate
      if (wanted.has(id) && !found.has(id)) found.set(id, file)
    }
  }
  return found
}
export async function scanLegacyPetHistory(
  directory: string,
  pets: readonly Pick<VideoPet, 'id' | 'entryId' | 'legacyId'>[],
  previous: unknown
): Promise<LegacyPetHistorySource> {
  const sourcePath = [path.join(directory, 'memory.json'), path.join(directory, 'dsh-pet', 'memory.json')].find(
    existsSync
  )
  if (!sourcePath) throw Error('This directory has no dsh-pet memory.json')
  const source = readHistory(sourcePath)
  const plan = mergeLegacyPetHistory(JSON.parse(source.toString('utf8').replace(/^\uFEFF/, '')), pets, previous)
  const found = await imagePaths(directory, new Set(plan.images.map(image => image.attachmentId)))
  return {
    ...plan,
    sourcePath,
    sourceHash: hash(source),
    previousHash: memoryHash(previous),
    imageFiles: [...found].map(([id, file]) => ({ id, path: file })),
    missingImages: plan.images.length - found.size
  }
}
interface ImportHost {
  memory: () => unknown
  dimensions: (bytes: Buffer) => { width: number; height: number }
  backup: () => string
  saveImage: (image: PetChatImage) => void
  saveMemory: (memory: PetChatMemory) => void
}
export function applyLegacyPetHistory(plan: LegacyPetHistorySource, host: ImportHost) {
  if (hash(readHistory(plan.sourcePath)) !== plan.sourceHash)
    throw Error('The source history changed; preview it again')
  if (memoryHash(host.memory()) !== plan.previousHash)
    throw Error('Pet history changed during preview; retry the import')
  const validateImage = (file: { id: string; path: string }) => {
    if (statSync(file.path).size > 5 * 1024 * 1024) throw Error('An imported image exceeds 5 MiB')
    const ref = plan.images.find(image => image.attachmentId === file.id)!
    const bytes = readFileSync(file.path)
    const image = petChatImage({ mediaType: ref.mediaType, data: bytes.toString('base64') }, host.dimensions)
    if (
      image.ref.attachmentId !== file.id ||
      image.ref.width !== ref.width ||
      image.ref.height !== ref.height ||
      image.ref.bytes !== ref.bytes
    )
      throw Error('An imported image does not match its history reference')
    return image
  }
  // Validate the complete set before backing up or writing any destination file.
  for (const file of plan.imageFiles) validateImage(file)
  const backup = plan.added || plan.imageFiles.length ? host.backup() : undefined
  for (const file of plan.imageFiles) host.saveImage(validateImage(file))
  if (plan.added) host.saveMemory(plan.memory)
  return {
    messages: plan.added,
    duplicates: plan.duplicates,
    orphanPets: plan.orphanPets,
    images: plan.imageFiles.length,
    missingImages: plan.missingImages,
    issues: plan.issues,
    backup
  }
}
