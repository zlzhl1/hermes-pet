import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { expect, test } from 'vitest'

import { checkVideoPetInstallation } from './video-pet-check'
import { VideoPetLibrary } from './video-pet-library'

test('offline check isolates profiles, counts shared video once and reports invalid headers without leaking paths', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hermes-pet-check-'))

  try {
    const library = new VideoPetLibrary(path.join(root, 'video-pets'))
    const source = path.join(root, 'private-pet.webm')
    const scope = JSON.stringify(['local', 'work'])
    await writeFile(path.join(root, 'index.html'), '')
    await writeFile(path.join(root, 'electron-preload.js'), '')
    await writeFile(
      source,
      Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('V_VP9'), Buffer.from([0x53, 0xc0, 0x81, 1])])
    )
    const pet = (await library.importVideo(scope, source)).pets[0]
    library.duplicate(scope, pet.id, 'Another private pet')
    expect(checkVideoPetInstallation(root, root, 'work')).toMatchObject({
      ok: true,
      pets: 2,
      desktop: 2,
      videos: 1,
      invalid: 0
    })
    expect(checkVideoPetInstallation(root, root, 'default')).toMatchObject({ ok: false, pets: 0, issues: ['no-pets'] })
    const video = library.mediaFile(new URL(pet.clips[0].url))!
    await writeFile(video, 'invalid')
    const report = checkVideoPetInstallation(root, root, 'work')
    expect(report).toMatchObject({ ok: false, invalid: 1, issues: ['invalid-webm'] })
    expect(JSON.stringify(report)).not.toContain('private')
    expect(JSON.stringify(report)).not.toContain(path.basename(root))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
