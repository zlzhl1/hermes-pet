import { afterEach, expect, test, vi } from 'vitest'
import { hermesApiAs } from '@/api/client'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { videoPetScope } from '@/store/video-pets'
import { connectVideoPetModels } from './video-pet-model-service'
vi.mock('@/api/client', async original => ({
  ...(await original<typeof import('@/api/client')>()),
  hermesApiAs: vi.fn(),
  resolveOwnerNow: (owner: unknown) => owner
}))
afterEach(() => {
  vi.clearAllMocks()
  $connection.set(null)
  $activeGatewayProfile.set('default')
})
test('models use the owning profile, fall back to configurable providers and discard switch-away results', async () => {
  $connection.set(null)
  $activeGatewayProfile.set('default')
  let request!: (scope: string, id: string) => void
  const finishModels = vi.fn(),
    stop = connectVideoPetModels({
      onModelsRequest: callback => {
        request = callback
        return () => {}
      },
      finishModels
    })
  const scope = videoPetScope(null, 'default')
  try {
    vi.mocked(hermesApiAs)
      .mockResolvedValueOnce({ providers: [] })
      .mockResolvedValueOnce({ providers: [{ slug: 'company', name: 'Company', models: ['m'], secret: 'omitted' }] })
    await request(scope, 'one')
    expect(hermesApiAs).toHaveBeenLastCalledWith(
      { connectionId: undefined, profile: 'default' },
      expect.objectContaining({ path: '/api/model/options?include_unconfigured=1&explicit_only=1' })
    )
    expect(finishModels).toHaveBeenCalledWith(scope, 'one', {
      ok: true,
      value: { providers: [{ id: 'company', name: 'Company', models: [{ id: 'm', name: 'm' }] }] }
    })
    let resolve!: (value: unknown) => void
    vi.mocked(hermesApiAs).mockImplementationOnce(
      () =>
        new Promise(r => {
          resolve = r
        })
    )
    const pending = request(scope, 'late')
    $activeGatewayProfile.set('other')
    $activeGatewayProfile.set('default')
    resolve({ providers: [] })
    await pending
    expect(finishModels).toHaveBeenCalledTimes(1)
  } finally {
    stop()
  }
})
