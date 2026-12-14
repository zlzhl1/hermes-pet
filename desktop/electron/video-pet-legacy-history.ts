import { createHash } from 'node:crypto'
import { petChatMemory, type PetChatMemory, type PetChatMessage } from './video-pet-chat'
import type { VideoPet } from './video-pet-types'
import type { PetChatImageRef } from './video-pet-chat-image'
export interface LegacyPetHistoryPlan {
  memory: PetChatMemory
  added: number
  duplicates: number
  orphanPets: number
  images: PetChatImageRef[]
  issues: string[]
}
function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}
function imageReference(value: unknown): PetChatImageRef {
  const data = record(value)
  if (
    !data ||
    typeof data.attachmentId !== 'string' ||
    !/^sha256:[a-f0-9]{64}$/.test(data.attachmentId) ||
    !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(String(data.mediaType)) ||
    ![data.bytes, data.width, data.height].every(n => Number.isSafeInteger(n) && Number(n) > 0)
  )
    throw Error('Invalid image reference')
  return {
    attachmentId: data.attachmentId,
    mediaType: String(data.mediaType),
    bytes: Number(data.bytes),
    width: Number(data.width),
    height: Number(data.height)
  }
}
function messageKey(message: PetChatMessage) {
  return JSON.stringify([message.ts, message.role])
}
function messageContent(message: PetChatMessage) {
  return JSON.stringify([message.content, message.meme ?? null, message.action ?? null, message.image ?? null])
}
export function mergeLegacyPetHistory(
  raw: unknown,
  pets: readonly Pick<VideoPet, 'id' | 'entryId' | 'legacyId'>[],
  previous: unknown
): LegacyPetHistoryPlan {
  const source = record(raw)
  if (!source) throw Error('Choose a dsh-pet memory.json file')
  const memory = petChatMemory(previous)
  const result: LegacyPetHistoryPlan = { memory, added: 0, duplicates: 0, orphanPets: 0, images: [], issues: [] }
  const images = new Map<string, PetChatImageRef>()
  for (const [entry, rawBucket] of Object.entries(source)) {
    const bucket = record(rawBucket)
    if (!bucket) {
      result.issues.push(entry + ': invalid history group')
      continue
    }
    for (const [legacyId, rawHistory] of Object.entries(bucket)) {
      const label = entry + '/' + legacyId
      try {
        const history = record(rawHistory)
        const messages = petChatMemory({ imported: history?.messages }).imported
        const imported = messages.map(message => ({
          ...message,
          ...(message.image ? { image: imageReference(message.image) } : {})
        }))
        const sameId = pets.filter(pet => (pet.legacyId ?? pet.id) === legacyId)
        const exact = sameId.filter(pet => pet.entryId === entry)
        const target = exact.length === 1 ? exact[0] : sameId.length === 1 ? sameId[0] : undefined
        if (!target && sameId.length > 0) {
          result.issues.push(label + ': ambiguous pet identity')
          continue
        }
        const id =
          target?.id ??
          'legacy-' +
            createHash('sha256')
              .update(JSON.stringify([entry, legacyId]))
              .digest('hex')
        if (!target) result.orphanPets++
        const current = [...(memory[id] ?? [])]
        const keys = new Map(current.map(message => [messageKey(message), messageContent(message)]))
        for (const message of imported) {
          const key = messageKey(message),
            content = messageContent(message)
          if (keys.has(key)) {
            if (keys.get(key) === content) result.duplicates++
            else result.issues.push(label + ': conflicting ' + message.role + ' message at ' + message.ts)
          } else {
            current.push(message)
            keys.set(key, content)
            result.added++
          }
          if (message.image) images.set(message.image.attachmentId, message.image)
        }
        memory[id] = current.sort((a, b) => a.ts - b.ts)
      } catch {
        result.issues.push(label + ': invalid messages or image references')
      }
    }
  }
  result.images = [...images.values()]
  return result
}
