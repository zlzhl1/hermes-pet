import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { copyFile, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, expect, test } from 'vitest'

import { VideoPetCompatibility } from './video-pet-compat'
import { petCompatConfig } from './video-pet-compat-actions'
import { PetConfigError } from './video-pet-config'
import { VideoPetLibrary } from './video-pet-library'

const roots: string[] = []
const hosts: VideoPetCompatibility[] = []
afterEach(async () => {
  for (const host of hosts.splice(0)) {host.close()}
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hermes-pet-config-'))
  roots.push(root)
  const source = path.join(root, 'pet.webm')
  await writeFile(
    source,
    Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('V_VP9'), Buffer.from([0x53, 0xc0, 0x81, 1])])
  )
  const library = new VideoPetLibrary(path.join(root, 'data'))
  await library.importVideo('work', source)
  const second = (await library.importVideo('work', source)).pets[1]
  library.duplicate('work', second.id, 'copy')
  library.setChatSession('work', second.id, 'retained-chat')
  library.position('work', second.id, { x: -900, y: 300 }, true)

  return { root, library, second }
}

test('adds a separate bundled role once, retains its instances on upgrade and respects removal', async () => {
  const { root, library } = await fixture()
  const config = path.join(root, 'config.jsonc')
  const role = { key: 'partner', version: '1.0.0', config }
  const initial = library.snapshot('work').pets
  await mkdir(path.join(root, 'webm'))
  await copyFile(path.join(root, 'pet.webm'), path.join(root, 'webm', 'pet.webm'))
  await writeFile(config, JSON.stringify({ animations: { idle: ['pet'] }, pets: [{ id: 'friend', name: 'Partner' }] }))
  await Promise.all([library.ensureRole('work', role), library.ensureRole('work', role)])
  const state = library.snapshot('work')
  expect(state.pets.slice(0, initial.length)).toEqual(initial)
  expect(state.pets).toHaveLength(initial.length + 1)
  const partner = state.pets.at(-1)!
  library.setChatSession('work', partner.id, 'my-chat')
  library.update('work', partner.id, { width: 418, placement: 'hidden' })
  library.position('work', partner.id, { x: 15, y: 32 }, false)
  const upgraded = await library.ensureRole('work', { ...role, version: '1.1.0' })
  expect(upgraded.pets.at(-1)).toMatchObject({
    id: partner.id, chatSessionId: 'my-chat', settings: { width: 418, placement: 'hidden' },
    desktopPosition: { x: 15, y: 32 }, bundledRole: { key: 'partner', version: '1.1.0' }
  })
  await expect(library.ensureRole('work', { ...role, version: '2.0.0', config: config + '.invalid' })).rejects.toThrow()
  expect(library.snapshot('work')).toEqual(upgraded)
  library.remove('work', partner.id)
  const restarted = new VideoPetLibrary(path.join(root, 'data'))
  expect((await restarted.ensureRole('work', role)).pets.map(pet => pet.id)).toEqual(initial.map(pet => pet.id))
  expect((await restarted.ensureRole('work', role, true)).pets).toHaveLength(initial.length + 1)
})

test('writes the whole entry atomically while retaining identities, media, history and other profiles', async () => {
  const { root, library, second } = await fixture()
  const before = library.snapshot('work')
  const entry = second.entryId!
  const config = petCompatConfig(before.pets)
  expect(Object.keys(config)).toHaveLength(2)
  expect(config[entry].pets).toHaveLength(2)

  const selected = config[entry].pets.map((pet, index) => ({
    ...pet,
    name: 'renamed ' + index,
    size: index ? 420 : 650
  }))

  library.saveChatMemory('work', { [second.id]: [{ role: 'user', content: 'preserve me', ts: 1000 }] })
  const updated = library.replaceInstances('work', entry, selected)
  expect(updated.pets[0]).toEqual(before.pets[0])
  expect(updated.pets[1]).toMatchObject({
    id: second.id,
    chatSessionId: 'retained-chat',
    desktopOffscreen: true,
    settings: { name: 'renamed 0', width: 650 }
  })
  expect(updated.pets[2].settings.width).toBe(420)
  expect(updated.pets[1].clips).toEqual(before.pets[1].clips)
  const restarted = new VideoPetLibrary(path.join(root, 'data'))
  expect(restarted.snapshot('work').pets).toEqual(updated.pets)
  expect(restarted.chatMemory('work')).toEqual(library.chatMemory('work'))
  expect(restarted.snapshot('other').pets).toEqual([])
  expect(() => library.replaceInstances('work', entry, [selected[0], { ...selected[0], size: 800 }])).toThrow(
    PetConfigError
  )
  expect(() => library.replaceInstances('work', entry, [{ ...selected[0], id: before.pets[0].id }])).toThrow(
    'another entry'
  )
  expect(new VideoPetLibrary(path.join(root, 'data')).snapshot('work')).toEqual({ scope: 'work', pets: updated.pets })

  const expanded = library.replaceInstances('work', entry, [
    ...selected,
    { ...selected[0], id: 'new.cat', name: 'New' }
  ])

  const added = expanded.pets.at(-1)!
  expect(added).toMatchObject({ legacyId: 'new.cat', entryId: entry, settings: { width: 650 } })
  expect(added.id).not.toBe(second.id)
  expect(added.chatSessionId).toBeUndefined()
  expect(added.desktopPosition).toBeUndefined()
  const removed = library.replaceInstances('work', entry, [{ ...selected[0], id: 'new.cat', name: 'Only new' }])
  expect(removed.pets).toHaveLength(2)
  expect(removed.pets[1].id).toBe(added.id)
})

test('legacy HTTP configuration saves return grouped config and reject malformed or main-entry writes', async () => {
  const { library, second } = await fixture()
  let snapshot = library.snapshot('work')

  const host = new VideoPetCompatibility({
    snapshot: () => snapshot,
    lockChanged: () => {},
    execute: (action, _pet, body) => {
      if (action === 'pet-config') {
        try {
          snapshot = library.replaceInstances('work', body.entry, body.pets)
          host.sync()
        } catch (error) {
          return { ok: false, reason: error instanceof PetConfigError ? error.reason : 'generate-error' }
        }
      }

      return petCompatConfig(snapshot.pets)
    }
  })

  hosts.push(host)
  const url = await host.start(0)
  const config = await fetch(url + '/config').then(r => r.json())

  const post = (body: unknown) =>
    fetch(url + '/pet-config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(r => r.json())

  const saved = await post({
    entry: second.entryId,
    pets: config[second.entryId!].pets.map((pet: object) => ({ ...pet, size: 700 }))
  })

  expect(saved[second.entryId!].pets.map((pet: { size: number }) => pet.size)).toEqual([700, 700])
  expect(await post({ entry: 'main', pets: config.main.pets })).toMatchObject({ ok: false, reason: 'bad-request' })
  expect(await post({ entry: 'unknown', pets: config.main.pets })).toMatchObject({ ok: false, reason: 'unknown-entry' })
  expect(await post({ entry: second.entryId, pets: [] })).toMatchObject({ ok: false, reason: 'bad-request' })
  expect((await fetch(url + '/pet-config')).status).toBe(405)
  expect((await fetch(url + '/pet-config', { method: 'POST', body: '{bad' })).status).toBe(400)
  expect((await fetch(url + '/config').then(r => r.json()))[second.entryId!].pets[0].size).toBe(700)
})
