import { afterEach, expect, test, vi } from 'vitest'
import { PetBalancePolling } from './video-pet-balance-polling'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPetSnapshot } from './video-pet-types'
const snapshot = (): VideoPetSnapshot => ({
  scope: 'one',
  pets: [
    {
      id: 'pet',
      entryId: 'main',
      bodyWidthRatio: 1,
      clips: [],
      cues: {},
      settings: { ...VIDEO_PET_DEFAULT_SETTINGS, balanceIntervalSec: 2 }
    }
  ]
})
afterEach(() => vi.useRealTimers())
test('balance polling follows the current provider, pauses sleeping pets and keeps manual queries available', async () => {
  vi.useFakeTimers()
  const state = snapshot()
  const models = vi.fn(async () => ({ providers: [], provider: 'deepseek' }))
  const query = vi.fn(async (provider: string) => ({ ok: false, provider, reason: 'credential-missing' }))
  const publish = vi.fn(async () => {})
  const poll = new PetBalancePolling({ snapshot: () => state, models, query, publish })
  try {
    poll.sync()
    await vi.advanceTimersByTimeAsync(0)
    expect(query).toHaveBeenLastCalledWith('deepseek-official', expect.any(AbortSignal))
    expect(publish.mock.calls[0]).toEqual([
      expect.objectContaining({ reason: 'credential-missing' }),
      undefined,
      false,
      true
    ])
    await vi.advanceTimersByTimeAsync(2000)
    expect(publish.mock.calls[1]).toEqual([expect.anything(), undefined, false, false])
    state.pets[0].sleeping = true
    poll.sync()
    await vi.advanceTimersByTimeAsync(6000)
    expect(query).toHaveBeenCalledTimes(2)
    state.pets[0].sleeping = false
    state.pets[0].settings.balanceEnabled = false
    poll.sync()
    await poll.refresh(state.pets[0])
    expect(query).toHaveBeenCalledTimes(3)
    expect(publish).toHaveBeenLastCalledWith(expect.anything(), state.pets[0], true, true)
    state.pets[0].settings.balanceEnabled = true
    state.pets[0].settings.balanceProvider = 'custom'
    poll.sync()
    await vi.advanceTimersByTimeAsync(0)
    expect(query).toHaveBeenLastCalledWith('custom', expect.any(AbortSignal))
    expect(models).toHaveBeenCalledTimes(3)
  } finally {
    poll.close()
  }
  await vi.advanceTimersByTimeAsync(10000)
  expect(query).toHaveBeenCalledTimes(4)
})
test('provider changes, newer manual queries and profile closure discard in-flight results', async () => {
  vi.useFakeTimers()
  const state = snapshot()
  state.pets[0].settings.balanceProvider = 'old'
  const pending: { provider: string; signal: AbortSignal; finish: (value: any) => void }[] = []
  const query = vi.fn(
    (provider: string, signal: AbortSignal) => new Promise<any>(finish => pending.push({ provider, signal, finish }))
  )
  const publish = vi.fn(async () => {})
  const poll = new PetBalancePolling({ snapshot: () => state, query, publish })
  const result = (provider: string) => ({ ok: true, provider, shape: 'points', data: { total: '1', unit: 'point' } })
  try {
    poll.sync()
    await vi.advanceTimersByTimeAsync(0)
    state.pets[0].settings.balanceProvider = 'new'
    poll.sync()
    pending[0].finish(result('old'))
    await vi.advanceTimersByTimeAsync(0)
    expect(pending[0].signal.aborted).toBe(true)
    expect(pending[1].provider).toBe('new')
    expect(publish).not.toHaveBeenCalled()
    const manual = poll.refresh(state.pets[0])
    pending[1].finish(result('new'))
    pending[2].finish(result('new'))
    await manual
    expect(publish).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenLastCalledWith(result('new'), state.pets[0], true, true)
    const cancelled = poll.refresh()
    poll.close()
    pending[3].finish(result('new'))
    expect(await cancelled).toMatchObject({ ok: false })
    expect(publish).toHaveBeenCalledTimes(1)
  } finally {
    poll.close()
  }
})
