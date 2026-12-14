import { expect, test } from 'vitest'
import { petModelCatalog, isPetModelCatalog } from './video-pet-models'
test('old models catalogs retain only provider and model display identifiers', () => {
  const result = petModelCatalog({
    providers: [
      {
        slug: 'company',
        name: 'Company',
        models: ['model-a', 'model-b'],
        api_url: 'https://secret.example',
        key_env: 'SECRET_KEY',
        token: 'secret'
      },
      { slug: 'empty', name: 'Empty' }
    ]
  })
  expect(result).toEqual({
    providers: [
      {
        id: 'company',
        name: 'Company',
        models: [
          { id: 'model-a', name: 'model-a' },
          { id: 'model-b', name: 'model-b' }
        ]
      },
      { id: 'empty', name: 'Empty', models: [] }
    ]
  })
  expect(isPetModelCatalog(result)).toBe(true)
  expect(isPetModelCatalog({ providers: [null] })).toBe(false)
  expect(isPetModelCatalog({ providers: [{ id: 'x', name: 'x', models: [null] }] })).toBe(false)
  expect(() => petModelCatalog({})).toThrow('Invalid model catalog')
})

test('model catalog preserves the selected provider without exposing connection metadata', () => {
  const result = petModelCatalog({ provider: 'deepseek', token: 'secret', providers: [] })
  expect(result).toEqual({ provider: 'deepseek', providers: [] })
  expect(isPetModelCatalog(result)).toBe(true)
  expect(isPetModelCatalog({ providers: [], provider: 123 })).toBe(false)
})
