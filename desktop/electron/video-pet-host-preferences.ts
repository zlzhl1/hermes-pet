import type { VideoPet } from './video-pet-types'
export function videoPetTrayPreference(value: unknown, fallback = true) {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return { trayEnabled: typeof raw.trayEnabled === 'boolean' ? raw.trayEnabled : fallback }
}
export function videoPetTrayPreferencePatch(value: Record<string, unknown>) {
  if (value.trayEnabled === undefined) return {}
  if (typeof value.trayEnabled !== 'boolean') throw Error('Invalid pet tray preference')
  return { trayEnabled: value.trayEnabled }
}
export function videoPetTrayEnabled(pets: readonly Pick<VideoPet, 'entryId' | 'settings'>[]) {
  return (pets.find(pet => pet.entryId === 'main') ?? pets[0])?.settings.trayEnabled !== false
}
