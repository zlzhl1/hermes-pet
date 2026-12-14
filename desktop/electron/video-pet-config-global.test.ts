import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, expect, test } from 'vitest'

import { VideoPetCompatibility } from './video-pet-compat'
import { PetConfigError } from './video-pet-config'
import { VideoPetLibrary } from './video-pet-library'
const roots: string[] = []
const hosts: VideoPetCompatibility[] = []
afterEach(async () => {
  for (const host of hosts.splice(0)) {
    host.close()
  }

  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hermes-pet-global-'))
  roots.push(root)
  const library = new VideoPetLibrary(path.join(root, 'data'))

  for (const [name, extra] of [
    ['primary', { voiceVolume: 0.6, custom: { keep: 'hand written' } }],
    ['inherits', {}],
    ['overrides', { voiceVolume: 0.2 }]
  ] as const) {
    const dir = path.join(root, name)
    await mkdir(path.join(dir, 'webm'), { recursive: true })
    await writeFile(
      path.join(dir, 'webm', 'idle.webm'),
      Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('V_VP9'), Buffer.from([0x53, 0xc0, 0x81, 1])])
    )

    const config = {
      animations: { idle: ['idle'], categories: [] },
      pets: [
        {
          id: name,
          name,
          size: 462,
          sizePercent: 20,
          balanceEnabled: true,
          display: 'both',
          position: { corner: 'bottom-right', marginX: 12, marginY: 12 }
        }
      ],
      ...extra
    }

    await writeFile(path.join(dir, 'config.jsonc'), JSON.stringify(config))
    await library.importPack('work', path.join(dir, 'config.jsonc'))
  }

  return { library, root }
}

test('legacy edits preserve individual menus and update timers and sleep text across restart', async () => {
  const { library, root } = await fixture()
  const main = library.compatibilityConfig('work').main
  const first = (main.pets as Record<string, unknown>[])[0]

  const next = library.saveMainConfig('work', {
    pets: [first, { ...first, id: 'extra', size: 650, menu: ['home', 'chat'] }],
    menu: ['more'],
    eventsRefreshSec: { balance: 311, whisper: 42, sleepTalk: 53 },
    sleepStartTexts: ['晚安'],
    revealScheme: 'hermes'
  })

  expect(next.pets.slice(0, 2).map(p => p.settings.menu)).toEqual([['more'], ['home', 'chat']])
  expect(next.pets[1].settings.speech).toMatchObject({
    sleepStartTexts: ['晚安'],
    whisperIntervalSec: 42,
    sleepTalkIntervalSec: 53
  })
  const reopened = new VideoPetLibrary(path.join(root, 'data'))
  const restored = reopened.compatibilityConfig('work').main
  expect(restored.revealScheme).toBe('hermes')
  expect(reopened.saveMainConfig('work', restored).pets[1].settings).toMatchObject({
    menu: ['home', 'chat'],
    width: 650,
    balanceIntervalSec: 311
  })
  expect(() => reopened.saveMainConfig('work', { ...restored, eventsRefreshSec: { whisper: -1 } })).toThrow()
})

test('global writes preserve raw fields, instance identities and pack overrides across restart', async () => {
  const { library, root } = await fixture()

  const before = library.snapshot('work'),
    config = library.compatibilityConfig('work')

  const saved = library.saveMainConfig('work', {
    pets: config.main.pets,
    voiceVolume: 0.8,
    voiceName: 'hermes/alloy',
    chatModel: { provider: ' local ', model: ' model ' },
    custom: { keep: 'must not overwrite' }
  })

  expect(saved.pets.map(p => p.id)).toEqual(before.pets.map(p => p.id))
  expect(saved.pets.map(p => p.settings.speech?.voiceVolume)).toEqual([0.8, 0.8, 0.2])
  expect(saved.pets.map(p => p.settings.speech?.chatModel)).toEqual(['model', 'model', 'model'])
  expect(library.compatibilityConfig('work').main.custom).toEqual({ keep: 'hand written' })
  expect(library.compatibilityConfig('work').main.animations).toEqual({ idle: ['idle'], categories: [] })
  expect(saved.pets[0]).not.toHaveProperty('legacyConfig')
  const reopened = new VideoPetLibrary(path.join(root, 'data'))
  expect(reopened.snapshot('work')).toEqual(saved)
  expect(reopened.compatibilityConfig('work')).toEqual(library.compatibilityConfig('work'))
  expect(reopened.snapshot('other').pets).toEqual([])

  for (const invalid of [
    { voiceVolume: 2 },
    { voiceEnabled: 'yes' },
    { chatModel: { provider: 'a', model: '' } },
    { pets: [] }
  ]) {
    expect(() => library.saveMainConfig('work', { pets: config.main.pets, ...invalid })).toThrow(PetConfigError)
    expect(new VideoPetLibrary(path.join(root, 'data')).snapshot('work')).toEqual(saved)
  }
})
test('PUT config travels through the real legacy HTTP route and publishes live settings', async () => {
  const { library } = await fixture()
  let snapshot = library.snapshot('work')

  const host = new VideoPetCompatibility({
    snapshot: () => snapshot,
    lockChanged: () => {},
    execute: (action, _pet, body) => {
      if (action === 'config/defaults') {
        return { main: library.defaultMainConfig('work') }
      }

      if (action === 'config/meta') {
        return library.compatibilityMeta('work')
      }

      if (action === 'config-save' || action === 'config-reset') {
        try {
          snapshot = action === 'config-reset' ? library.resetMainConfig('work') : library.saveMainConfig('work', body)
          host.sync()
        } catch (error) {
          return { ok: false, reason: error instanceof PetConfigError ? error.reason : 'generate-error' }
        }
      }

      return library.compatibilityConfig('work')
    }
  })

  hosts.push(host)
  const url = await host.start(0)
  const config = await fetch(url + '/config').then(r => r.json())

  const put = (body: unknown) =>
    fetch(url + '/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(r => r.json())

  const changed = await put({ pets: config.main.pets, voiceVolume: 0.9, voiceName: 'hermes/default' })
  expect(changed.main.voiceVolume).toBe(0.9)
  expect(changed.inherits.voiceVolume).toBe(0.9)
  expect(changed.overrides.voiceVolume).toBe(0.2)
  expect((await fetch(url + '/config').then(r => r.json())).main.voiceVolume).toBe(0.9)
  expect(await put({ pets: config.main.pets, voiceVolume: -1 })).toMatchObject({ ok: false, reason: 'bad-request' })
  expect((await fetch(url + '/config', { method: 'PUT', body: '{invalid' })).status).toBe(400)
  expect((await fetch(url + '/config', { method: 'DELETE' })).status).toBe(405)
  const defaults = await fetch(url + '/config/defaults').then(r => r.json())
  expect(defaults.main.voiceVolume).toBe(0.6)
  expect((await fetch(url + '/config').then(r => r.json())).main.voiceVolume).toBe(0.9)
  const meta = await fetch(url + '/config/meta').then(r => r.json())
  expect(meta.user).toContain('pets.json')
  expect(meta.profile).toBe('work')
  expect(meta.format).toBe('hermes-video-pets-v1')
  const roundtrip = await put({ ...changed.main, voiceVolume: 0.7 })
  expect(roundtrip.main.voiceVolume).toBe(0.7)
  const reset = await fetch(url + '/config', { method: 'POST' }).then(r => r.json())
  expect(reset.main.voiceVolume).toBe(0.6)
  expect(reset.inherits.voiceVolume).toBe(0.6)
  expect(reset.overrides.voiceVolume).toBe(0.2)
  expect(reset.main.custom).toEqual({ keep: 'hand written' })
  expect((await fetch(url + '/config/defaults', { method: 'POST' })).status).toBe(405)
})

test('newly imported roles inherit already saved global settings', async () => {
  const { library, root } = await fixture(),
    config = library.compatibilityConfig('work')

  library.saveMainConfig('work', {
    pets: config.main.pets,
    voiceVolume: 0.8,
    chatModel: { provider: 'local', model: 'model' }
  })
  const lateFile = path.join(root, 'inherits', 'late.jsonc')
  await writeFile(lateFile, JSON.stringify({ animations: { idle: ['idle'] }, pets: [{ id: 'late' }] }))
  const late = await library.importPack('work', lateFile)
  expect(late.pets.at(-1)?.settings.speech?.voiceVolume).toBe(0.8)
  expect(late.pets.at(-1)?.settings.speech?.chatModel).toBe('model')
})

test('PowerContext settings survive legacy config, live edits and restart without stale nested values', async () => {
  const { library, root } = await fixture()
  const config = library.compatibilityConfig('work')

  const saved = library.saveMainConfig('work', {
    pets: config.main.pets,
    memory: {
      provider: 'powercontext',
      powercontext: { endpoint: 'http://127.0.0.1:8088', token: 'test-only', optimizeQuery: true }
    }
  })

  const pet = saved.pets[0]
  expect(pet.settings.speech).toMatchObject({
    chatMemoryProvider: 'powercontext',
    memoryEndpoint: 'http://127.0.0.1:8088',
    memoryToken: 'test-only',
    memoryOptimizeQuery: true
  })
  library.update('work', pet.id, {
    speech: { ...pet.settings.speech, memoryEndpoint: 'http://127.0.0.1:8099', memoryToken: 'rebound' }
  })
  expect(library.compatibilityConfig('work').main.memory).toMatchObject({
    provider: 'powercontext',
    powercontext: { endpoint: 'http://127.0.0.1:8099', token: 'rebound', optimizeQuery: true }
  })
  const reopened = new VideoPetLibrary(path.join(root, 'data'))
  expect(reopened.compatibilityConfig('work').main.memory).toEqual(library.compatibilityConfig('work').main.memory)
})

test('entry work lines survive import, live edits, legacy export and restart without leaking to other roles', async () => {
  const { library, root } = await fixture()
  const config = library.compatibilityConfig('work')
  const lines = [['Think'], ['Work'], ['Result'], ['Wait'], ['Done'], ['Failed']]
  const saved = library.saveMainConfig('work', { pets: config.main.pets, workStatusTexts: lines })
  expect(saved.pets[0].settings.workStatusTexts).toEqual(lines)
  expect(saved.pets[1].settings.workStatusTexts).toBeUndefined()
  expect(library.compatibilityConfig('work').main.workStatusTexts).toEqual(lines)
  expect(new VideoPetLibrary(path.join(root, 'data')).snapshot('work')).toEqual(saved)
  expect(() => library.saveMainConfig('work', { pets: config.main.pets, workStatusTexts: [['']] })).toThrow(
    PetConfigError
  )
  library.update('work', saved.pets[0].id, { workStatusTexts: [['Edited']] })
  expect(library.compatibilityConfig('work').main.workStatusTexts).toEqual([['Edited']])
})

test('work notification preferences are profile global and persist after editing any pet', async () => {
  const { library, root } = await fixture()

  const before = library.snapshot('work'),
    target = before.pets[1]

  const flags = { notificationsEnabled: false, notifyWhenFocused: true, automationSilent: true }
  const updated = library.update('work', target.id, { ...flags, width: 650 })
  updated.pets.forEach(pet => expect(pet.settings).toMatchObject(flags))
  expect(updated.pets[0].settings.width).toBe(before.pets[0].settings.width)
  expect(updated.pets[1].settings.width).toBe(650)
  expect(library.compatibilityConfig('work').main).toMatchObject(flags)
  expect(new VideoPetLibrary(path.join(root, 'data')).snapshot('work')).toEqual(updated)
  expect(library.snapshot('other').pets).toEqual([])
  expect(() => library.update('work', target.id, { automationSilent: 'yes' })).toThrow()
  expect(library.snapshot('work')).toEqual(updated)
})

test('tray preference applies globally through UI and old config, survives restart, and cannot leak profiles', async () => {
  const { library, root } = await fixture()
  const pet = library.snapshot('work').pets[1]
  const saved = library.update('work', pet.id, { trayEnabled: false })
  expect(saved.pets.every(p => p.settings.trayEnabled === false)).toBe(true)
  expect(library.compatibilityConfig('work').main.trayEnabled).toBe(false)
  expect(new VideoPetLibrary(path.join(root, 'data')).snapshot('work')).toEqual(saved)
  expect(() => library.update('work', pet.id, { trayEnabled: 'false' })).toThrow('Invalid pet tray')
  expect(library.snapshot('work')).toEqual(saved)

  const restored = library.saveMainConfig('work', {
    pets: library.compatibilityConfig('work').main.pets,
    trayEnabled: true
  })

  expect(restored.pets.every(p => p.settings.trayEnabled === true)).toBe(true)
  expect(library.snapshot('other').pets).toEqual([])
})

test('editing motion on a secondary pet updates the shared configuration without changing sibling sizes', async () => {
  const { library, root } = await fixture()
  const before = library.snapshot('work')
  const physics = { hapticEnabled: false, tiltGravity: false, shakeThrow: false, gravity: 2075, flightTilt: false }
  const after = library.update('work', before.pets[1].id, { physics, width: 650 })
  expect(after.pets[0].settings.width).toBe(before.pets[0].settings.width)
  expect(after.pets[1].settings.width).toBe(650)

  for (const pet of after.pets) {
    expect(pet.settings.physics).toMatchObject(physics)
  }

  expect(library.compatibilityConfig('work').main.physics).toMatchObject(physics)
  expect(new VideoPetLibrary(path.join(root, 'data')).snapshot('work')).toEqual(after)
})

test('native settings share defaults but retain role overrides, instance identity and prompt', async () => {
  const { library, root } = await fixture()
  const before = library.snapshot('work')

  const saved = library.update('work', before.pets[1].id, {
    speech: {
      ...before.pets[1].settings.speech,
      voiceVolume: 0.73,
      chatModel: 'shared-model',
      whisperPrompt: 'local prompt',
      whisperEnabled: true
    },
    environmentCity: '武汉',
    nameTooltipEnabled: false,
    clickSoundEnabled: false,
    font: { family: 'system', size: 26, followPet: true }
  })

  expect(saved.pets.map(p => p.settings.speech?.voiceVolume)).toEqual([0.73, 0.73, 0.2])
  expect(saved.pets.map(p => p.settings.speech?.chatModel)).toEqual(['shared-model', 'shared-model', 'shared-model'])

  for (const pet of saved.pets) {
    expect(pet.settings).toMatchObject({
      environmentCity: '武汉',
      nameTooltipEnabled: false,
      clickSoundEnabled: false,
      font: { family: 'system', size: 26 }
    })

    if (pet.id !== before.pets[1].id) {
      expect(pet.settings.speech?.whisperPrompt).not.toBe('local prompt')
    }
  }

  expect(new VideoPetLibrary(path.join(root, 'data')).snapshot('work')).toEqual(saved)
})
