import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { build } from 'esbuild'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'

import { VideoPetLibrary } from './video-pet-library'
import { exportVideoPetPack } from './video-pet-pack-export'
beforeAll(async () => {
  const player = await build({
    entryPoints: [path.join(import.meta.dirname,'video-pet-browser.ts')],
    bundle: true,
    write: false,
    platform: 'browser'
  })

  vi.stubGlobal('__VIDEO_PET_PLAYER__', player.outputFiles[0].text)
  vi.stubGlobal('__VIDEO_PET_LICENSE__', await readFile(path.join(import.meta.dirname,'../DSH-PET-LICENSE.txt'), 'utf8'))
})
afterAll(() => vi.unstubAllGlobals())
const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true })
  }
})

test('export and reimport preserve actions, shared instances, sizes and resources without secrets or history', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hermes-pack-export-'))
  roots.push(root)
  await mkdir(path.join(root, 'webm'))
  await mkdir(path.join(root, 'fonts'))
  await mkdir(path.join(root, 'sound'))

  const video = Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.from('V_VP9'),
    Buffer.from([0x53, 0xc0, 0x81, 1])
  ])

  await writeFile(path.join(root, 'webm', 'idle.webm'), video)
  await writeFile(path.join(root, 'webm', 'wave.webm'), video)
  await writeFile(path.join(root, 'fonts', 'test.woff2'), 'font fixture')
  await writeFile(path.join(root, 'sound', 'click.wav'), 'sound fixture')

  const config = {
    pets: [
      { id: 'first', size: 650 },
      { id: 'second', size: 360 }
    ],
    animations: { idle: ['idle'], clicks: ['wave'] },
    memory: { provider: 'powercontext', powercontext: { token: 'private-memory-token' } },
    extension: { apiKey: 'private-extension-key' }
  }

  await writeFile(path.join(root, 'config.jsonc'), JSON.stringify(config))
  const library = new VideoPetLibrary(path.join(root, 'data'))
  const initial = await library.importPack('owner', path.join(root, 'config.jsonc'))

  const folder = await exportVideoPetPack(library, 'owner', initial.pets[0].id, root, {
    author: 'Test author',
    source: 'Own work',
    license: 'Test only'
  })

  const exported = await readFile(path.join(folder, 'config.jsonc'), 'utf8')
  const page = await readFile(path.join(folder, 'index.html'), 'utf8')
  expect(page).not.toContain('private-memory-token')
  expect(page).toContain('player.js')
  expect(exported).not.toContain('private-memory-token')
  expect(exported).not.toContain('private-extension-key')

  const reimported = await new VideoPetLibrary(path.join(root, 'other-data')).importPack(
    'other',
    path.join(folder, 'config.jsonc')
  )

  expect(reimported.pets.map(pet => pet.settings.width)).toEqual([650, 360])
  expect(reimported.pets[0].cues).toEqual(initial.pets[0].cues)
  expect(reimported.pets[0].resources?.map(resource => resource.name)).toEqual(
    initial.pets[0].resources?.map(resource => resource.name)
  )
  const manifest = JSON.parse(await readFile(path.join(folder, 'provenance.json'), 'utf8'))
  expect(manifest.provenance.author).toBe('Test author')
  expect(manifest.licenseVerified).toBe(false)

  for (const item of manifest.files) {
    expect(
      createHash('sha256')
        .update(await readFile(path.join(folder, item.path)))
        .digest('hex')
    ).toBe(item.sha256)
  }

  expect(await readdir(folder)).not.toContain('history.json')
  await expect(
    exportVideoPetPack(library, 'other-profile', initial.pets[0].id, root, { author: '', source: '', license: '' })
  ).rejects.toThrow('not found')

  const second = await exportVideoPetPack(library, 'owner', initial.pets[0].id, root, {
    author: '',
    source: '',
    license: ''
  })

  expect(second).not.toBe(folder)
  expect(await readFile(path.join(folder, 'config.jsonc'), 'utf8')).toBe(exported)
})

test('adding animations retains shared role identity, history and size, and invalid batches leave no new files', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hermes-add-clips-'))
  roots.push(root)

  const video = Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.from('V_VP9'),
    Buffer.from([0x53, 0xc0, 0x81, 1])
  ])

  const idle = path.join(root, 'idle.webm'),
    wave = path.join(root, 'wave.webm'),
    broken = path.join(root, 'bad.webm')

  await writeFile(idle, video)
  await writeFile(wave, video)
  await writeFile(broken, 'not alpha')
  const library = new VideoPetLibrary(path.join(root, 'data'))
  const first = (await library.importVideo('owner', idle)).pets[0]
  library.update('owner', first.id, { width: 650 })
  library.duplicate('owner', first.id, 'Second')
  const before = library.snapshot('owner')
  const history = { fixture: 'unchanged private conversation' }
  await writeFile(path.join(library.legacyImportDirectory('owner'), 'chat.json'), JSON.stringify(history))
  const inventory = async () => (await readdir(library.legacyImportDirectory('owner'), { recursive: true })).sort()
  const oldFiles = await inventory()
  await expect(library.addClips('owner', first.id, [wave, broken])).rejects.toThrow('VP9 WebM')
  expect(await inventory()).toEqual(oldFiles)
  expect(library.snapshot('owner')).toEqual(before)
  const after = await library.addClips('owner', first.id, [wave])
  expect(after.pets.map(pet => pet.id)).toEqual(before.pets.map(pet => pet.id))

  for (const pet of after.pets) {
    expect(pet.settings.width).toBe(650)
    expect(pet.clips.map(clip => clip.name)).toEqual(['idle', 'wave'])
    expect(pet.actionGroups).toContainEqual({ name: 'wave', clips: ['wave'], weight: 0, noMirror: false })
  }

  expect(library.chatMemory('owner')).toEqual(history)
  const restarted = new VideoPetLibrary(path.join(root, 'data'))
  expect(restarted.snapshot('owner').pets[0].actionGroups).toEqual(after.pets[0].actionGroups)
  await expect(library.addClips('owner', first.id, [wave])).rejects.toThrow('already exists')
  const folder = await exportVideoPetPack(library, 'owner', first.id, root, { author: '', source: '', license: '' })
  const restored = await restarted.importPack('new', path.join(folder, 'config.jsonc'))
  expect(restored.pets[0].actionGroups).toEqual(after.pets[0].actionGroups)
})
