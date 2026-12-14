import type { VideoPetLibrary } from './video-pet-library'
import { petChatMemory, type PetChatMessage } from './video-pet-chat'
export interface VideoPetOrphanSummary {
  id: string
  messages: number
  lastTs: number
  preview: string
}
export type VideoPetOrphanRequest =
  { kind: 'list' } | { kind: 'read' | 'delete'; id: string } | { kind: 'move'; id: string; target: string }
export type VideoPetOrphanResult =
  | { kind: 'list'; items: VideoPetOrphanSummary[] }
  | { kind: 'read'; messages: PetChatMessage[] }
  | { kind: 'moved' | 'deleted'; messages: number; duplicates: number; backup: string }
function content(message: PetChatMessage) {
  const image = message.image
  return JSON.stringify([
    message.content,
    message.action ?? null,
    message.meme ?? null,
    image ? [image.attachmentId, image.mediaType, image.width, image.height, image.bytes] : null
  ])
}
/** Only detached histories can be reassigned or removed; a live pet's conversation is never a source. */
export function manageVideoPetOrphanHistory(
  library: VideoPetLibrary,
  scope: string,
  request: VideoPetOrphanRequest
): VideoPetOrphanResult {
  if (!request || typeof request !== 'object') throw Error('Invalid history request')
  const memory = petChatMemory(library.chatMemory(scope)),
    active = new Set(library.snapshot(scope).pets.map(pet => pet.id))
  if (request.kind === 'list')
    return {
      kind: 'list',
      items: Object.entries(memory)
        .filter(([id]) => !active.has(id))
        .map(([id, messages]) => ({
          id,
          messages: messages.length,
          lastTs: messages.at(-1)?.ts ?? 0,
          preview: messages.find(message => message.content)?.content.slice(0, 120) ?? ''
        }))
    }
  if (
    !['read', 'delete', 'move'].includes(request.kind) ||
    typeof request.id !== 'string' ||
    active.has(request.id) ||
    !Object.hasOwn(memory, request.id)
  )
    throw Error('Detached history was not found; refresh the list')
  const source = memory[request.id]
  if (request.kind === 'read') return { kind: 'read', messages: source }
  let added = 0,
    duplicates = 0
  if (request.kind === 'move') {
    if (!active.has(request.target)) throw Error('Select an existing pet')
    const target = [...(memory[request.target] ?? [])],
      keys = new Map(target.map(message => [JSON.stringify([message.ts, message.role]), content(message)]))
    for (const message of source) {
      const key = JSON.stringify([message.ts, message.role]),
        value = content(message)
      if (keys.has(key)) {
        if (keys.get(key) !== value)
          throw Error('Different messages have the same timestamp; choose another pet to preserve both conversations')
        duplicates++
      } else {
        target.push(message)
        keys.set(key, value)
        added++
      }
    }
    memory[request.target] = target.sort((a, b) => a.ts - b.ts)
  }
  const backup = library.backupChatMemory(scope)
  delete memory[request.id]
  library.saveChatMemory(scope, memory)
  return {
    kind: request.kind === 'move' ? 'moved' : 'deleted',
    messages: request.kind === 'move' ? added : source.length,
    duplicates,
    backup
  }
}
