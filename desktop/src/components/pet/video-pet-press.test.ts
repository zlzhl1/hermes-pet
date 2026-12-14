import { expect, test } from 'vitest'
import { videoPetPress } from './video-pet-press'
test('second press arms before release, triple click does not arm twice, and a slower click starts a new pair', () => {
  const first = videoPetPress(undefined, 100)
  expect(first.sling).toBe(false)
  const second = videoPetPress(first.next, 250)
  expect(second.sling).toBe(true)
  expect(videoPetPress(second.next, 300).sling).toBe(false)
  expect(videoPetPress(first.next, 300).sling).toBe(false)
})
