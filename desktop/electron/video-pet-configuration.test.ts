import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, expect, test } from 'vitest'

import { VIDEO_PET_CONFIG_TEMPLATE } from './video-pet-config-template'
import {
  applyVideoPetConfiguration,
  previewVideoPetConfiguration,
  readVideoPetConfiguration
} from './video-pet-configuration'
import { parseVideoPetJsonc, VideoPetLibrary } from './video-pet-library'
const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true })
  }
})

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hermes-pet-draft-'))
  roots.push(root)
  const file = path.join(root, 'pet.webm')
  await writeFile(
    file,
    Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('V_VP9'), Buffer.from([0x53, 0xc0, 0x81, 1])])
  )
  const library = new VideoPetLibrary(path.join(root, 'data'))
  await library.importVideo('profile', file)

  return { root, library }
}

test('preview and cancellation do not write; saving preserves advanced fields and rejects a stale draft', async () => {
  const { root, library } = await fixture(),
    initial = readVideoPetConfiguration(library, 'profile')

  const draft = {
    ...initial.config,
    font: { family: 'system', size: 32, followPet: false },
    customExtension: { keep: 'value' }
  }

  const text = '// User comments and trailing commas remain valid\n' + JSON.stringify(draft)
  const preview = previewVideoPetConfiguration(library, 'profile', text, initial.revision)
  expect(preview.changed).toContain('font')
  expect(readVideoPetConfiguration(library, 'profile').revision).toBe(initial.revision)
  const applied = applyVideoPetConfiguration(library, 'profile', text, initial.revision)
  expect(applied.revision).not.toBe(initial.revision)
  const restarted = new VideoPetLibrary(path.join(root, 'data'))
  expect(restarted.compatibilityConfig('profile').main.customExtension).toEqual({ keep: 'value' })
  expect(restarted.snapshot('profile').pets[0].settings.font).toEqual(draft.font)
  expect(() =>
    applyVideoPetConfiguration(library, 'profile', JSON.stringify(initial.config), initial.revision)
  ).toThrow(/changed elsewhere/)
  expect(restarted.snapshot('other').pets).toEqual([])
})
test('section defaults retain instance size, and the shipped original template remains complete JSONC', async () => {
  const { library } = await fixture()
  const pet = library.snapshot('profile').pets[0]
  library.update('profile', pet.id, { width: 650, font: { family: 'system', size: 32, followPet: false } })
  const state = readVideoPetConfiguration(library, 'profile')
  applyVideoPetConfiguration(
    library,
    'profile',
    JSON.stringify({ ...state.config, font: state.defaults.font }),
    state.revision
  )
  expect(library.snapshot('profile').pets[0].settings.width).toBe(650)
  expect(library.snapshot('profile').pets[0].settings.font).toEqual(state.defaults.font)
  const template = parseVideoPetJsonc(VIDEO_PET_CONFIG_TEMPLATE) as Record<string, unknown>
  expect(Object.keys(template).length).toBeGreaterThanOrEqual(38)
  expect(VIDEO_PET_CONFIG_TEMPLATE).toContain('字段归属')
  expect(template).toHaveProperty('physics')
  expect(template).toHaveProperty('pets')
  expect(template).toHaveProperty('animations')
})

test('all template fields survive an editor round-trip with changed defaults, per-instance overrides and offline image metadata', async () => {
  const { root, library } = await fixture()
  const initial = readVideoPetConfiguration(library, 'profile')
  const template = parseVideoPetJsonc(VIDEO_PET_CONFIG_TEMPLATE) as Record<string, unknown>
  const instance = (template.pets as Record<string, unknown>[])[0]

  const draft = {
    ...initial.config,
    ...template,
    animations: initial.config.animations,
    whisperPrompt: 'Edited default',
    memes: { offline: 'Metadata without a local PNG' },
    pets: [
      { ...instance, id: 'first', size: 650, whisperPrompt: '' },
      { ...instance, id: 'second', size: 360, whisperPrompt: 'Override' }
    ],
    eventsRefreshSec: { balance: 900, whisper: 17, sleepTalk: 12 }
  }

  const saved = applyVideoPetConfiguration(library, 'profile', JSON.stringify(draft), initial.revision)
  const reopened = new VideoPetLibrary(path.join(root, 'data'))
  const after = readVideoPetConfiguration(reopened, 'profile')
  expect(after.config).toEqual(saved.config)

  for (const key of Object.keys(template)) {
    if (key === 'pets') {
      continue
    }
    const value = (draft as Record<string, unknown>)[key]

    if (key === 'physics') {
      expect.soft(after.config[key], key).toMatchObject(value as object)
    } else {
      expect.soft(after.config[key], key).toEqual(value)
    }
  }

  expect(after.config.pets).toMatchObject(draft.pets)
  const pets = reopened.snapshot('profile').pets
  expect(pets.map(p => p.settings.speech?.whisperPrompt)).toEqual(['Edited default', 'Override'])
  expect(pets.map(p => p.settings.width)).toEqual([650, 360])
  expect(pets[0].settings.speech?.whisperIntervalSec).toBe(17)
  expect(pets[0].images ?? []).toEqual([])
  const next = applyVideoPetConfiguration(
    reopened,
    'profile',
    JSON.stringify({ ...after.config, whisperPrompt: 'Changed again' }),
    after.revision
  )
  expect(next.config.whisperPrompt).toBe('Changed again')
  expect(reopened.snapshot('profile').pets.map(p => p.settings.speech?.whisperPrompt)).toEqual([
    'Changed again',
    'Override'
  ])
})
