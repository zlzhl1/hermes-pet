import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { VideoPetLibrary } from './video-pet-library'
import { applyLegacyPetDirectory, scanLegacyPetDirectory } from './video-pet-legacy-directory'
const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})
const video = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
  Buffer.from('V_VP9'),
  Buffer.from([0x53, 0xc0, 0x81, 1])
])
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pet-directory-'))
  roots.push(root)
  const pack = path.join(root, 'base'),
    source = path.join(root, 'old'),
    storage = path.join(root, 'library')
  await mkdir(path.join(pack, 'webm'), { recursive: true })
  await mkdir(path.join(source, 'pet'), { recursive: true })
  await writeFile(path.join(pack, 'webm', 'idle.webm'), video)
  const config = {
    animations: { idle: ['idle'], categories: [] },
    voiceVolume: 1,
    pets: [
      {
        id: 'tea',
        name: 'Tea',
        size: 462,
        sizePercent: 20,
        balanceEnabled: false,
        display: 'both',
        position: { corner: 'bottom-right', marginX: 12, marginY: 12 }
      }
    ]
  }
  await writeFile(path.join(pack, 'config.jsonc'), JSON.stringify(config))
  const library = new VideoPetLibrary(storage),
    scope = 'work'
  await library.importPack(scope, path.join(pack, 'config.jsonc'))
  await writeFile(
    path.join(source, 'main-config.jsonc'),
    '// old settings\n' + JSON.stringify({ voiceVolume: 0.4, pets: [{ id: 'tea', size: 650 }] })
  )
  await writeFile(path.join(source, 'main-config.json'), '{old file is ignored')
  for (const [entry, extra] of [
    ['cat', {}],
    ['bird', { voiceVolume: 0.2 }]
  ] as const) {
    await mkdir(path.join(source, 'pet', entry + '-animation', 'webm'), { recursive: true })
    await writeFile(path.join(source, 'pet', entry + '-animation', 'webm', 'idle.webm'), video)
    await writeFile(
      path.join(source, 'pet', entry + '-config.jsonc'),
      JSON.stringify({ pets: [{ id: entry, name: entry, size: 360 }], ...extra })
    )
  }
  await writeFile(path.join(source, 'pet', 'broken-config.json'), '{ invalid')
  await writeFile(
    path.join(source, 'memory.json'),
    JSON.stringify({
      main: { tea: { messages: [{ role: 'user', content: 'remember tea', ts: 1 }] } },
      cat: { cat: { messages: [{ role: 'assistant', content: 'cat history', ts: 2 }] } }
    })
  )
  await writeFile(
    path.join(source, 'todos.json'),
    JSON.stringify({ version: 1, todos: [{ id: 'one', text: 'tea task', done: false }] })
  )
  await writeFile(
    path.join(source, 'notes.json'),
    JSON.stringify({
      version: 1,
      notes: [{ id: 'note', title: 'Tea', body: 'note body', todoId: 'one', isPinned: true, isArchived: false }]
    })
  )
  return { root, source, storage, library, scope }
}
const dimensions = () => ({ width: 1, height: 1 })
test('migrates a complete old directory, preserves per-pack overrides, backs up, merges history and keeps repeated imports idempotent', async () => {
  const f = await fixture(),
    mainId = f.library.snapshot(f.scope).pets[0].id
  const original = await readFile(path.join(f.source, 'main-config.jsonc'))
  const plan = await scanLegacyPetDirectory(f.source, f.library, f.scope)
  expect(plan.packs).toHaveLength(2)
  expect(plan.issues).toHaveLength(1)
  expect(f.library.snapshot(f.scope).pets).toHaveLength(1)
  const result = await applyLegacyPetDirectory(plan, f.library, dimensions, () => {})
  expect(result).toMatchObject({
    packs: 2,
    kept: 0,
    main: true,
    organizer: { todos: 1, notes: 1 },
    history: { messages: 2 }
  })
  expect(JSON.parse(await readFile(path.join(result.backup, 'pets.json'), 'utf8'))).toHaveLength(1)
  const pets = f.library.snapshot(f.scope).pets,
    cat = pets.find(p => p.entryId === 'cat')!,
    bird = pets.find(p => p.entryId === 'bird')!
  expect(pets.find(p => p.id === mainId)?.settings.width).toBe(650)
  expect(cat.settings.speech?.voiceVolume).toBe(0.4)
  expect(bird.settings.speech?.voiceVolume).toBe(0.2)
  expect(f.library.chatMemory(f.scope)).toMatchObject({
    [cat.id]: [{ content: 'cat history' }],
    [mainId]: [{ content: 'remember tea' }]
  })
  expect(f.library.organizer(f.scope).notes[0].todoId).toBe('dsh:one')
  f.library.update(f.scope, mainId, { width: 720 })
  f.library.update(f.scope, cat.id, { width: 520 })
  const repeat = await applyLegacyPetDirectory(
    await scanLegacyPetDirectory(f.source, f.library, f.scope),
    f.library,
    dimensions,
    () => {}
  )
  expect(repeat).toMatchObject({ packs: 0, kept: 2, main: false, history: { messages: 0, duplicates: 2 } })
  const reopened = new VideoPetLibrary(f.storage)
  expect(reopened.snapshot(f.scope).pets.map(p => p.id)).toEqual(pets.map(p => p.id))
  expect(reopened.snapshot(f.scope).pets.find(p => p.id === mainId)?.settings.width).toBe(720)
  expect(reopened.snapshot(f.scope).pets.find(p => p.id === cat.id)?.settings.width).toBe(520)
  expect(reopened.snapshot('other').pets).toEqual([])
  expect(await readFile(path.join(f.source, 'main-config.jsonc'))).toEqual(original)
  expect((await readdir(f.storage)).some(name => name.startsWith('.pet-import-'))).toBe(false)
})
test('rejects changed sources and concurrent destination edits without publishing a partial import', async () => {
  const f = await fixture(),
    pet = f.library.snapshot(f.scope).pets[0]
  let plan = await scanLegacyPetDirectory(f.source, f.library, f.scope)
  await writeFile(path.join(f.source, 'main-config.jsonc'), JSON.stringify({ pets: [{ id: 'tea', size: 680 }] }))
  await expect(applyLegacyPetDirectory(plan, f.library, dimensions, () => {})).rejects.toThrow('Source changed')
  plan = await scanLegacyPetDirectory(f.source, f.library, f.scope)
  let checks = 0
  await expect(
    applyLegacyPetDirectory(plan, f.library, dimensions, () => {
      if (++checks === 3) f.library.update(f.scope, pet.id, { width: 730 })
    })
  ).rejects.toThrow('Pet data changed during import')
  expect(f.library.snapshot(f.scope).pets).toHaveLength(1)
  expect(f.library.snapshot(f.scope).pets[0].settings.width).toBe(730)
  expect(f.library.chatMemory(f.scope)).toBeUndefined()
  expect(f.library.organizer(f.scope).todos).toEqual([])
})
test('a video import failure leaves current settings, history and organizer untouched', async () => {
  const f = await fixture(),
    before = f.library.snapshot(f.scope)
  const plan = await scanLegacyPetDirectory(f.source, f.library, f.scope)
  await writeFile(path.join(f.source, 'pet', 'cat-animation', 'webm', 'idle.webm'), 'not a transparent video')
  await expect(applyLegacyPetDirectory(plan, f.library, dimensions, () => {})).rejects.toThrow()
  expect(f.library.snapshot(f.scope)).toEqual(before)
  expect(f.library.chatMemory(f.scope)).toBeUndefined()
  expect(f.library.organizer(f.scope).todos).toEqual([])
  expect((await readdir(f.storage)).some(name => name.startsWith('.pet-import-'))).toBe(false)
})

test('complete directory migration preserves hand-edited animation pools and sleep/action metadata', async () => {
  const f = await fixture()
  await writeFile(
    path.join(f.source, 'main-config.jsonc'),
    JSON.stringify({
      pets: [{ id: 'tea', size: 650 }],
      animations: {
        idle: ['idle'],
        clicks: ['idle'],
        drag: ['idle'],
        impacts: ['idle'],
        categories: [{ id: 'Remembered action', actions: ['idle'], noMirror: true, weight: 8 }],
        sleep: [{ start: ['idle'], loop: ['idle'], end: ['idle'] }]
      },
      custom: { retained: 'original advanced field' }
    })
  )
  const plan = await scanLegacyPetDirectory(f.source, f.library, f.scope)
  await applyLegacyPetDirectory(plan, f.library, dimensions, () => {})
  const main = f.library.snapshot(f.scope).pets.find(pet => pet.entryId === 'main')!
  expect(main.cues).toMatchObject({ click: ['idle'], drag: ['idle'], impact: ['idle'] })
  expect(main.actionGroups).toMatchObject([{ name: 'Remembered action', noMirror: true, weight: 8 }])
  expect(main.sleepProfiles).toHaveLength(1)
  expect(f.library.compatibilityConfig(f.scope).main.custom).toEqual({ retained: 'original advanced field' })
  expect(new VideoPetLibrary(f.storage).snapshot(f.scope)).toEqual(f.library.snapshot(f.scope))
})
