import type { VideoPetSettings } from './video-pet-types'
import { VIDEO_PET_CORNERS } from './video-pet-types'

interface GroupPet {
  id: string
  assetId: string
  legacyId?: string
  entryId?: string
}
export class PetConfigError extends Error {
  constructor(
    readonly reason: 'bad-request' | 'unknown-entry',
    message: string
  ) {
    super(message)
  }
}

export function validPetConfigId(value: string): boolean {
  return (
    !!value &&
    value.length <= 64 &&
    value !== '.' &&
    value !== '..' &&
    !/[\\/:]/.test(value) &&
    Array.from(value).every(c => c.charCodeAt(0) >= 32)
  )
}

// Preserve an entry across removal of its first instance and across app restarts.
export function petConfigEntries<T extends GroupPet>(pets: T[]): T[] {
  const entries = new Map<string, string>()
  const owners = new Map<string, string>()

  for (const pet of pets) {
    if (pet.entryId && validPetConfigId(pet.entryId) && !owners.has(pet.entryId)) {
      entries.set(pet.assetId, pet.entryId)
      owners.set(pet.entryId, pet.assetId)
    }
  }

  return pets.map(pet => {
    let entryId = entries.get(pet.assetId)

    if (!entryId) {
      const proposed = entries.size === 0 ? 'main' : pet.legacyId || pet.assetId
      entryId = validPetConfigId(proposed) && !owners.has(proposed) ? proposed : pet.assetId
      entries.set(pet.assetId, entryId)
      owners.set(entryId, pet.assetId)
    }

    return pet.entryId === entryId ? pet : { ...pet, entryId }
  })
}

export interface PetConfigInstance {
  id: string
  patch: Partial<VideoPetSettings>
  whisperEnabled?: boolean
  persona?: string
}
const placements = { web: 'app', desktop: 'desktop', both: 'both', none: 'hidden' } as const

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function requiredPatch(pet: Record<string, unknown>): Partial<VideoPetSettings> {
  const position = object(pet.position)
  const size = Number(pet.size)

  const marginX = Number(position.marginX),
    marginY = Number(position.marginY)

  if (!Number.isFinite(size) || size <= 0 || typeof pet.balanceEnabled !== 'boolean') {
    throw new PetConfigError('bad-request', 'Each pet needs positive size and balanceEnabled.')
  }

  if (typeof pet.display !== 'string' || !Object.hasOwn(placements, pet.display)) {
    throw new PetConfigError('bad-request', 'Invalid display.')
  }

  if (!VIDEO_PET_CORNERS.includes(position.corner as never) || !Number.isFinite(marginX) || !Number.isFinite(marginY)) {
    throw new PetConfigError('bad-request', 'Invalid position.')
  }

  return {
    width: size,
    balanceEnabled: pet.balanceEnabled,
    placement: placements[pet.display as keyof typeof placements],
    corner: position.corner as VideoPetSettings['corner'],
    marginX,
    marginY
  }
}

function optionalPatch(pet: Record<string, unknown>): Partial<VideoPetSettings> {
  if (
    pet.sizePercent != null &&
    (typeof pet.sizePercent !== 'number' || !Number.isFinite(pet.sizePercent) || pet.sizePercent < 1)
  ) {
    throw new PetConfigError('bad-request', 'sizePercent must be at least 1.')
  }

  for (const field of ['whisperEnabled', 'workStatusEnabled', 'fixedEnabled']) {
    if (pet[field] !== undefined && typeof pet[field] !== 'boolean') {
      throw new PetConfigError('bad-request', field + ' must be boolean.')
    }
  }

  if (
    pet.menu !== undefined &&
    (!Array.isArray(pet.menu) || pet.menu.length > 64 || !pet.menu.every(key => typeof key === 'string' && key.trim()))
  ) {
    throw new PetConfigError('bad-request', 'Invalid pet menu.')
  }

  if (pet.whisperPrompt != null && typeof pet.whisperPrompt !== 'string') {
    throw new PetConfigError('bad-request', 'whisperPrompt must be text.')
  }

  return {
    ...(Array.isArray(pet.menu) ? { menu: pet.menu as string[] } : {}),
    widthPercent: pet.sizePercent == null ? 20 : (pet.sizePercent as number),
    fixed: pet.fixedEnabled as boolean | undefined,
    workStatusEnabled: pet.workStatusEnabled as boolean | undefined
  }
}

export function petConfigInstances(raw: unknown): PetConfigInstance[] {
  if (!Array.isArray(raw) || !raw.length) {
    throw new PetConfigError('bad-request', 'pets must contain every instance in this entry, with at least one pet.')
  }

  const seen = new Set<string>()

  return raw.map(value => {
    const pet = object(value)
    const id = typeof pet.id === 'string' ? pet.id.trim() : ''

    if (!validPetConfigId(id) || seen.has(id)) {
      throw new PetConfigError('bad-request', 'Pet ids must be valid and unique.')
    }

    seen.add(id)

    return {
      id,
      patch: {
        ...requiredPatch(pet),
        ...optionalPatch(pet),
        name: typeof pet.name === 'string' && pet.name.trim() ? pet.name.trim() : id
      },
      whisperEnabled: pet.whisperEnabled as boolean | undefined,
      persona: typeof pet.whisperPrompt === 'string' ? pet.whisperPrompt.trim() : undefined
    }
  })
}
