import { expect, test } from 'vitest'
import { petVoiceEvent } from './video-pet-voice'

test('holds through synthesis, releases for 1500ms, and ignores old or duplicate receipts', () => {
  const speech = { id: 'line', text: 'hello', expiresAt: 10000 }
  const first = petVoiceEvent(speech, { utteranceId: 'line', requestId: 'first', phase: 'prepare' }, 1000)!
  expect(first.expiresAt).toBe(51000)
  expect(petVoiceEvent(first, { utteranceId: 'line', requestId: 'first', phase: 'prepare' }, 2000)).toBe(first)
  const second = petVoiceEvent(
    first,
    { utteranceId: 'line', requestId: 'second', phase: 'prepare', manual: true },
    3000
  )!
  expect(petVoiceEvent(second, { utteranceId: 'line', requestId: 'first', phase: 'release' }, 4000)).toBe(second)
  const ended = petVoiceEvent(second, { utteranceId: 'line', requestId: 'second', phase: 'release' }, 5000)!
  expect(ended.expiresAt).toBe(6500)
  expect(petVoiceEvent(ended, { utteranceId: 'line', requestId: 'second', phase: 'release' }, 6000)).toBe(ended)
})

test('a timed-out or cleared bubble is not revived by late events, but explicit reading can replay it', () => {
  const speech = { id: 'line', text: 'hello', expiresAt: 1000, audioRequestId: 'old', audioHolding: true }
  expect(petVoiceEvent(speech, { utteranceId: 'line', requestId: 'old', phase: 'release' }, 2000)).toBe(speech)
  expect(petVoiceEvent(speech, { utteranceId: 'line', requestId: 'new', phase: 'prepare' }, 2000)).toBe(speech)
  expect(
    petVoiceEvent(speech, { utteranceId: 'line', requestId: 'new', phase: 'prepare', manual: true }, 2000)?.expiresAt
  ).toBe(52000)
  expect(petVoiceEvent(undefined, { utteranceId: 'line', requestId: 'old', phase: 'release' }, 2000)).toBeUndefined()
})
