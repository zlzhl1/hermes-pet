import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, test, vi } from 'vitest'
import { VideoPetLibrary } from './video-pet-library'
import { VideoPetCompatibility } from './video-pet-compat'
import { VideoPetChat, type PetChatMemory, type PetChatInput } from './video-pet-chat'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPetSnapshot } from './video-pet-types'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import type { PetMemoryProvider } from './video-pet-providers'

function snapshot(): VideoPetSnapshot {
  return {
    scope: 'first',
    pets: [
      {
        id: 'one',
        legacyId: 'test.cat',
        bodyWidthRatio: 1,
        clips: [{ id: 'wave-1', name: 'wave-1', url: 'pet://wave' }],
        cues: {},
        settings: { ...VIDEO_PET_DEFAULT_SETTINGS, speech: normalizeVideoPetSpeech({ chatMemoryProvider: 'memory' }) },
        images: [{ id: 'tea', name: 'tea', description: 'tea time', url: 'pet://tea' }],
        actionGroups: [{ name: 'wave', clips: ['wave-1'] }]
      }
    ]
  }
}
test('real old chat HTTP persists complete rounds, keeps profiles separate and deletes orphan history', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pet-chat-'))
  const state = snapshot(),
    calls: PetChatInput[] = [],
    execute = vi.fn()
  const library = new VideoPetLibrary(root)
  const host = new VideoPetCompatibility({
    snapshot: () => state,
    execute,
    lockChanged: () => {},
    chat: {
      environment: async () => ({ city: '杭州' }),
      read: () => library.chatMemory(state.scope),
      save: memory => library.saveChatMemory(state.scope, memory),
      generate: async input => {
        calls.push(input)
        return { ok: true, text: 'Tea time', image: 'tea', action: 'wave' }
      }
    }
  })
  try {
    const base = await host.start(0)
    const call = async (query = '', method = 'GET', body?: unknown) =>
      (
        await fetch(base + '/chat' + query, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body)
        })
      ).json()
    expect(await call('?pet=test.cat&surface=any', 'POST', { text: 'hello' })).toMatchObject({
      ok: true,
      text: 'Tea time'
    })
    expect(calls[0].system).toContain('当前环境：杭州\n天气数据暂不可用。')
    expect(calls[0].system).toContain('【当下】')
    expect(calls[0].system).toMatch(/工作日|周末/)
    expect(execute).toHaveBeenCalledWith('anim', expect.anything(), { name: 'wave-1' })
    expect(await call('?pet=test.cat&surface=any', 'POST', { text: 'again' })).toMatchObject({ ok: true })
    expect(calls[1].history).toHaveLength(2)
    const history = await call('?pet=test.cat&rounds=200')
    expect(history.messages).toHaveLength(4)
    expect(history.messages[0].ts).toBe(history.messages[1].ts)
    expect(await call('?pet=test.cat&rounds=0')).toMatchObject({ messages: [] })
    expect(await call('?pet=test.cat&rounds=-1')).toMatchObject({ reason: 'bad-request' })
    expect(await call('?pet=test.cat&ts=' + history.messages[0].ts, 'DELETE')).toMatchObject({ removed: 2 })
    expect(new VideoPetLibrary(root).chatMemory('first')).toMatchObject({ one: expect.any(Array) })
    expect(library.chatMemory('second')).toBeUndefined()
    state.pets = []
    expect(await call('/memory')).toMatchObject({ orphans: [{ petId: 'one', messages: 2 }] })
    expect(await call('/memory', 'DELETE')).toMatchObject({ pets: 1 })
    expect(await call('/memory')).toMatchObject({ orphans: [] })
  } finally {
    host.close()
    await rm(root, { recursive: true, force: true })
  }
})
test('memory recall, generation takeover, capture, deadlines and deletion during generation follow upstream contracts', async () => {
  const state = snapshot(),
    pet = state.pets[0]
  let memory: PetChatMemory = {},
    provider: PetMemoryProvider | undefined
  const generate = vi.fn(async (_input: PetChatInput) => ({ ok: true as const, text: 'native' }))
  const publish = vi.fn(),
    report = vi.fn(),
    capture = vi.fn()
  const host = new VideoPetChat({
    snapshot: () => state,
    read: () => memory,
    save: value => {
      memory = value
    },
    provider: () => provider,
    generate,
    publish,
    report
  })
  const signal = new AbortController().signal
  provider = {
    id: 'memory',
    name: 'Memory',
    recall: request => ({ ...(request.prepared as object), system: 'recalled' }),
    capture
  }
  expect(await host.send(pet, 'one', signal)).toMatchObject({ ok: true })
  expect(generate.mock.calls[0][0]).toMatchObject({ system: 'recalled' })
  await Promise.resolve()
  expect(capture).toHaveBeenCalledWith(
    expect.objectContaining({ petId: 'test.cat', userText: 'one', replyText: 'native' })
  )
  provider = { id: 'memory', name: 'Memory', timeoutMs: 10, recall: () => new Promise(() => {}) }
  expect(await host.send(pet, 'two', signal)).toMatchObject({ ok: true })
  const before = generate.mock.calls.length
  provider = {
    id: 'memory',
    name: 'Memory',
    generate: () => ({ ok: true, text: 'custom', image: 'unknown', action: 'unknown' })
  }
  expect(await host.send(pet, 'three', signal)).toEqual({ ok: true, text: 'custom' })
  expect(generate).toHaveBeenCalledTimes(before)
  provider = { id: 'memory', name: 'Memory', generate: () => ({ ok: true, text: '' }) }
  expect(await host.send(pet, 'four', signal)).toMatchObject({ ok: false, reason: 'generate-error' })
  expect(generate).toHaveBeenCalledTimes(before)
  let release!: (value: unknown) => void
  provider = {
    id: 'memory',
    name: 'Memory',
    generate: () =>
      new Promise(resolve => {
        release = resolve
      })
  }
  const pending = host.send(pet, 'late', signal)
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  host.delete(pet)
  release({ ok: true, text: 'too late' })
  expect(await pending).toMatchObject({ ok: true, text: 'too late' })
  expect(host.history(pet).messages).toEqual([])
  expect(publish).toHaveBeenCalledTimes(4)
})

test('in-app dialogue needs no HTTP listener and cancellation cannot write history', async () => {
  const state = snapshot()
  let memory: PetChatMemory = {}
  let started = false
  const host = new VideoPetCompatibility({
    snapshot: () => state,
    execute: () => {},
    lockChanged: () => {},
    chat: {
      read: () => memory,
      save: value => {
        memory = value
      },
      generate: (_request, signal) =>
        new Promise((_, reject) => {
          started = true
          signal.addEventListener('abort', () => reject(Error('cancelled')), { once: true })
        })
    }
  })
  try {
    expect(await host.dialogue('one', { method: 'GET' })).toMatchObject({ ok: true, messages: [] })
    expect(host.url).toBeUndefined()
    const reply = host.dialogue('one', { method: 'POST', text: 'cancel me', requestId: 'request-one' })
    await vi.waitFor(() => expect(started).toBe(true))
    host.cancelDialogue('request-one')
    expect(await reply).toMatchObject({ ok: false })
    expect(memory).toEqual({})
  } finally {
    host.close()
  }
})
