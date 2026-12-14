import { expect, test } from 'vitest'
import { PetPageVisibility } from './video-pet-page-visibility'
test('web visibility expires after three heartbeats, resets per profile and rejects a clock rollback', () => {
  const state = new PetPageVisibility()
  expect(state.deadline(1000)).toBe(0)
  state.report(true, 1000)
  expect(state.deadline(60999)).toBe(61000)
  expect(state.deadline(61000)).toBe(0)
  state.report(true, 200000)
  expect(state.deadline(199999)).toBe(0)
  state.report(false, 200001)
  expect(state.deadline(200002)).toBe(0)
  state.report(true, 300000)
  state.reset()
  expect(state.deadline(300001)).toBe(0)
})
