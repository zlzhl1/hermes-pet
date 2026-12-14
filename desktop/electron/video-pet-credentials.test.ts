import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { PetCredentials } from './video-pet-credentials'

test('pet credential references remain profile scoped and persist with the desktop codec', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pet-credentials-'))
  const codec = {
    encrypt: (value: string) => ({ encoding: 'test', value: Buffer.from(value).toString('base64') }),
    decrypt: (value: unknown) => Buffer.from((value as { value: string }).value, 'base64').toString()
  }
  const store = new PetCredentials(root, codec)
  try {
    expect(store.set('one', 'DEEPSEEK_API_KEY', 'private-one')).toEqual(['DEEPSEEK_API_KEY'])
    expect(store.set('two', 'DEEPSEEK_API_KEY', 'private-two')).toEqual(['DEEPSEEK_API_KEY'])
    expect(store.resolve('one', 'DEEPSEEK_API_KEY')).toBe('private-one')
    expect(store.resolve('two', 'DEEPSEEK_API_KEY')).toBe('private-two')
    expect(store.resolve('three', 'DEEPSEEK_API_KEY')).toBeUndefined()
    expect(readdirSync(root).every(file => !readFileSync(path.join(root, file), 'utf8').includes('private-'))).toBe(
      true
    )
    const reopened = new PetCredentials(root, codec)
    expect(reopened.references('one')).toEqual(['DEEPSEEK_API_KEY'])
    expect(reopened.resolve('one', 'DEEPSEEK_API_KEY')).toBe('private-one')
    expect(() => store.set('one', '../outside', 'secret')).toThrow('Invalid credential reference')
    expect(() => store.set('one', '__proto__', 'secret')).toThrow('Invalid credential reference')
    const failing = new PetCredentials(root, {
      ...codec,
      encrypt: () => {
        throw Error('keychain unavailable')
      }
    })
    expect(() => failing.set('one', 'DEEPSEEK_API_KEY', 'replacement')).toThrow('keychain unavailable')
    expect(reopened.resolve('one', 'DEEPSEEK_API_KEY')).toBe('private-one')
    expect(store.set('one', 'DEEPSEEK_API_KEY', '')).toEqual([])
    expect(store.resolve('two', 'DEEPSEEK_API_KEY')).toBe('private-two')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
