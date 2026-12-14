import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { VideoPetLibrary } from './video-pet-library'
import { expect, test, vi } from 'vitest'
import { VideoPetProviders } from './video-pet-providers'
import { petBalancePresentation } from './video-pet-balance'
import { VideoPetCompatibility } from './video-pet-compat'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPetSnapshot } from './video-pet-types'

test('balance presentation retains decimals and uses original used-percentage tiers', () => {
  for (const [total, tier] of [
    ['100', 0],
    ['80', 1],
    ['60', 2],
    ['40', 3],
    ['20', 4],
    ['0', 5]
  ] as const)
    expect(
      petBalancePresentation({ ok: true, provider: 'p', shape: 'points', data: { unit: 'points', total, full: '100' } })
        .tier
    ).toBe(tier)
  expect(
    petBalancePresentation({ ok: true, provider: 'p', shape: 'points', data: { unit: 'points', total: '0.000100' } })
  ).toEqual({ text: '0.000100 points', percent: undefined, tier: undefined })
  expect(
    petBalancePresentation({
      ok: true,
      provider: 'p',
      shape: 'money',
      data: {
        wallets: [
          { currency: 'CNY', total: '10.01', fullBalance: '100' },
          { currency: 'USD', total: '2.00', fullBalance: '10' }
        ]
      }
    }).percent
  ).toBeCloseTo(69.99)
  expect(
    petBalancePresentation({ ok: true, provider: 'p', shape: 'windows', data: { monthly: 5, weekly: 99, rolling: 12 } })
      .tier
  ).toBe(4)
})

test('registered balance providers execute with deadlines, credentials and unload checks', async () => {
  const providers = new VideoPetProviders()
  const fetch = vi.fn(async () => ({
    ok: true,
    provider: 'demo',
    shape: 'points',
    data: { unit: 'points', total: '10.000' }
  }))
  const remove = providers.balance.register({ id: 'demo', name: 'Demo', fetch })
  expect(await providers.queryBalance('demo')).toMatchObject({ ok: true, data: { total: '10.000' } })
  expect(fetch).toHaveBeenCalledWith({ provider: 'demo', key: '' })
  providers.balance.register({ id: 'missing', name: 'Missing', credential: { mode: 'ref', ref: 'secret' }, fetch })
  expect(await providers.queryBalance('missing')).toMatchObject({ ok: false, reason: 'credential-missing' })
  providers.balance.register({ id: 'slow', name: 'Slow', timeoutMs: 20, fetch: () => new Promise(() => {}) })
  expect(await providers.queryBalance('slow')).toMatchObject({ ok: false, reason: 'fetch-error' })
  remove()
  expect(await providers.queryBalance('demo')).toMatchObject({ ok: false, reason: 'unsupported' })
  providers.close()
})

test('old balance scripts publish provider data in state and respect pet surface and lock gates', async () => {
  const snapshot: VideoPetSnapshot = {
    scope: 'isolated',
    pets: [
      {
        id: 'one',
        legacyId: 'demo.pet',
        settings: { ...VIDEO_PET_DEFAULT_SETTINGS, balanceProvider: 'demo', placement: 'desktop' },
        bodyWidthRatio: 1,
        clips: [],
        cues: {}
      }
    ]
  }
  const execute = vi.fn().mockReturnValue({ ok: true })
  const host = new VideoPetCompatibility({ snapshot: () => snapshot, execute, lockChanged: () => {} })
  try {
    host.cordis.providers.balance.register({
      id: 'demo',
      name: 'Demo',
      async fetch() {
        return { ok: true, provider: 'demo', shape: 'points', data: { unit: 'points', total: '12.500' } }
      }
    })
    const url = await host.start(0)
    const post = (suffix: string) => fetch(url + suffix, { method: 'POST' }).then(response => response.json())
    expect(await post('/balance?pet=demo.pet&surface=web')).toMatchObject({ ok: false, reason: 'pet-not-displayed' })
    const lock = host.locks.acquire('one', { owner: 'test', ttl: 10000 })
    expect(lock.ok).toBe(true)
    expect(await post('/balance?pet=demo.pet&surface=desktop')).toMatchObject({ ok: false, reason: 'lock-required' })
    host.locks.drop('one')
    expect(await post('/balance?pet=demo.pet&surface=desktop')).toEqual({ ok: true })
    expect(host.state.read().sections.balance.data).toMatchObject({
      ok: true,
      provider: 'demo',
      petId: 'demo.pet',
      manual: true,
      data: { total: '12.500' }
    })
    expect(execute).toHaveBeenLastCalledWith('balance', snapshot.pets[0], {
      result: expect.objectContaining({ ok: true })
    })
  } finally {
    host.close()
  }
})

test('balance provider, enabled flag and six action pools survive import, restart and duplication', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pet-balance-pack-'))
  try {
    const media = path.join(root, 'webm')
    await mkdir(media)
    const names = Array.from({ length: 6 }, (_, index) => 'tier' + index)
    for (const name of names)
      await writeFile(
        path.join(media, name + '.webm'),
        Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('V_VP9'), Buffer.from([0x53, 0xc0, 0x81, 1])])
      )
    const file = path.join(root, 'config.json')
    await writeFile(
      file,
      JSON.stringify({
        balanceProvider: 'demo',
        eventsRefreshSec: { balance: 27 },
        pets: [{ id: 'main', size: 520, balanceEnabled: false }],
        animations: { idle: [names[0]], events: { balance: names.map(name => [name]) } }
      })
    )
    const library = new VideoPetLibrary(path.join(root, 'data'))
    const pet = (await library.importPack('one', file)).pets[0]
    expect(pet.balanceActions).toEqual(names.map(name => [name]))
    expect(pet.settings).toMatchObject({
      balanceIntervalSec: 27,
      balanceProvider: 'demo',
      balanceEnabled: false,
      width: 520
    })
    library.update('one', pet.id, { width: 710, balanceProvider: 'custom' })
    const restored = new VideoPetLibrary(path.join(root, 'data'))
    const copy = restored.duplicate('one', pet.id, 'Copy').pets[1]
    expect(copy.balanceActions).toEqual(pet.balanceActions)
    expect(copy.settings).toMatchObject({
      balanceIntervalSec: 27,
      balanceProvider: 'custom',
      balanceEnabled: false,
      width: 710
    })
    expect((await restored.importPack('one', file)).pets[0].settings).toMatchObject({
      balanceProvider: 'custom',
      width: 710
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
