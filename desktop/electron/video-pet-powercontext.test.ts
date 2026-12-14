import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, vi } from 'vitest'
import { VideoPetCompatibility } from './video-pet-compat'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPetSnapshot } from './video-pet-types'
import { PetPowerContext } from './video-pet-powercontext'

test('PowerContext uses both recall layers, captures original turns and separates profile identities over real HTTP', async () => {
  const calls: { path: string; body: any; authorization: string | undefined }[] = []
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined
    const path = request.url!
    calls.push({ path, body, authorization: request.headers.authorization })
    let value: unknown = {}
    if (path.startsWith('/v1/scopes?')) value = { items: [{ title: 'other-pet', scope_id: 'never-use' }] }
    if (path === '/v1/scopes') value = { scope_id: body.title }
    if (path === '/v1/topic-memory/search') value = { hits: [{ title: '亲友', summary: '姐姐会缝扣子' }] }
    if (path === '/v1/atomic-memory/search')
      value = { hits: [{ memory: { kind: 'preference', text: '红烧肉放两颗冰糖' } }] }
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify(value))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const endpoint = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const snapshot: VideoPetSnapshot = {
    scope: 'profile-a',
    pets: [
      {
        id: 'stable-id',
        legacyId: 'cat.one',
        clips: [],
        cues: {},
        bodyWidthRatio: 1,
        settings: {
          ...VIDEO_PET_DEFAULT_SETTINGS,
          placement: 'desktop',
          speech: normalizeVideoPetSpeech({
            memory: {
              provider: 'powercontext',
              powercontext: { endpoint, token: 'isolated-secret', optimizeQuery: true }
            }
          })
        }
      }
    ]
  }
  let memory: unknown = {}
  const generate = vi.fn(async (input: { system: string; userText: string }) => ({
    ok: true as const,
    text: input.system.startsWith('把用户最后一句话') ? '姐姐 缝扣子' : '我记得'
  }))
  const host = new VideoPetCompatibility({
    snapshot: () => snapshot,
    execute: () => ({}),
    lockChanged: () => {},
    chat: {
      read: () => memory,
      save: value => {
        memory = value
      },
      generate
    }
  })
  try {
    expect(await host.dialogue('stable-id', { method: 'POST', text: '她会什么？' })).toMatchObject({
      ok: true,
      text: '我记得'
    })
    const input = generate.mock.calls.at(-1)![0]
    expect(input.userText).toContain('[主题记忆]')
    expect(input.userText).toContain('姐姐会缝扣子')
    expect(input.userText).toContain('[原子记忆]')
    expect(input.userText).toContain('红烧肉放两颗冰糖')
    await vi.waitFor(() => expect(calls.some(call => call.path === '/v1/sources/content')).toBe(true))
    expect(calls.filter(call => call.path.endsWith('/search')).map(call => call.body.query)).toEqual([
      '姐姐 缝扣子',
      '姐姐 缝扣子'
    ])
    expect(calls.find(call => call.path === '/v1/sources/content')!.body.content).toBe('用户：她会什么？\n宠物：我记得')
    expect(calls.every(call => call.authorization === 'Bearer isolated-secret')).toBe(true)
    const identity = calls.find(call => call.path === '/v1/scopes')!.body.title
    expect(identity).not.toContain('isolated-secret')
    expect(identity).not.toBe('dsh-pet:cat.one')
    await host.dialogue('stable-id', { method: 'POST', text: '再问一次' })
    expect(calls.filter(call => call.path.startsWith('/v1/scopes?'))).toHaveLength(1)
    const second = new PetPowerContext({ snapshot: () => ({ ...snapshot, scope: 'profile-b' }), fetch })
    try {
      await second.provider.recall!(
        { petId: 'cat.one', userText: 'hello', prepared: { system: '', history: [], userText: 'hello' } },
        new AbortController().signal
      )
    } finally {
      second.close()
    }
    const identities = calls.filter(call => call.path === '/v1/scopes').map(call => call.body.title)
    expect(identities).toHaveLength(2)
    expect(identities[1]).not.toBe(identities[0])
  } finally {
    host.close()
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test('unavailable memory falls back to normal chat and closing a profile aborts in-flight requests', async () => {
  const snapshot: VideoPetSnapshot = {
    scope: 'one',
    pets: [
      {
        id: 'pet',
        clips: [],
        cues: {},
        bodyWidthRatio: 1,
        settings: {
          ...VIDEO_PET_DEFAULT_SETTINGS,
          speech: normalizeVideoPetSpeech({ chatMemoryProvider: 'powercontext', memoryEndpoint: 'http://127.0.0.1:1' })
        }
      }
    ]
  }
  const generate = vi.fn(async () => ({ ok: true as const, text: '正常回复' }))
  const host = new VideoPetCompatibility({
    snapshot: () => snapshot,
    execute: () => ({}),
    lockChanged: () => {},
    chat: { read: () => ({}), save: () => {}, generate }
  })
  try {
    expect(await host.dialogue('pet', { method: 'POST', text: '你好' })).toMatchObject({ ok: true, text: '正常回复' })
    expect(generate).toHaveBeenCalledOnce()
  } finally {
    host.close()
  }
  let signal: AbortSignal | undefined
  const pendingFetch = vi.fn((_url: unknown, options?: RequestInit) => {
    signal = options!.signal as AbortSignal
    return new Promise<Response>((_, reject) =>
      signal!.addEventListener('abort', () => reject(Error('cancelled')), { once: true })
    )
  })
  const service = new PetPowerContext({ snapshot: () => snapshot, fetch: pendingFetch as typeof fetch })
  const pending = service.provider.recall!(
    { petId: 'pet', userText: 'hello', prepared: { system: '', history: [], userText: 'hello' } },
    new AbortController().signal
  )
  await vi.waitFor(() => expect(pendingFetch).toHaveBeenCalledOnce())
  service.close()
  await expect(pending).rejects.toThrow('cancelled')
  expect(signal!.aborted).toBe(true)
})
