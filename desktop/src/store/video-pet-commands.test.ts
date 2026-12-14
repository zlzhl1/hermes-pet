import { expect, test, vi } from 'vitest'

import { isDesktopSlashCommand, resolveDesktopCommand } from '@/lib/desktop-slash-commands'

import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPet } from '../../electron/video-pet-types'

import { selectCommandPet } from './video-pet-commands'

vi.mock('./notifications', () => ({ notify: vi.fn(), notifyError: vi.fn() }))

function pet(id: string, legacyId: string, name: string): VideoPet {
  return { id, legacyId, settings: { ...VIDEO_PET_DEFAULT_SETTINGS, name }, clips: [], cues: {}, bodyWidthRatio: 0.375 }
}

test('legacy slash commands are local actions before the gateway catalog loads', () => {
  for (const [name, action] of [
    ['/pet', 'pet'],
    ['/chat', 'petChat'],
    ['/balance', 'petBalance']
  ]) {
    expect(isDesktopSlashCommand(name)).toBe(true)
    expect(resolveDesktopCommand(name)?.surface).toMatchObject({ kind: 'action', action })
  }
})
test('selection prioritizes IDs, refuses duplicate names and does not silently guess a missing role', () => {
  const pets = [
    pet('instance-a', 'first', 'Nova'),
    pet('instance-b', 'second', 'Nova'),
    pet('instance-c', 'third', 'first')
  ]
  expect(selectCommandPet(pets, 'first')).toBe(pets[0])
  expect(selectCommandPet(pets, 'instance-b')).toBe(pets[1])
  expect(selectCommandPet(pets, 'third')).toBe(pets[2])
  expect(() => selectCommandPet(pets, 'Nova')).toThrow(/instance-a.*instance-b/)
  expect(() => selectCommandPet(pets, 'missing')).toThrow(/missing/)
})
