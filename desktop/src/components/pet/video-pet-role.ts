import type { VideoPet } from '../../../electron/video-pet-types'

export interface VideoPetRole {
  mount: () => () => void
  command: (command: string) => void
  started: (clip: string) => void
  select: (names: string[]) => string[]
  next: (ended: string, facing: 'left' | 'right', fixed: boolean) => string
}

const roles = new Map<string, (pet: VideoPet) => VideoPetRole>()

export function registerVideoPetRole(key: string, create: (pet: VideoPet) => VideoPetRole) {
  roles.set(key, create)
}

export function videoPetRole(pet: VideoPet) {
  return pet.bundledRole && roles.get(pet.bundledRole.key)?.(pet)
}
