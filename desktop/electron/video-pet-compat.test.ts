import { afterEach, expect, test, vi } from 'vitest'

import { VideoPetCompatibility } from './video-pet-compat'
import { PetCompatLocks, PetCompatMenus, PetCompatState } from './video-pet-compat-state'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPetSnapshot } from './video-pet-types'

const running: VideoPetCompatibility[] = []
afterEach(() => {
  for (const server of running.splice(0)) {
    server.close()
  }

  vi.useRealTimers()
})

test('locks require ownership, expire without resurrection and report user takeover', () => {
  let now = 1000
  const changed = vi.fn()
  const locks = new PetCompatLocks(changed, () => now)
  const acquired = locks.acquire('pet', { ttl: 1000 })
  expect(acquired.ok).toBe(true)

  if (!acquired.ok) {
    throw Error('lock failed')
  }

  expect(locks.gate('pet', '')).toMatchObject({ ok: false, reason: 'lock-required' })
  expect(locks.gate('pet', acquired.lockId)).toEqual({ ok: true })
  now = 2000
  expect(locks.acquire('pet', { lockId: acquired.lockId })).toMatchObject({ ok: false, cause: 'expired' })
  const next = locks.acquire('pet', {})

  if (!next.ok) {
    throw Error('lock failed')
  }

  locks.drop('pet')
  expect(locks.gate('pet', next.lockId)).toMatchObject({ ok: false, cause: 'preempted' })
  expect(changed).toHaveBeenLastCalledWith('pet', 0)
})

test('state reads are stable and pending consumers wake on changes and cancellation', async () => {
  const state = new PetCompatState(() => 100)
  state.pet('pet', 'say', { text: 'first' })
  const first = state.read()
  first.pets.pet.say.data = 'caller mutation'
  expect(state.read().pets.pet.say.data).toEqual({ text: 'first' })
  const signal = new AbortController()
  const pending = state.wait(first.counter, 10000, signal.signal)
  state.pet('pet', 'say', { text: 'second' })
  expect((await pending).counter).toBeGreaterThan(first.counter)
  const cancel = state.wait(state.read().counter, 10000, signal.signal)
  signal.abort()
  expect(await cancel).toEqual(state.read())
})

test('menu clicks are consumed once and only wake their owner', async () => {
  const changed = vi.fn()
  const menus = new PetCompatMenus(changed)
  expect(menus.register({ owner: 'legacy', labels: ['Run', 'Run', 'Stop'] })).toEqual({ ok: true })
  expect(menus.items()).toHaveLength(2)
  const controller = new AbortController()
  const pending = menus.poll('legacy', 10000, controller.signal)
  expect(menus.click('unknown', 'Run', 'pet')).toBe(false)
  expect(menus.click('legacy', 'Run', 'pet')).toBe(true)
  expect(await pending).toEqual({ Run: 'pet', Stop: null })
  expect(menus.take('legacy')).toEqual({ Run: null, Stop: null })
  expect(changed).toHaveBeenCalledTimes(1)
  const removed = menus.poll('legacy', 10000, controller.signal)
  menus.clear('legacy')
  expect(await removed).toBeNull()
})

async function server() {
  const snapshot: VideoPetSnapshot = {
    scope: 'isolated',
    pets: [
      {
        id: 'uuid',
        legacyId: 'old-pet',
        settings: { ...VIDEO_PET_DEFAULT_SETTINGS, balanceEnabled: false },
        bodyWidthRatio: 0.375,
        clips: [],
        cues: {}
      }
    ]
  }

  const execute = vi.fn().mockReturnValue({ ok: true })
  const host = new VideoPetCompatibility({ snapshot: () => snapshot, execute, lockChanged: () => undefined })
  running.push(host)
  const [url, same] = await Promise.all([host.start(0), host.start(0)])
  expect(same).toBe(url)

  return { host, url, execute, snapshot }
}

test('viewer links expire on rotation and never grant script access to a page', async () => {
  const { host, url } = await server()
  const link = host.browserUrl('uuid')
  const headers = { origin: new URL(link).origin, 'sec-fetch-site': 'same-origin' }
  expect((await fetch(link + 'status', { headers })).ok).toBe(true)
  expect((await fetch(link + 'status', { headers: { origin: 'https://outside.invalid' } })).status).toBe(403)
  expect((await fetch(url + '/config', { headers })).status).toBe(403)
  expect((await fetch(link + 'config', { headers })).status).toBe(404)
  host.browserUrl('uuid')
  expect((await fetch(link + 'status', { headers })).status).toBe(403)
})

test('legacy menu wire inputs distinguish a missing body, invalid types, and trimmed identifiers', async () => {
  const { url } = await server()

  const post = (route: string, body?: unknown) =>
    fetch(url + '/menu/' + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })

  expect((await post('item')).status).toBe(400)
  const item = { owner: 'legacy', labels: ['go'] }
  expect(await (await post('item', { ...item, target: ['desktop'] })).json()).toMatchObject({
    reason: 'invalid-target'
  })
  expect(await (await post('item', item)).json()).toEqual({ ok: true })

  for (const pet of [12, ' ', ['cat']]) {
    expect(await (await post('click', { owner: item.owner, label: 'go', pet })).json()).toEqual({
      ok: true,
      delivered: false
    })
  }

  await post('click', { owner: item.owner, label: 'go', pet: ' cat ' })
  expect(await fetch(url + '/menu/events?owner=legacy').then(r => r.json())).toMatchObject({ events: { go: 'cat' } })
})

test('legacy HTTP routes preserve old IDs, errors and ownership and reject browser access', async () => {
  const { url, execute } = await server()

  const post = (route: string, body: unknown = {}) =>
    fetch(url + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(r => r.json())

  const before = await fetch(url + '/state').then(r => r.json())
  expect(before.pets['old-pet'].sleep.data).toEqual({ sleeping: false })
  expect((await fetch(url + '/state', { headers: { origin: 'https://example.test' } })).status).toBe(403)
  expect((await fetch(url + '/state', { method: 'POST' })).status).toBe(405)
  expect(
    (await fetch(url + '/broadcast', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' }))
      .status
  ).toBe(400)
  const lock = await post('/lock?pet=old-pet&surface=desktop')
  expect(lock).toMatchObject({ ok: true, petId: 'old-pet' })
  expect(await post('/broadcast?pet=old-pet&surface=desktop', { text: 'blocked' })).toMatchObject({
    reason: 'lock-required'
  })
  expect(await post('/broadcast?pet=old-pet&surface=desktop&lock=' + lock.lockId, { text: 'hello' })).toEqual({
    ok: true
  })
  expect(execute).toHaveBeenLastCalledWith(
    'broadcast',
    expect.objectContaining({ id: 'uuid' }),
    expect.objectContaining({ text: 'hello' })
  )
  expect(await post('/lock/release?pet=old-pet&surface=desktop', { force: true })).toEqual({ ok: true })
  expect(await post('/broadcast?pet=old-pet&surface=desktop&lock=' + lock.lockId, { text: 'late' })).toMatchObject({
    reason: 'lock-lost',
    cause: 'preempted'
  })
})

test('HTTP menu registration, click polling and disposal work over real local sockets', async () => {
  const { url, host } = await server()
  await fetch(url + '/menu/item', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ owner: 'extension', labels: ['Action'] })
  })
  const poll = fetch(url + '/menu/events?owner=extension&wait=10000').then(r => r.json())
  host.menus.click('extension', 'Action', 'old-pet')
  expect(await poll).toEqual({ ok: true, events: { Action: 'old-pet' } })
  expect(await fetch(url + '/menu/events?owner=extension').then(r => r.json())).toEqual({
    ok: true,
    events: { Action: null }
  })
  const result = await fetch(url + '/state').then(r => r.json())
  const waiting = fetch(url + '/state?since=' + result.counter + '&timeout=10000').catch(() => null)
  host.close()
  await waiting
  await expect(fetch(url + '/state')).rejects.toThrow()
})

test('legacy voice routes return binary audio, accept full transcription bodies and revoke unloaded voices', async () => {
  const { host, url } = await server()
  const synthesize = vi.fn(async () => new Uint8Array([82, 73, 70, 70]))

  const unregister = host.cordis.providers.voice.register({
    id: 'extension',
    name: 'Extension',
    voices: [{ id: 'demo', name: 'Demo' }],
    format: 'wav',
    synthesize
  })

  host.cordis.providers.speech.register({
    id: 'extension',
    name: 'Extension',
    async transcribe({ audio }) {
      return 'bytes:' + audio.length
    }
  })

  const post = (route: string, body: unknown) =>
    fetch(url + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

  expect(await fetch(url + '/voice/voices').then(r => r.json())).toMatchObject({
    ok: true,
    providers: [{ voices: [{ id: 'extension/demo' }] }]
  })
  const response = await post('/voice/speak', { text: 'hello', voice: 'extension/demo', rate: '-10%' })
  expect(response.headers.get('content-type')).toBe('audio/wav')
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([82, 73, 70, 70]))
  await (await post('/voice/speak', { text: 'hello', voice: 'extension/demo', rate: '-10%' })).arrayBuffer()
  expect(synthesize).toHaveBeenCalledTimes(1)
  expect(
    await (await post('/voice/hear', { audio: Buffer.alloc(100000).toString('base64'), provider: 'extension' })).json()
  ).toEqual({ ok: true, text: 'bytes:100000' })
  expect(await (await post('/voice/hear', { audio: 'not_base64', provider: 'extension' })).json()).toMatchObject({
    ok: false,
    reason: 'bad-request'
  })
  unregister()
  expect(await (await post('/voice/speak', { text: 'hello', voice: 'extension/demo' })).json()).toMatchObject({
    ok: false,
    reason: 'bad-request'
  })
})

test('desktop pose is unavailable before a report, allows offscreen coordinates, and rejects hidden pets', async () => {
  const { host, url, snapshot } = await server()
  const get = () => fetch(url + '/pose?pet=old-pet').then(r => r.json())

  const post = (body: unknown) =>
    fetch(url + '/pose/report?pet=old-pet', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(r => r.json())

  expect(await get()).toMatchObject({ ok: false, reason: 'pose-unavailable' })
  expect(await post({ x: -0.8, y: 1.3, facing: 'right' })).toEqual({ ok: true })
  const pose = await get()
  expect(pose).toMatchObject({
    ok: true,
    petId: 'old-pet',
    x: -0.8,
    y: 1.3,
    facing: 'right',
    updatedAt: expect.any(Number)
  })
  expect(await post({ x: 0, y: null, facing: 'right' })).toMatchObject({ ok: false, reason: 'bad-request' })
  expect(await get()).toEqual(pose)
  snapshot.pets[0].settings = { ...snapshot.pets[0].settings, placement: 'app' }
  expect(await get()).toMatchObject({ ok: false, reason: 'pet-not-displayed', display: 'web' })
  snapshot.pets = []
  host.sync()
  expect(host.poses.get('old-pet')).toBeUndefined()
  expect(await get()).toMatchObject({ ok: false, reason: 'unknown-pet' })
})

test('an exclusive lock permits script actions during a stale sleeping snapshot', async () => {
  const { url, snapshot, execute, host } = await server()
  snapshot.pets[0].sleeping = true
  const lock = host.locks.acquire(snapshot.pets[0].id, {})

  if (!lock.ok) {
    throw Error('Lock acquisition failed')
  }

  snapshot.pets[0].clips.push({ id: 'idle', name: 'Idle', url: 'hermes-pet://example/idle.webm' })

  for (const [action, input] of Object.entries({
    anim: { name: 'Idle' },
    position: { x: 0, y: 0, mode: 'instant' },
    throw: { angle: 0, power: 1 },
    broadcast: { text: 'Hello' }
  })) {
    const result = await fetch(url + '/' + action + '?pet=old-pet&surface=desktop&lock=' + lock.lockId, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input)
    }).then(r => r.json())

    expect(result).toEqual({ ok: true })
    expect(execute).toHaveBeenLastCalledWith(action, snapshot.pets[0], { ...input, surface: 'desktop' })
  }
})

test('native work and notification frames wake scripts, retain the winning session and restore after overrides', async () => {
  const { host, url } = await server()
  const read = async () => (await fetch(url + '/state').then(r => r.json())).sections
  const native = { state: 'working' as const, task: '2/3', sessionId: 'local-task' }
  host.syncWork(native)
  const before = await read()
  expect(before.workStatus.data).toEqual(native)
  host.syncWork(native)
  expect((await read()).workStatus.counter).toBe(before.workStatus.counter)

  const post = async (state: string, task?: string) =>
    fetch(url + '/work-status', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state, task })
    })

  await post('waiting', 'external')
  host.syncWork({ ...native, task: '3/3' })
  expect((await read()).workStatus.data).toEqual({ state: 'waiting', task: 'external', sessionId: null })
  await post('thinking')
  expect((await read()).workStatus.data.task).toBe('3/3')
  await post('waiting')
  expect((await read()).workStatus.data.task).toBe('external')
  await fetch(url + '/work-status', { method: 'DELETE' })
  expect((await read()).workStatus.data).toEqual({ ...native, task: '3/3' })
  host.notify('turnDone', 'local-task', 'OK')
  expect((await read()).notify.data).toEqual({
    type: 'session/event',
    sessionId: 'local-task',
    event: { type: 'turn/end', data: { reason: { kind: 'completed' }, text: 'OK' } }
  })
  host.notify('input', 'local-task', 'Proceed?')
  expect((await read()).notify.data).toMatchObject({
    type: 'question/requested',
    questions: [{ question: 'Proceed?' }]
  })
  host.notify('turnError', 'local-task', 'Failed')
  const error = (await read()).notify
  expect(error.data.event.data.reason).toEqual({ kind: 'error', error: { message: 'Failed' } })
  host.notify('invalid', 'local-task', 'Ignored')
  expect((await read()).notify.counter).toBe(error.counter)
})

test('legacy action selection validates motion before lookup and surface, including nullable facing and hidden pets', async () => {
  const { url, snapshot, execute } = await server()
  const pet = snapshot.pets[0]
  pet.clips.push({ id: 'idle', name: 'Idle', url: 'hermes-pet://example/idle.webm' })

  const post = (route: string, body: unknown) =>
    fetch(url + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(r => r.json())

  const query = '?pet=old-pet&surface=desktop'

  for (const [route, body] of [
    ['/anim', { name: 'Idle', url: 'https://example.test/also.webm' }],
    ['/anim', { name: 'Idle', facing: 'RIGHT' }],
    ['/position', { x: 1, y: 0, mode: ['instant'] }],
    ['/position', { x: 1, y: 0, mode: 'line', duration: -1 }],
    ['/throw', { angle: 10, power: 0 }]
  ] as const) {
    for (const suffix of ['', query]) {
      expect(await post(route + suffix, body)).toMatchObject({ ok: false, reason: 'bad-request' })
    }
  }

  expect(await post('/anim?pet=old-pet', { name: 'unknown' })).toMatchObject({ reason: 'unknown-animation' })
  expect(await post('/anim' + query, { url: 'file:///invalid' })).toMatchObject({ reason: 'bad-request' })
  expect(execute).not.toHaveBeenCalled()
  expect(await post('/anim' + query, { name: ' Idle ', facing: null })).toMatchObject({ ok: true })
  expect(execute).toHaveBeenLastCalledWith('anim', pet, { name: 'Idle', surface: 'desktop' })
  pet.settings = { ...pet.settings, placement: 'hidden' }
  const move = { x: -2, y: 2, mode: 'instant', duration: 150 }
  expect(await post('/position' + query, move)).toMatchObject({ reason: 'pet-not-displayed' })
  expect(await post('/position?pet=old-pet&surface=any', move)).toMatchObject({ ok: true })
  expect(execute).toHaveBeenLastCalledWith('position', pet, { x: 0, y: 1, mode: 'instant', surface: 'any' })
})

test('loopback health distinguishes instances, skips a busy port and releases it on close', async () => {
  const { url, host, snapshot } = await server()
  const second = new VideoPetCompatibility({ snapshot: () => snapshot, execute: vi.fn(), lockChanged: () => {} })
  running.push(second)
  const preferred = Number(new URL(url).port)
  const actual = await second.start(preferred)
  const endpoint = new URL('/health', actual)
  expect(Number(endpoint.port)).toBeGreaterThan(preferred)
  expect(Number(endpoint.port)).toBeLessThanOrEqual(preferred + 25)
  const status = await fetch(endpoint).then(r => r.json())
  expect(status).toEqual({
    ok: true,
    name: 'hermes-video-pet',
    instance: expect.any(String),
    port: Number(endpoint.port),
    api: '/dsh-pet-7340'
  })
  expect(await fetch(new URL('/', actual)).then(r => r.json())).toEqual(status)
  expect((await fetch(endpoint, { method: 'HEAD' })).status).toBe(200)
  expect((await fetch(endpoint, { method: 'POST' })).status).toBe(405)
  expect((await fetch(endpoint, { headers: { origin: 'https://example.test' } })).status).toBe(403)
  expect((await fetch(new URL('/health', url)).then(r => r.json())).instance).not.toBe(status.instance)
  host.close()
  const third = new VideoPetCompatibility({ snapshot: () => snapshot, execute: vi.fn(), lockChanged: () => {} })
  running.push(third)
  expect(await third.start(preferred)).toBe(url)
})
