import { expect, test } from 'vitest'

import { createRoleVM, type RoleProgram, safeRoleMenu } from './video-pet-plugin'

const example: RoleProgram = {
  api: 1, key: 'example', version: '1.0.0',
  source: `globalThis.createPetPlugin = ({ name }, saved) => {
    let count = Number(saved)
    return event => event === 'next'
      ? { clip: name, storage: String(++count) }
      : { names: [typeof document, typeof process, typeof require, typeof fetch, typeof localStorage] }
  }`
}

test('role programs have isolated state and no ambient host APIs', async () => {
  const left = await createRoleVM(example, { name: 'left' }, '3')
  const right = await createRoleVM(example, { name: 'right' })

  try {
    expect(left.send('mount').names).toEqual(Array(5).fill('undefined'))
    expect(left.send('next')).toEqual({ clip: 'left', storage: '4' })
    expect(right.send('next')).toEqual({ clip: 'right', storage: '1' })
    expect(left.send('next').storage).toBe('5')
  } finally {
    left.dispose()
    right.dispose()
  }
})

test('rejects incompatible plugins and interrupts runaway handlers', async () => {
  await expect(createRoleVM({ ...example, source: 'this is not valid' }, {})).rejects.toThrow()
  const session = await createRoleVM({ ...example, source: 'globalThis.createPetPlugin = () => () => { while(true){} }' }, {})

  try {
    expect(() => session.send('next')).toThrow()
  } finally {
    session.dispose()
  }
})

test('only label, command and bounded submenus cross the native menu boundary', () => {
  const leaf = { label: 'Play', command: 'play', role: 'quit', accelerator: 'Ctrl+Q' }
  expect(safeRoleMenu([leaf])).toEqual([{ label: 'Play', command: 'play' }])
  expect(safeRoleMenu(Array(200).fill(leaf))).toHaveLength(160)
})
