import { afterEach, expect, test, vi } from 'vitest'
import { hermesApiAs } from '@/api/client'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { videoPetScope } from '@/store/video-pets'
import { connectVideoPetChat } from './video-pet-chat-service'
import type { VideoPetBridge } from '../../electron/video-pet-types'
vi.mock('@/api/client', async importOriginal => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  hermesApiAs: vi.fn(),
  resolveOwnerNow: (owner: unknown) => owner
}))
afterEach(() => vi.clearAllMocks())
test('chat relay binds the requesting profile and discards a response after switching away and back', async () => {
  $connection.set(null)
  $activeGatewayProfile.set('default')
  let receive!: Parameters<VideoPetBridge['onChatRequest']>[0]
  const finishChat = vi.fn()
  const stop = connectVideoPetChat({
    onChatRequest: callback => {
      receive = callback
      return () => {}
    },
    finishChat
  } as Pick<VideoPetBridge, 'onChatRequest' | 'finishChat'>)
  const scope = videoPetScope(null, 'default')
  try {
    vi.mocked(hermesApiAs).mockResolvedValue({ ok: true, text: 'words' })
    await receive(scope, 'one', { system: 'pet persona', history: [], userText: 'hello', pool: [], actions: [] })
    expect(finishChat).toHaveBeenCalledWith(scope, 'one', { ok: true, value: { ok: true, text: 'words' } })
    expect(hermesApiAs).toHaveBeenCalledWith(
      expect.objectContaining({ profile: 'default' }),
      expect.objectContaining({
        path: '/api/pets/chat',
        body: expect.objectContaining({ system: 'pet persona', user_text: 'hello' })
      })
    )
    let resolve!: (value: unknown) => void
    vi.mocked(hermesApiAs).mockImplementation(
      () =>
        new Promise(done => {
          resolve = done
        })
    )
    const pending = receive(scope, 'two', { system: '', history: [], userText: 'hello', pool: [], actions: [] })
    $activeGatewayProfile.set('other')
    $activeGatewayProfile.set('default')
    resolve({ ok: true, text: 'late' })
    await pending
    expect(finishChat).toHaveBeenCalledTimes(1)
  } finally {
    stop()
  }
})
