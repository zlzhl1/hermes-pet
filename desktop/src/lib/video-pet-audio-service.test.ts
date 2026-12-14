import { afterEach, expect, test, vi } from 'vitest'
import { hermesApiAs } from '@/api/client'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { videoPetScope } from '@/store/video-pets'
import { connectVideoPetAudio } from './video-pet-audio-service'
import type { VideoPetBridge } from '../../electron/video-pet-types'
vi.mock('@/api/client', async importOriginal => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  hermesApiAs: vi.fn(),
  resolveOwnerNow: (owner: unknown) => owner
}))
afterEach(() => vi.clearAllMocks())
test('audio relay binds the requesting profile and discards a response after switching away and back', async () => {
  $connection.set(null)
  $activeGatewayProfile.set('default')
  let receive!: Parameters<VideoPetBridge['onAudioRequest']>[0]
  const finishAudio = vi.fn()
  const stop = connectVideoPetAudio({
    onAudioRequest: callback => {
      receive = callback
      return () => {}
    },
    finishAudio
  } as Pick<VideoPetBridge, 'onAudioRequest' | 'finishAudio'>)
  const scope = videoPetScope(null, 'default')
  try {
    vi.mocked(hermesApiAs).mockResolvedValue({ transcript: 'words' })
    await receive(scope, 'one', { action: 'hear', dataUrl: 'data:audio/wav;base64,YQ==' })
    expect(finishAudio).toHaveBeenCalledWith(scope, 'one', { ok: true, value: 'words' })
    expect(hermesApiAs).toHaveBeenCalledWith(
      expect.objectContaining({ profile: 'default' }),
      expect.objectContaining({ path: '/api/audio/transcribe' })
    )
    let resolve!: (value: unknown) => void
    vi.mocked(hermesApiAs).mockImplementation(
      () =>
        new Promise(done => {
          resolve = done
        })
    )
    const pending = receive(scope, 'two', { action: 'speak', text: 'hello', voice: '' })
    $activeGatewayProfile.set('other')
    $activeGatewayProfile.set('default')
    resolve({ data_url: 'late' })
    await pending
    expect(finishAudio).toHaveBeenCalledTimes(1)
  } finally {
    stop()
  }
})
