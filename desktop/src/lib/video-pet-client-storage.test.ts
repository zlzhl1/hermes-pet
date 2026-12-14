import { afterEach, expect, test } from 'vitest'
import { readPetClientExtensions, writePetClientExtensions } from './video-pet-client-storage'
afterEach(() => localStorage.clear())
test('page extension source and config persist within their profile and are removed explicitly', () => {
  const saved = { id: 'one', name: 'Page plugin', source: 'export function apply(){}', config: { label: 'original' } }
  writePetClientExtensions('a', [saved])
  saved.config.label = 'changed outside'
  expect(readPetClientExtensions('a')[0].config.label).toBe('original')
  expect(readPetClientExtensions('b')).toEqual([])
  writePetClientExtensions('a', [])
  expect(readPetClientExtensions('a')).toEqual([])
})
test('corrupt, duplicate and oversized records and full storage fail explicitly', () => {
  expect(() => readPetClientExtensions('a', { getItem: () => '{' })).toThrow()
  const saved = { id: 'one', name: 'Page plugin', source: 'export function apply(){}', config: {} }
  expect(() => writePetClientExtensions('a', [saved, saved])).toThrow('Invalid')
  expect(() => writePetClientExtensions('a', [{ ...saved, source: 'x'.repeat(1024 * 1024 + 1) }])).toThrow('Invalid')
  expect(() =>
    writePetClientExtensions('a', [saved], {
      setItem: () => {
        throw Error('quota exceeded')
      }
    })
  ).toThrow('quota exceeded')
  expect(readPetClientExtensions('a')).toEqual([])
})
