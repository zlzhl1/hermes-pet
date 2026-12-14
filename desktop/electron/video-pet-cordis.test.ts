import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { expect, test, vi } from 'vitest'

import { VideoPetCordis } from './video-pet-cordis'
import { PetProviderAudio, VideoPetProviders } from './video-pet-providers'

const extension = `export const name = 'legacy-voice';
export const inject = ['petApi7340'];
export function apply(ctx, config) {
  const api = ctx.petApi7340;
  ctx.effect(() => api.voice.register({ id: 'legacy', name: config.name, format: 'wav', voices: [{id:'demo',name:'Demo'}], async synthesize({text,voice,rate}) { return new Uint8Array([text.length,voice.length,rate+50]); } }));
  ctx.effect(() => api.speech.register({id:'legacy',name:'Legacy ASR',async transcribe({audio}) { return 'bytes:' + audio.length; }}));
  ctx.effect(() => api.memory.register({id:'legacy',name:'Legacy memory',recall(request){ return request.prepared; }}));
  ctx.effect(() => api.balance.register({id:'legacy',name:'Legacy balance',async fetch(){ return {ok:true,provider:'legacy',shape:'points',data:{unit:'points',total:'10'}}; }}));
}`

test('loads a real Cordis extension, invokes services, and unregisters everything on unload', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pet-cordis-'))
  const host = new VideoPetCordis()

  try {
    const file = path.join(dir, 'extension.mjs')
    await writeFile(file, extension)
    const loaded = await host.load(file, { name: 'Legacy voice' })
    expect(host.list()).toEqual([{ id: loaded.id, name: 'legacy-voice' }])
    expect(host.providers.voiceCatalog()).toMatchObject({
      providers: [{ id: 'legacy', voices: [{ id: 'legacy/demo' }] }]
    })
    const audio = await host.providers.speak({ text: 'hello', voice: 'legacy/demo', rate: '+10%' })
    expect(audio).toBeInstanceOf(PetProviderAudio)
    expect((audio as PetProviderAudio).bytes).toEqual(new Uint8Array([5, 4, 60]))
    expect(await host.providers.hear({ audio: Buffer.from('abc').toString('base64'), provider: 'legacy' })).toEqual({
      ok: true,
      text: 'bytes:3'
    })
    const request = { prepared: { userText: 'hello' } }
    expect(host.providers.api().memory.resolve('legacy').recall?.(request, new AbortController().signal)).toEqual(
      request.prepared
    )
    await host.unload(loaded.id)
    expect(host.providers.voiceCatalog()).toEqual({ providers: [] })
    expect(host.providers.speech.list()).toEqual({ providers: [] })
    expect(host.providers.balance.list()).toEqual({ providers: [] })
    expect(host.providers.api().memory.resolve('legacy').id).toBe('native')
    expect(await host.providers.speak({ text: 'hello', voice: 'legacy/demo' })).toMatchObject({
      ok: false,
      reason: 'bad-request'
    })
  } finally {
    await host.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('provider deadlines and scope cancellation finish requests even when an extension ignores its signal', async () => {
  const providers = new VideoPetProviders()
  providers.speech.register({ id: 'slow', name: 'Slow', timeoutMs: 20, transcribe: () => new Promise(() => {}) })
  expect(await providers.hear({ audio: 'YQ==', provider: 'slow' })).toMatchObject({
    ok: false,
    reason: 'generate-error'
  })
  const synthesize = vi.fn(() => new Promise<Uint8Array>(() => {}))
  providers.voice.register({ id: 'slow', name: 'Slow', voices: [{ id: 'voice', name: 'Voice' }], synthesize })
  const pending = providers.speak({ text: 'hello', voice: 'slow/voice' })
  await Promise.resolve()
  providers.close()
  expect(await pending).toMatchObject({ ok: false, reason: 'generate-error' })
  expect(() =>
    providers.voice.register({ id: 'new', name: 'New', voices: [{ id: 'v', name: 'v' }], synthesize })
  ).toThrow('closed')
})

test('failed activation and closing a loaded scope leave no registered services', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pet-cordis-dispose-'))
  const host = new VideoPetCordis()

  try {
    const broken = path.join(dir, 'broken.mjs')
    await writeFile(
      broken,
      'export const inject=["petApi7340"];export function apply(ctx){ctx.petApi7340.speech.register({id:"broken",name:"Broken",async transcribe(){return "late"}});throw Error("activation failed")}'
    )
    await expect(host.load(broken)).rejects.toThrow()
    expect(host.list()).toEqual([])
    expect(host.providers.speech.list()).toEqual({ providers: [] })
    const valid = path.join(dir, 'valid.mjs')
    await writeFile(valid, extension)
    await host.load(valid, { name: 'Valid' })
    await host.close()
    expect(host.list()).toEqual([])
    expect(host.providers.voiceCatalog()).toEqual({ providers: [] })
    await expect(host.load(valid)).rejects.toThrow('closed')
  } finally {
    await host.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('dependent extensions suspend and reactivate with shared services, isolated from another profile', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pet-cordis-dependency-'))

  const host = new VideoPetCordis(),
    other = new VideoPetCordis()

  try {
    const provider = path.join(dir, 'provider.mjs'),
      consumer = path.join(dir, 'consumer.mjs')

    await writeFile(provider, 'export function apply(ctx,config){ctx.provide("petSharedExample",{text:config.text})}')
    await writeFile(
      consumer,
      'export const inject=["petApi7340","petSharedExample"];export function apply(ctx){ctx.effect(()=>ctx.petApi7340.speech.register({id:"dependent",name:"Dependent",async transcribe(){return ctx.petSharedExample.text}}))}'
    )
    const pending = host.load(consumer)
    const service = await host.load(provider, { text: 'first' })
    const dependent = await pending
    const hear = () => host.providers.hear({ audio: 'YQ==', provider: 'dependent' })
    expect(await hear()).toEqual({ ok: true, text: 'first' })
    expect(other.providers.speech.list()).toEqual({ providers: [] })
    await host.unload(service.id)
    await vi.waitFor(() => expect(host.providers.speech.list()).toEqual({ providers: [] }))
    await host.load(provider, { text: 'second' })
    await vi.waitFor(async () => expect(await hear()).toEqual({ ok: true, text: 'second' }))
    await host.unload(dependent.id)
    expect(host.providers.speech.list()).toEqual({ providers: [] })
    const abandoned = other.load(consumer)
    const rejection = expect(abandoned).rejects.toThrow('closed')
    await other.close()
    await rejection
  } finally {
    await host.close()
    await other.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('standaloneAi only supplies a matching balance provider in its own profile while loaded', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pet-standalone-ai-'))

  const host = new VideoPetCordis(),
    other = new VideoPetCordis()

  try {
    const file = path.join(dir, 'standalone.mjs')
    await writeFile(
      file,
      'export function apply(ctx){ctx.provide("standaloneAi",{balanceAuth(){return {provider:"demo",apiKey:"fixture-only"}}})}'
    )
    const loaded = await host.load(file)

    for (const instance of [host, other]) {
      for (const id of ['demo', 'different']) {
        instance.providers.balance.register({
          id,
          name: id,
          credential: { mode: 'ref', ref: 'DEMO_KEY' },
          async fetch({ key }) {
            expect(key).toBe('fixture-only')

            return { ok: true, provider: id, shape: 'points', data: { unit: 'points', total: '10' } }
          }
        })
      }
    }

    expect(await host.providers.queryBalance('demo')).toMatchObject({ ok: true })
    expect(await host.providers.queryBalance('different')).toMatchObject({ reason: 'credential-missing' })
    expect(await other.providers.queryBalance('demo')).toMatchObject({ reason: 'credential-missing' })
    await host.unload(loaded.id)
    expect(await host.providers.queryBalance('demo')).toMatchObject({ reason: 'credential-missing' })
  } finally {
    await host.close()
    await other.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('optional original account service is profile-local and disappears when its extension unloads', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pet-account-service-'))

  const host = new VideoPetCordis(),
    other = new VideoPetCordis()

  try {
    expect(await host.accountBalance()).toBeUndefined()
    const file = path.join(dir, 'account.mjs')
    await writeFile(
      file,
      'export function apply(ctx){ctx.provide("deepseekAccount",{async getBalance(metadata){return {status:"ready",metadata,value:[{currency:"CNY",balance:"3.00"}]}}})}'
    )
    const loaded = await host.load(file)
    expect(await host.accountBalance()).toMatchObject({
      status: 'ready',
      metadata: { version: 'hermes-video-pets', locale: 'zh-CN' }
    })
    expect(await other.accountBalance()).toBeUndefined()
    await host.unload(loaded.id)
    expect(await host.accountBalance()).toBeUndefined()
  } finally {
    await host.close()
    await other.close()
    await rm(dir, { recursive: true, force: true })
  }
})
