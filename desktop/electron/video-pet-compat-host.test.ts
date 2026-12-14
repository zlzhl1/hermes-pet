import { expect, test, vi } from 'vitest'
import { VideoPetCompatibility } from './video-pet-compat'
test('old model, focus and visibility HTTP operations preserve schemas and validate before changing state', async () => {
  const models = vi.fn(async () => ({
    providers: [{ id: 'company', name: 'Company', models: [{ id: 'model', name: 'Model' }] }]
  }))
  const pageVisible = vi.fn(),
    execute = vi.fn(() => ({ ok: true }))
  const host = new VideoPetCompatibility({
    snapshot: () => ({ scope: 'one', pets: [] }),
    models,
    pageVisible,
    execute,
    lockChanged: () => {}
  })
  try {
    const url = await host.start(0)
    const post = (route: string, body: unknown) =>
      fetch(url + route, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      }).then(response => response.json())
    expect(await (await fetch(url + '/models')).json()).toEqual({ ok: true, ...(await models()) })
    expect((await fetch(url + '/models', { method: 'POST' })).status).toBe(405)
    expect(await post('/focus-session', { sessionId: 'unknown' })).toMatchObject({ ok: false, reason: 'bad-request' })
    expect(await post('/focus-session', { sessionId: 'x'.repeat(129) })).toMatchObject({ ok: false })
    expect(execute).not.toHaveBeenCalled()
    const result = await post('/focus-session', { sessionId: ' session-a ' })
    expect(result).toMatchObject({ ok: true, sessionId: 'session-a', ts: expect.any(Number) })
    expect(execute).toHaveBeenLastCalledWith('focus-session', undefined, { sessionId: 'session-a' })
    expect(host.state.read().sections.focusSession.data).toEqual({ sessionId: 'session-a', ts: result.ts })
    expect(await post('/focus-browser', {})).toEqual({
      focused: false,
      reason: process.platform === 'linux' ? 'module-missing' : 'unsupported'
    })
    expect((await fetch(url + '/focus-browser')).status).toBe(405)
    const before = host.state.read()
    expect(await post('/page-visible', { visible: 'true' })).toMatchObject({ ok: false })
    expect(pageVisible).not.toHaveBeenCalled()
    expect(await post('/page-visible', { visible: false })).toEqual({ ok: true, visible: false })
    expect(pageVisible).toHaveBeenCalledWith(false)
    expect(host.state.read()).toEqual(before)
    models.mockRejectedValueOnce(Error('offline'))
    expect(await (await fetch(url + '/models')).json()).toMatchObject({ ok: false, reason: 'generate-error' })
  } finally {
    host.close()
  }
})
