import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, test, vi } from 'vitest'
import { VideoPetLibrary } from './video-pet-library'
import { VideoPetCordis } from './video-pet-cordis'
import { VideoPetExtensionSession } from './video-pet-extension-session'

const plugin =
  'export const name="restored"; export const inject=["petApi7340"]; export function apply(ctx,config){ctx.effect(()=>ctx.petApi7340.speech.register({id:"restored",name:config.name,async transcribe(){return config.text}}));config.text="mutated by plugin"}'

test('restart restores profile-owned extensions and their original config, while explicit unload forgets them', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pet-extension-restore-'))
  const first = new VideoPetCordis(),
    second = new VideoPetCordis()
  try {
    const file = path.join(root, 'extension.mjs')
    await writeFile(file, plugin)
    const library = new VideoPetLibrary(root)
    library.saveCompatibilitySettings('one', { enabled: true, port: 7341, extensions: [] })
    const session = new VideoPetExtensionSession(library, 'one', first, () => true)
    await session.load(file, { name: 'Saved voice', text: 'saved' })
    const id = session.list()[0].id
    expect(library.compatibilitySettings('one').extensions[0].config.text).toBe('saved')
    await first.close()
    const restarted = new VideoPetLibrary(root)
    expect(restarted.compatibilitySettings('one')).toMatchObject({ enabled: true, port: 7341, extensions: [{ id }] })
    expect(restarted.compatibilitySettings('two')).toEqual({ enabled: false, port: 7340, extensions: [] })
    const restored = new VideoPetExtensionSession(restarted, 'one', second, () => true)
    await restored.restore()
    expect(restored.list()).toEqual([{ id, name: 'restored' }])
    expect(second.providers.speech.list()).toEqual({ providers: [{ id: 'restored', name: 'Saved voice' }] })
    await restored.unload(id)
    expect(second.providers.speech.list()).toEqual({ providers: [] })
    expect(new VideoPetLibrary(root).compatibilitySettings('one').extensions).toEqual([])
  } finally {
    await first.close()
    await second.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('failed saves revoke newly loaded services; missing scripts remain removable and stale scopes cannot write', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pet-extension-failure-'))
  const host = new VideoPetCordis()
  try {
    const file = path.join(root, 'extension.mjs')
    await writeFile(file, plugin)
    const library = new VideoPetLibrary(root)
    let active = true
    const session = new VideoPetExtensionSession(library, 'one', host, () => active)
    const save = vi.spyOn(library, 'saveCompatibilitySettings').mockImplementationOnce(() => {
      throw Error('disk full')
    })
    await expect(session.load(file, { name: 'temporary', text: 'hello' })).rejects.toThrow('disk full')
    expect(host.providers.speech.list()).toEqual({ providers: [] })
    save.mockRestore()
    library.saveCompatibilitySettings('one', {
      enabled: true,
      port: 0,
      extensions: [{ id: 'missing', file: path.join(root, 'missing.mjs'), config: {} }]
    })
    await session.restore()
    expect(session.list()).toMatchObject([{ id: 'missing', error: expect.any(String) }])
    await session.unload('missing')
    active = false
    await expect(session.load(file)).rejects.toThrow('profile changed')
    expect(new VideoPetLibrary(root).compatibilitySettings('one').extensions).toEqual([])
  } finally {
    await host.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('restoration activates dependencies even when the saved consumer precedes its provider', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pet-extension-order-'))
  const host = new VideoPetCordis()
  try {
    const provider = path.join(root, 'provider.mjs'),
      consumer = path.join(root, 'consumer.mjs')
    await writeFile(provider, 'export function apply(ctx){ctx.provide("petRestoreDependency",{text:"restored"})}')
    await writeFile(
      consumer,
      'export const inject=["petApi7340","petRestoreDependency"];export function apply(ctx){ctx.effect(()=>ctx.petApi7340.speech.register({id:"dependent",name:"Dependent",async transcribe(){return ctx.petRestoreDependency.text}}))}'
    )
    const library = new VideoPetLibrary(root)
    library.saveCompatibilitySettings('one', {
      enabled: true,
      port: 0,
      extensions: [
        { id: 'consumer', file: consumer, config: {} },
        { id: 'provider', file: provider, config: {} }
      ]
    })
    const session = new VideoPetExtensionSession(library, 'one', host, () => true)
    await session.restore()
    expect(session.list().every(item => !item.error)).toBe(true)
    expect(await host.providers.hear({ audio: 'YQ==', provider: 'dependent' })).toEqual({ ok: true, text: 'restored' })
    expect(library.compatibilitySettings('one').extensions.map(item => item.id)).toEqual(['consumer', 'provider'])
  } finally {
    await host.close()
    await rm(root, { recursive: true, force: true })
  }
})
