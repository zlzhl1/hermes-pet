import { expect, test, vi } from 'vitest'
import { claimVideoPetAudio } from './video-pet-audio-slot'
test('new voices pause the previous player and stale cleanup cannot release a newer voice', () => {
  const a = { pause: vi.fn() } as unknown as HTMLAudioElement
  const b = { pause: vi.fn() } as unknown as HTMLAudioElement
  const c = { pause: vi.fn() } as unknown as HTMLAudioElement
  const releaseA = claimVideoPetAudio(a),
    releaseB = claimVideoPetAudio(b)
  expect(a.pause).toHaveBeenCalledTimes(1)
  releaseA()
  const releaseC = claimVideoPetAudio(c)
  expect(b.pause).toHaveBeenCalledTimes(1)
  releaseB()
  releaseC()
  const release = claimVideoPetAudio(a)
  expect(c.pause).not.toHaveBeenCalled()
  release()
})
