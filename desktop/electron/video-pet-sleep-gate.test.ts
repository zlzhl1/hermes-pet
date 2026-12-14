import { expect, test, vi } from 'vitest'
import { VideoPetCompatibility } from './video-pet-compat'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPetSnapshot } from './video-pet-types'
import { normalizeVideoPetSpeech } from './video-pet-speech'
test('sleeping pets reject disruptive old HTTP calls but keep wake, motion and global maintenance available', async () => {
  const snapshot: VideoPetSnapshot = {
    scope: 'one',
    pets: [
      {
        id: 'one',
        legacyId: 'sleep.cat',
        sleeping: true,
        clips: [{ id: 'idle', name: 'Idle', url: 'hermes-pet://example/idle.webm' }],
        cues: {},
        bodyWidthRatio: 1,
        settings: {
          ...VIDEO_PET_DEFAULT_SETTINGS,
          placement: 'desktop',
          speech: normalizeVideoPetSpeech({ sleepRefuseTexts: ['正在休息'] })
        }
      }
    ]
  }
  const execute = vi.fn((_action: string, _pet?: unknown, _body?: unknown) => ({ ok: true }))
  const host = new VideoPetCompatibility({ snapshot: () => snapshot, execute, lockChanged: () => {} })
  try {
    const base = await host.start(0)
    const call = (route: string, method = 'POST', body: unknown = {}) =>
      fetch(base + route, {
        method,
        headers: { 'content-type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify(body)
      }).then(response => response.json())
    for (const route of [
      'anim',
      'whisper',
      'balance',
      'environment',
      'broadcast',
      'bubble/clear',
      'menu/click',
      'todos',
      'chat'
    ]) {
      execute.mockClear()
      expect(await call('/' + route + '?pet=sleep.cat&surface=desktop')).toMatchObject({
        ok: false,
        reason: 'sleeping'
      })
      expect(execute).toHaveBeenCalledExactlyOnceWith('sleep-refuse', snapshot.pets[0], { text: '正在休息' })
      expect(host.state.read().pets['sleep.cat'].say.data).toEqual({ text: '正在休息', anim: false })
    }
    expect(await host.dialogue('one', { method: 'POST', text: 'hello' })).toMatchObject({
      ok: false,
      reason: 'sleeping'
    })
    for (const route of ['position', 'throw', 'wake', 'reload']) {
      execute.mockClear()
      const body =
        route === 'position' ? { x: 0, y: 1, mode: 'instant' } : route === 'throw' ? { angle: 0, power: 1 } : {}
      expect(await call('/' + route + '?pet=sleep.cat&surface=desktop', 'POST', body)).toMatchObject({ ok: true })
      expect(execute.mock.calls[0][0]).toBe(route)
    }
    execute.mockClear()
    await call('/todos', 'GET')
    expect(execute).not.toHaveBeenCalledWith('sleep-refuse', expect.anything(), expect.anything())
    host.locks.acquire('one', {})
    expect(await call('/anim?pet=sleep.cat&surface=desktop', 'POST', { name: 'Idle' })).toMatchObject({
      ok: false,
      reason: 'lock-required'
    })
  } finally {
    host.close()
  }
})

test('window snapshots preserve the no-animation flag on refusal and broadcast bubbles', () => {
  const snapshot: VideoPetSnapshot = {
    scope: 'one',
    pets: [
      {
        id: 'pet',
        clips: [],
        cues: {},
        bodyWidthRatio: 1,
        settings: VIDEO_PET_DEFAULT_SETTINGS,
        utterance: { id: 'refusal', text: 'sleeping', anim: false, expiresAt: Date.now() + 10000 }
      }
    ]
  }
  const host = new VideoPetCompatibility({ snapshot: () => snapshot, execute: () => ({}), lockChanged: () => {} })
  try {
    host.sync()
    expect(host.state.read().pets.pet.say.data).toMatchObject({ text: 'sleeping', anim: false })
    const counter = host.state.read().counter
    host.sync()
    expect(host.state.read().counter).toBe(counter)
  } finally {
    host.close()
  }
})
