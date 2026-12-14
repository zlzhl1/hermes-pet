import { expect, test } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { VideoPetLibrary } from './video-pet-library'
import { applyLegacyPetHistory, scanLegacyPetHistory } from './video-pet-legacy-import'
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4AWMQCZj2HwADcAH6cOKX4gAAAABJRU5ErkJggg==',
  'base64'
)
const hash = createHash('sha256').update(png).digest('hex')
const image = { attachmentId: 'sha256:' + hash, mediaType: 'image/png', bytes: png.length, width: 1, height: 1 }
const pets = [{ id: 'uuid', entryId: 'main', legacyId: 'tea' }]
function setup() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pet-legacy-'))
  const source = path.join(root, 'original')
  mkdirSync(source)
  const file = path.join(source, 'memory.json')
  writeFileSync(
    file,
    JSON.stringify({
      main: {
        tea: {
          messages: [
            { role: 'user', content: 'picture', ts: 10, image },
            { role: 'assistant', content: 'tea time', ts: 10 }
          ]
        }
      }
    })
  )
  const library = new VideoPetLibrary(path.join(root, 'library'))
  const scope = JSON.stringify(['local', 'test'])
  const host = {
    memory: () => library.chatMemory(scope),
    dimensions: () => ({ width: 1, height: 1 }),
    backup: () => library.backupChatMemory(scope),
    saveImage: (value: Parameters<VideoPetLibrary['saveChatImage']>[1]) => library.saveChatImage(scope, value),
    saveMemory: (value: Parameters<VideoPetLibrary['saveChatMemory']>[1]) => library.saveChatMemory(scope, value)
  }
  return { root, source, file, library, scope, host, imagePath: path.join(source, hash + '.png') }
}
test('imports original history and image bytes with backup, stable identity, deduplication and profile isolation', async () => {
  const f = setup()
  try {
    f.library.saveChatMemory(f.scope, { existing: [{ role: 'user', content: 'keep', ts: 1 }] })
    writeFileSync(f.imagePath, png)
    const original = readFileSync(f.file)
    const result = applyLegacyPetHistory(await scanLegacyPetHistory(f.source, pets, f.host.memory()), f.host)
    expect(result).toMatchObject({ messages: 2, images: 1, duplicates: 0, missingImages: 0 })
    expect(JSON.parse(readFileSync(result.backup!, 'utf8'))).toEqual({
      existing: [{ role: 'user', content: 'keep', ts: 1 }]
    })
    expect(f.library.chatImage(f.scope, image.attachmentId)?.bytes).toEqual(png)
    expect(f.library.chatMemory(f.scope)).toMatchObject({
      uuid: [{ content: 'picture', image }, { content: 'tea time' }]
    })
    expect(readFileSync(f.file)).toEqual(original)
    expect(applyLegacyPetHistory(await scanLegacyPetHistory(f.source, pets, f.host.memory()), f.host)).toMatchObject({
      messages: 0,
      duplicates: 2
    })
    expect(f.library.chatMemory(JSON.stringify(['local', 'other']))).toBeUndefined()
  } finally {
    rmSync(f.root, { recursive: true, force: true })
  }
})
test('retains missing image references and repairs attachments on a later import without duplicating messages', async () => {
  const f = setup()
  try {
    expect(applyLegacyPetHistory(await scanLegacyPetHistory(f.source, pets, f.host.memory()), f.host)).toMatchObject({
      messages: 2,
      missingImages: 1
    })
    expect(f.library.chatImage(f.scope, image.attachmentId)).toBeUndefined()
    writeFileSync(f.imagePath, png)
    expect(applyLegacyPetHistory(await scanLegacyPetHistory(f.source, pets, f.host.memory()), f.host)).toMatchObject({
      messages: 0,
      duplicates: 2,
      images: 1,
      missingImages: 0
    })
    expect(f.library.chatImage(f.scope, image.attachmentId)?.bytes).toEqual(png)
  } finally {
    rmSync(f.root, { recursive: true, force: true })
  }
})
test('rejects changed source, corrupt attachments and concurrent destination changes before overwrite', async () => {
  const f = setup()
  try {
    const plan = await scanLegacyPetHistory(f.source, pets, f.host.memory())
    writeFileSync(f.file, '{}')
    expect(() => applyLegacyPetHistory(plan, f.host)).toThrow('source history changed')
    const empty = await scanLegacyPetHistory(f.source, pets, f.host.memory())
    f.library.saveChatMemory(f.scope, { uuid: [{ role: 'user', content: 'new', ts: 20 }] })
    expect(() => applyLegacyPetHistory(empty, f.host)).toThrow('history changed during preview')
    writeFileSync(
      f.file,
      JSON.stringify({ main: { tea: { messages: [{ role: 'user', content: 'image', ts: 30, image }] } } })
    )
    writeFileSync(f.imagePath, Buffer.from('corrupt'))
    const broken = await scanLegacyPetHistory(f.source, pets, f.host.memory())
    expect(() => applyLegacyPetHistory(broken, f.host)).toThrow()
    expect(f.library.chatMemory(f.scope)).toEqual({ uuid: [{ role: 'user', content: 'new', ts: 20 }] })
  } finally {
    rmSync(f.root, { recursive: true, force: true })
  }
})
