import { expect, test } from 'vitest'
import { PetCompatPlayback } from './video-pet-compat-playback'

test('receipts wait for actual playback reports and supersede a playing animation', async () => {
  let now = 100
  const playback = new PetCompatPlayback(() => now)
  const first = playback.create('pet', 'hello')
  expect(first.status).toBe('accepted')
  const wait = playback.wait(first.playbackId, ['playing'], 1000, new AbortController().signal)
  playback.report(first.playbackId, 'playing')
  expect(await wait).toMatchObject({ status: 'playing', matched: true })
  const second = playback.create('pet', 'bye')
  expect(playback.get(first.playbackId)).toMatchObject({ status: 'cancelled', reason: 'superseded' })
  expect(playback.report(first.playbackId, 'ended')).toBe('ignored')
  now = 200
  playback.report(second.playbackId, 'ended')
  expect(playback.get(second.playbackId)).toMatchObject({ status: 'ended', endedAt: 200 })
  now = 60_200
  expect(playback.get(second.playbackId)).toBeUndefined()
})

test('cancelling a wait preserves the media state and host shutdown cancels active media', async () => {
  const playback = new PetCompatPlayback()
  const record = playback.create('pet', 'hello')
  const controller = new AbortController()
  const pending = playback.wait(record.playbackId, ['ended'], 1000, controller.signal)
  controller.abort()
  expect(await pending).toMatchObject({ status: 'accepted', matched: false })
  expect(playback.report(record.playbackId, 'invented')).toBe('invalid')
  playback.close()
  expect(playback.get(record.playbackId)).toMatchObject({ status: 'cancelled', reason: 'host-closed' })
})
