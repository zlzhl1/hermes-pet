import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { PetCredentials } from './video-pet-credentials'
import { rewritePetCredentials } from './video-pet-credential-migration'
interface Envelope {
  encoding: string
  value: string
}
test('encryption preference rewrites all pet profiles without exposing values or losing other encodings', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pet-credentials-migrate-'))
  const codec = {
    encrypt: (value: string) => ({ encoding: 'plain', value }),
    decrypt: (raw: unknown) => (raw as Envelope).value
  }
  const store = new PetCredentials(root, codec)
  const files = () => readdirSync(root).map(name => readFileSync(path.join(root, name), 'utf8'))
  try {
    store.set('one', 'KEY', 'first')
    store.set('two', 'KEY', 'second')
    const before = files()
    expect(() =>
      rewritePetCredentials(
        root,
        () => true,
        value => {
          if ((value as Envelope).value === 'second') throw Error('keychain unavailable')
          return { encoding: 'safeStorage', value: 'encrypted' }
        }
      )
    ).toThrow('keychain unavailable')
    expect(files()).toEqual(before)
    expect(
      rewritePetCredentials(
        root,
        value => (value as Envelope).encoding === 'plain',
        value => ({ encoding: 'safeStorage', value: Buffer.from((value as Envelope).value).toString('base64') })
      )
    ).toBe(true)
    expect(files().every(text => !text.includes('first') && !text.includes('second'))).toBe(true)
    expect(
      rewritePetCredentials(
        root,
        value => (value as Envelope).encoding === 'safeStorage',
        value => ({ encoding: 'plain', value: Buffer.from((value as Envelope).value, 'base64').toString() })
      )
    ).toBe(true)
    expect(store.resolve('one', 'KEY')).toBe('first')
    expect(store.resolve('two', 'KEY')).toBe('second')
    expect(
      rewritePetCredentials(
        root,
        value => (value as Envelope).encoding === 'safeStorage',
        value => value
      )
    ).toBe(false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
