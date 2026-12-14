import { expect, test } from 'vitest'
import { mergeLegacyPetHistory } from './video-pet-legacy-history'
const pets = [{ id: 'uuid', entryId: 'main', legacyId: 'tea' }]
const pair = [
  { role: 'user', content: 'hi', ts: 10 },
  { role: 'assistant', content: 'hello', ts: 10, meme: 'tea' }
]
test('maps old package/instance identity, preserves complete rounds and deduplicates a second import', () => {
  const raw = { main: { tea: { messages: pair } } }
  const first = mergeLegacyPetHistory(raw, pets, undefined)
  expect(first).toMatchObject({ added: 2, duplicates: 0, orphanPets: 0, issues: [] })
  expect(first.memory.uuid).toEqual(pair)
  const again = mergeLegacyPetHistory(raw, pets, first.memory)
  expect(again).toMatchObject({ added: 0, duplicates: 2 })
  expect(again.memory.uuid).toEqual(pair)
})
test('preserves deleted pets as stable orphan histories and keeps valid groups when another is broken', () => {
  const raw = { main: { gone: { messages: pair }, broken: { messages: [{ role: 'user', ts: 4 }] } } }
  const first = mergeLegacyPetHistory(raw, pets, undefined)
  expect(first.added).toBe(2)
  expect(first.orphanPets).toBe(1)
  expect(first.issues).toHaveLength(1)
  const id = Object.keys(first.memory)[0]
  expect(id).toMatch(/^legacy-[a-f0-9]{64}$/)
  expect(mergeLegacyPetHistory(raw, pets, first.memory).memory[id]).toEqual(pair)
})
test('does not overwrite newer messages or guess ambiguous identities and retains image references', () => {
  const image = { attachmentId: 'sha256:' + 'a'.repeat(64), mediaType: 'image/png', bytes: 80, width: 2, height: 2 }
  const raw = { main: { tea: { messages: [{ ...pair[0], image }] } } }
  const imported = mergeLegacyPetHistory(raw, pets, undefined)
  expect(imported.images).toEqual([image])
  const conflict = mergeLegacyPetHistory(raw, pets, { uuid: [{ ...pair[0], content: 'edited' }] })
  expect(conflict.memory.uuid[0].content).toBe('edited')
  expect(conflict.issues).toHaveLength(1)
  const ambiguous = mergeLegacyPetHistory(
    { other: raw.main },
    [...pets, { id: 'second', legacyId: 'tea', entryId: 'else' }],
    undefined
  )
  expect(ambiguous.added).toBe(0)
  expect(ambiguous.issues[0]).toContain('ambiguous')
})
