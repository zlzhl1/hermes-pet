import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { expect, test } from 'vitest'

import { VideoPetLibrary } from './video-pet-library'
import { normalizeVideoPetSpeech } from './video-pet-speech'

test('imports ordered images and speech settings, preserves changes on reimport and isolates profiles', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pet-speech-'))

  try {
    await mkdir(path.join(root, 'webm'))
    await mkdir(path.join(root, 'memes'))
    await writeFile(
      path.join(root, 'webm', 'idle.webm'),
      Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('V_VP9'), Buffer.from([0x53, 0xc0, 0x81, 1])])
    )

    const config = {
      pets: [{ id: 'one' }],
      animations: { idle: ['idle'] },
      voiceEnabled: true,
      voiceVolume: 0.3,
      whisperPrompt: 'A personal prompt',
      whisperModel: { provider: 'custom:pet-model', model: 'pet-small' },
      memes: {} as Record<string, string>
    }

    const configPath = path.join(root, 'config.json')
    await writeFile(configPath, JSON.stringify(config))
    const data = path.join(root, 'data')
    const library = new VideoPetLibrary(data)
    const first = (await library.importPack('a', configPath)).pets[0]
    expect(first.settings.speech).toMatchObject({
      whisperProvider: 'custom:pet-model',
      whisperModel: 'pet-small',
      voiceWhisperEnabled: false
    })
    library.update('a', first.id, { width: 710, speech: { ...first.settings.speech, voiceVolume: 0.7 } })
    library.position('a', first.id, { x: -900, y: 20 }, true)
    config.memes = { second: 'second description', first: 'first description', missing: 'not on disk', empty: '' }
    await writeFile(configPath, JSON.stringify(config))
    await writeFile(path.join(root, 'memes', 'second.png'), Buffer.from([1, 2, 3]))
    await writeFile(path.join(root, 'memes', 'first.png'), Buffer.from([4, 5, 6]))
    const result = await library.importPack('a', configPath)
    expect(result.pets).toHaveLength(1)
    const upgraded = result.pets[0]
    expect(upgraded.id).toBe(first.id)
    expect(upgraded.settings).toMatchObject({
      width: 710,
      speech: { voiceEnabled: true, voiceVolume: 0.7, whisperPrompt: 'A personal prompt' }
    })
    expect(upgraded.desktopPosition).toEqual({ x: -900, y: 20 })
    expect(upgraded.images?.map(image => image.name)).toEqual(['second', 'first'])
    await writeFile(path.join(root, 'memes', 'second.png'), Buffer.from([7, 8, 9]))
    config.memes.first = 'updated description'
    await writeFile(configPath, JSON.stringify(config))
    const refreshed = (await library.importPack('a', configPath)).pets[0]
    expect(refreshed.images![0].url).not.toBe(upgraded.images![0].url)
    expect(refreshed.images![1].url).toBe(upgraded.images![1].url)
    expect(refreshed.images![1].description).toBe('updated description')
    expect(refreshed.settings.width).toBe(710)
    const live = library.compatibilityConfig('a').main
    library.saveMainConfig('a', { pets: live.pets, memes: { ...config.memes, first: 'local caption' } })
    expect(library.snapshot('a').pets[0].images?.[1].description).toBe('local caption')
    config.memes.first = 'new pack caption'
    await writeFile(configPath, JSON.stringify(config))
    expect((await library.importPack('a', configPath)).pets[0].images?.[1].description).toBe('local caption')
    const restarted = new VideoPetLibrary(data)
    const saved = restarted.snapshot('a').pets[0]
    expect(await readFile(restarted.mediaFile(new URL(saved.images![0].url))!)).toEqual(Buffer.from([7, 8, 9]))
    expect(restarted.snapshot('b').pets).toEqual([])
    expect(restarted.mediaFile(new URL(saved.images![0].url.replace('.png', '.webm')))).toBeUndefined()
    expect(restarted.duplicate('a', saved.id, 'copy').pets[1].images).toEqual(saved.images)
    config.memes = {}
    await writeFile(configPath, JSON.stringify(config))
    const cleared = await restarted.importPack('a', configPath)
    expect(cleared.pets.every(pet => pet.images?.length === 0)).toBe(true)
    expect(cleared.pets[0].settings.width).toBe(710)
    expect(new VideoPetLibrary(data).snapshot('a').pets[0].images).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('partial updates preserve choices and reject non-finite speech settings', () => {
  const defaults = normalizeVideoPetSpeech({ voiceVolume: 0.7, whisperEnabled: true })
  expect(normalizeVideoPetSpeech({ voiceVolume: NaN, whisperIntervalSec: -1 }, defaults)).toMatchObject({
    voiceVolume: 0.7,
    whisperEnabled: true,
    whisperIntervalSec: 300
  })
})

test('legacy periods preserve numeric strings and use defaults for invalid timers', () => {
  expect(normalizeVideoPetSpeech({ whisperIntervalSec: '2', sleepTalkIntervalSec: 2147484 })).toMatchObject({
    whisperIntervalSec: 2,
    sleepTalkIntervalSec: 2147483
  })
  expect(normalizeVideoPetSpeech({ whisperIntervalSec: 0, sleepTalkIntervalSec: Infinity })).toMatchObject({
    whisperIntervalSec: 300,
    sleepTalkIntervalSec: 60
  })
})
