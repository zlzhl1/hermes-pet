import { expect, test } from 'vitest'
import { selectVideoPetBubble } from './video-pet-bubble-selection'
test('speech wins until expiry, then balance and environment; hover pins only its own bubble', () => {
  const speech = { id: 's', text: 'hi', expiresAt: 100 }
  const balance = { id: 'b', text: 'balance', expiresAt: 200 }
  const env = { id: 'e', text: 'weather', expiresAt: 300 }
  const pet = { utterance: speech, ambientBubbles: [balance, env] }
  expect(selectVideoPetBubble(pet, 99, true)).toBe(speech)
  expect(selectVideoPetBubble(pet, 101, true)).toBe(balance)
  expect(selectVideoPetBubble(pet, 101, true, 's')).toBe(speech)
  expect(selectVideoPetBubble(pet, 201, true, 'b')).toBe(balance)
  expect(selectVideoPetBubble(pet, 201, true)).toBe(env)
  expect(selectVideoPetBubble(pet, 301, true)).toBeUndefined()
})
test('a line restricted to the other surface does not hide local ambient content', () => {
  const env = { id: 'e', text: 'weather', expiresAt: 300 }
  expect(
    selectVideoPetBubble(
      { utterance: { id: 's', text: 'hi', expiresAt: 300, surface: 'web' }, ambientBubbles: [env] },
      0,
      true
    )
  ).toBe(env)
})
