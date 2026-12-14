import { expect, test, vi } from 'vitest'
import { VideoPetProviders } from './video-pet-providers'
test('balance providers receive only their declared credential or account capability', async () => {
  const resolveKey = vi.fn(async (reference: string) => (reference === 'BOUND_KEY' ? 'test-secret' : undefined))
  const resolveAccount = vi.fn(async () => ({ balance: '20' }))
  const providers = new VideoPetProviders(undefined, { resolveKey, resolveAccount })
  const response = (provider: string) => ({
    ok: true,
    provider,
    shape: 'points',
    data: { total: '10', unit: 'points' }
  })
  const fetchBound = vi.fn(async (input: { provider: string; key: string; resolveAccount?: () => Promise<unknown> }) =>
    response(input.provider)
  )
  const fetchMissing = vi.fn()
  const fetchAccount = vi.fn(
    async (input: { provider: string; key: string; resolveAccount?: () => Promise<unknown> }) => {
      await input.resolveAccount!()
      return response(input.provider)
    }
  )
  const fetchOwn = vi.fn(async (input: { provider: string; key: string; resolveAccount?: () => Promise<unknown> }) =>
    response(input.provider)
  )
  providers.balance.register({
    id: 'bound',
    name: 'Bound',
    credential: { mode: 'ref', ref: 'BOUND_KEY' },
    fetch: fetchBound
  })
  providers.balance.register({
    id: 'missing',
    name: 'Missing',
    credential: { mode: 'ref', ref: 'ABSENT' },
    fetch: fetchMissing
  })
  providers.balance.register({ id: 'account', name: 'Account', credential: { mode: 'none' }, fetch: fetchAccount })
  providers.balance.register({ id: 'own', name: 'Own', fetch: fetchOwn })
  try {
    expect(await providers.queryBalance('bound')).toMatchObject({ ok: true })
    expect(fetchBound.mock.calls[0][0]).toMatchObject({ key: 'test-secret' })
    expect(fetchBound.mock.calls[0][0]).not.toHaveProperty('resolveAccount')
    expect(await providers.queryBalance('missing')).toMatchObject({ reason: 'credential-missing' })
    expect(fetchMissing).not.toHaveBeenCalled()
    expect(await providers.queryBalance('account')).toMatchObject({ ok: true })
    expect(fetchAccount.mock.calls[0][0].key).toBe('')
    expect(resolveAccount).toHaveBeenCalledOnce()
    expect(await providers.queryBalance('own')).toMatchObject({ ok: true })
    expect(fetchOwn.mock.calls[0][0]).not.toHaveProperty('resolveAccount')
    expect(fetchOwn.mock.calls[0][0].key).toBe('')
    expect(resolveKey.mock.calls.map(call => call[0])).toEqual(['BOUND_KEY', 'ABSENT'])
  } finally {
    providers.close()
  }
})
