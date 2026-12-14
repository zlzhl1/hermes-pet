import { afterEach, expect, test, vi } from 'vitest'

import { VideoPetCompatibility } from './video-pet-compat'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPetSnapshot } from './video-pet-types'
const hosts: VideoPetCompatibility[] = []
afterEach(() => {
  for (const host of hosts.splice(0)) {
    host.close()
  }
})

async function fixture() {
  const snapshot: VideoPetSnapshot = {
    scope: 'weather',
    pets: [
      {
        id: 'uuid',
        legacyId: 'cat.one',
        clips: [],
        cues: {},
        bodyWidthRatio: 0.375,
        settings: { ...VIDEO_PET_DEFAULT_SETTINGS, placement: 'desktop', balanceEnabled: false }
      }
    ]
  }

  const environment = vi.fn(async (_options: { fresh: boolean; ip: boolean }) => ({
    city: '杭州',
    weather: {
      city: '杭州',
      temperatureC: 20,
      apparentC: 19,
      humidityPercent: 60,
      windKph: 3,
      code: 0,
      summary: '晴',
      observedAt: '12:00'
    }
  }))

  const execute = vi.fn().mockReturnValue({ ok: true })
  const host = new VideoPetCompatibility({ snapshot: () => snapshot, environment, execute, lockChanged: () => {} })
  hosts.push(host)
  const url = await host.start(0)
  const post = (route: string) => fetch(url + route, { method: 'POST' }).then(response => response.json())

  return { host, url, post, snapshot, environment, execute }
}

test('old environment query preserves flags and respects explicit display targets while allowing any', async () => {
  const { host, url, post, snapshot, environment, execute } = await fixture()
  expect((await fetch(url + '/environment')).status).toBe(405)
  expect(await post('/environment?fresh=1&ip=1')).toMatchObject({ ok: true, city: '杭州' })
  expect(environment).toHaveBeenLastCalledWith({ fresh: true, ip: true })
  expect(host.state.read().sections.env).toEqual({ counter: 0, data: null })
  expect(await post('/environment?pet=cat.one')).toMatchObject({ ok: false, reason: 'bad-request' })
  expect(await post('/environment?pet=unknown&surface=desktop')).toMatchObject({ ok: false, reason: 'unknown-pet' })
  expect(await post('/environment?pet=cat.one&surface=desktop')).toMatchObject({
    ok: true,
    petId: 'cat.one',
    weather: { temperatureC: 20 }
  })
  expect(host.state.read().sections.env.data).toMatchObject({ petId: 'cat.one', city: '杭州' })
  expect(execute).toHaveBeenLastCalledWith(
    'environment',
    snapshot.pets[0],
    expect.objectContaining({ facts: expect.objectContaining({ city: '杭州' }) })
  )
  snapshot.pets[0].sleeping = true
  expect(await post('/environment?pet=cat.one&surface=any')).toMatchObject({ ok: false, reason: 'sleeping' })
  snapshot.pets[0].sleeping = false
  snapshot.pets[0].settings.placement = 'hidden'
  expect(await post('/environment?pet=cat.one&surface=desktop')).toMatchObject({
    ok: false,
    reason: 'pet-not-displayed'
  })
  expect(await post('/environment?pet=cat.one&surface=any')).toMatchObject({ ok: true })
  snapshot.pets[0].settings.placement = 'desktop'
  const lock = host.locks.acquire('uuid', {})
  expect(await post('/environment?pet=cat.one&surface=desktop')).toMatchObject({ ok: false, reason: 'lock-required' })

  if (!lock.ok) {
    throw Error('Lock failed')
  }
  expect(await post('/environment?pet=cat.one&surface=desktop&lock=' + lock.lockId)).toMatchObject({ ok: true })
})
test('an environment result cannot publish after its requesting profile is closed', async () => {
  const { host, post, environment, execute } = await fixture()
  let release!: (value: Awaited<ReturnType<typeof environment>>) => void
  environment.mockImplementation(
    () =>
      new Promise(resolve => {
        release = resolve
      })
  )
  const pending = post('/environment?pet=cat.one&surface=desktop').catch(() => undefined)
  await vi.waitFor(() => expect(environment).toHaveBeenCalledOnce())
  host.close()
  release({
    city: '杭州',
    weather: {
      city: '杭州',
      temperatureC: 20,
      apparentC: 19,
      humidityPercent: 60,
      windKph: 3,
      code: 0,
      summary: '晴',
      observedAt: '12:00'
    }
  })
  await pending
  expect(execute).not.toHaveBeenCalled()
  expect(host.state.read().sections.env).toEqual({ counter: 0, data: null })
})
