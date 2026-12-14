import { Context, type Fiber, type Plugin } from '@deepseek-ai/cordis'
import { atom } from 'nanostores'
import { awaitPetExtension } from '../../electron/video-pet-cordis-ready'
import { $videoPets } from '@/store/video-pets'
import {
  readPetClientExtensions,
  writePetClientExtensions,
  type SavedPetClientExtension
} from './video-pet-client-storage'
import type { PetCompatSnapshot } from '../../electron/video-pet-compat-state'
import type { VideoPetPose } from '../../electron/video-pet-pose'

export interface VideoPetProgress {
  playbackId: string | null
  anim: string
  currentTime: number
  duration: number
  paused: boolean
  buffering: boolean
}
export interface VideoPetObservation {
  facing: 'left' | 'right'
  progress: VideoPetProgress
}
interface Reader {
  scope: string
  id: string
  read: () => { pose: VideoPetPose; progress: VideoPetProgress } | null
}
interface Extension {
  owner: string
  id: string
  name: string
  fiber: Fiber
}
const readers = new Map<string, Reader>()
const extensions = new Map<string, Extension>()
export const $videoPetClientExtensions = atom<{ id: string; name: string; error?: string }[]>([])
const failedExtensions = new Map<string, { id: string; name: string; error: string }>()
export const $videoPetClientError = atom('')
let scope: string | undefined
let generation = 0
let state: PetCompatSnapshot | null = null
let connected = false
let sharedContext: Context | undefined
let scopeAbort: AbortController | undefined
const marks = new Map<string, Map<string, string | null>>()
function publish() {
  $videoPetClientExtensions.set(
    [...extensions.values()].map(({ id, name }) => ({ id, name })).concat([...failedExtensions.values()])
  )
}
function read(id: string) {
  const snapshot = $videoPets.get()
  const pet = snapshot?.pets.find(pet => pet.id === id || pet.legacyId === id)
  return pet
    ? ([...readers.values()].find(reader => reader.scope === scope && reader.id === pet.id)?.read() ?? null)
    : null
}
function items() {
  return (
    (state?.sections.menu?.data as { items?: { owner: string; label: string; target: string }[] } | null)?.items ?? []
  ).filter(item => item.target === 'both' || item.target === 'web')
}
function updateState(next: PetCompatSnapshot | null) {
  if (state && next && next.counter < state.counter) return
  state = next
  const current = items()
  for (const [owner, entries] of marks)
    for (const label of entries.keys())
      if (!current.some(item => item.owner === owner && item.label === label)) entries.delete(label)
}
export const videoPetClientService = {
  getState: () => (state ? structuredClone(state) : null),
  pose: (id: string) => read(id)?.pose ?? null,
  progress: (id: string) => read(id)?.progress ?? null,
  menuEvents: (owner: string) => {
    const labels = items()
      .filter(item => item.owner === owner)
      .map(item => item.label)
    if (!labels.length) return { ok: false as const, reason: 'unknown-owner' }
    const events = Object.fromEntries(labels.map(label => [label, marks.get(owner)?.get(label) ?? null]))
    for (const label of labels) marks.get(owner)?.set(label, null)
    return { ok: true as const, events }
  }
}
function scopedClientService(owner: string, revision: number) {
  const active = () => scope === owner && generation === revision
  return {
    getState: () => (active() ? videoPetClientService.getState() : null),
    pose: (id: string) => (active() ? videoPetClientService.pose(id) : null),
    progress: (id: string) => (active() ? videoPetClientService.progress(id) : null),
    menuEvents: (id: string) =>
      active() ? videoPetClientService.menuEvents(id) : { ok: false as const, reason: 'unknown-owner' }
  }
}
export function connectVideoPetClient(): void {
  if (connected) return
  const api = window.hermesDesktop?.videoPets
  if (!api) return
  connected = true
  const reconcile = () => {
    const snapshot = $videoPets.get()
    const next = snapshot?.compatibilityUrl ? snapshot.scope : undefined
    if (scope !== next) {
      const previousContext = sharedContext
      scopeAbort?.abort()
      scope = next
      generation += 1
      sharedContext = next ? new Context() : undefined
      scopeAbort = next ? new AbortController() : undefined
      sharedContext?.provide('petApi7340', scopedClientService(next!, generation))
      state = null
      $videoPetClientError.set('')
      marks.clear()
      failedExtensions.clear()
      for (const id of [...extensions.keys()])
        void unloadVideoPetClientExtension(id, false).catch(error => $videoPetClientError.set(String(error)))
      publish()
      void previousContext?.fiber.dispose().catch(error => console.error('Pet extension cleanup:', error))
      if (next) void restoreClientExtensions(next, generation)
    }
    updateState(next ? (snapshot?.compatibilityState ?? state) : null)
  }
  $videoPets.listen(reconcile)
  api.onCompatibilityState((owner, snapshot) => {
    if (scope === owner) updateState(snapshot)
  })
  api.onExtensionMenuClick((ownerScope, owner, label, pet) => {
    if (scope !== ownerScope) return
    const entry = marks.get(owner) ?? new Map<string, string | null>()
    entry.set(label, pet)
    marks.set(owner, entry)
  })
  reconcile()
}
export function registerVideoPetReader(owner: string, id: string, read: Reader['read']): () => void {
  connectVideoPetClient()
  const reader = { scope: owner, id, read }
  const key = JSON.stringify([owner, id])
  readers.set(key, reader)
  return () => {
    if (readers.get(key) === reader) readers.delete(key)
  }
}
async function restoreClientExtensions(owner: string, revision: number): Promise<void> {
  try {
    await Promise.all(
      readPetClientExtensions(owner).map(async saved => {
        if (scope !== owner || generation !== revision) return
        try {
          await loadVideoPetClientExtension(owner, saved.source, saved.name, saved.config, saved)
        } catch (error) {
          if (scope !== owner || generation !== revision) return
          failedExtensions.set(saved.id, { id: saved.id, name: saved.name, error: String(error) })
          publish()
        }
      })
    )
  } catch (error) {
    if (scope === owner && generation === revision) $videoPetClientError.set(String(error))
  }
}
export async function loadVideoPetClientExtension(
  owner: string,
  source: string,
  name: string,
  config: Record<string, unknown>,
  restored?: SavedPetClientExtension
) {
  connectVideoPetClient()
  const context = sharedContext,
    signal = scopeAbort?.signal
  if (scope !== owner || !context || !signal) throw Error('Start the pet API in this profile first.')
  const revision = generation
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  let module: { default?: Plugin; apply?: unknown }
  try {
    module = await import(/* @vite-ignore */ url)
  } finally {
    URL.revokeObjectURL(url)
  }
  if (scope !== owner || revision !== generation) throw Error('Pet profile changed.')
  const plugin = (module.default ?? module) as Plugin
  if (typeof plugin !== 'function' && (!plugin || typeof plugin.apply !== 'function'))
    throw Error('Module must export a Cordis plugin.')
  const configuration = structuredClone(config)
  const fiber = context.plugin(plugin, structuredClone(configuration))
  const id = restored?.id ?? crypto.randomUUID()
  const entry = { id, owner, name: plugin.name || name, fiber }
  extensions.set(id, entry)
  try {
    await awaitPetExtension(context, fiber, signal)
    if (scope !== owner || revision !== generation) throw Error('Extension did not activate or its profile changed.')
    if (!restored)
      writePetClientExtensions(owner, [
        ...readPetClientExtensions(owner),
        { id, name: plugin.name || name, source, config: configuration }
      ])
    publish()
  } catch (error) {
    if (extensions.get(id) === entry) await unloadVideoPetClientExtension(id, false)
    else await entry.fiber.dispose()
    throw error
  }
}
export async function unloadVideoPetClientExtension(id: string, forget = true) {
  const entry = extensions.get(id)
  const owner = entry?.owner ?? scope
  if (forget && owner)
    writePetClientExtensions(
      owner,
      readPetClientExtensions(owner).filter(saved => saved.id !== id)
    )
  failedExtensions.delete(id)
  extensions.delete(id)
  publish()
  if (entry) await entry.fiber.dispose()
}
