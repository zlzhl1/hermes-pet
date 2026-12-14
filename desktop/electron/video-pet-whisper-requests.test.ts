import { expect, test } from 'vitest'
import { PetWhisperRequests } from './video-pet-whisper-requests'

test('whisper receipts complete once and close cancels outstanding profile requests', async () => {
  const requests = new PetWhisperRequests()
  let first = ''
  const pending = requests.request(id => {
    first = id
  })
  requests.finish(first, { ok: true, text: 'hello', image: 'tea' })
  requests.finish(first, { ok: false, reason: 'late', message: 'late' })
  expect(await pending).toEqual({ ok: true, text: 'hello', image: 'tea' })
  const closing = requests.request(() => undefined)
  requests.close()
  expect(await closing).toMatchObject({ ok: false, reason: 'profile-inactive' })
  const controller = new AbortController()
  const aborted = requests.request(() => undefined, controller.signal)
  controller.abort()
  expect(await aborted).toMatchObject({ ok: false, reason: 'cancelled' })
})
