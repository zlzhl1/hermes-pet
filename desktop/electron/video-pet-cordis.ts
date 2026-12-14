import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { Context, type Fiber, type Plugin } from '@deepseek-ai/cordis'

import { awaitPetExtension } from './video-pet-cordis-ready'
import type { PetSavedExtension } from './video-pet-extension-settings'
import { type PetAudioService, type PetBalanceServices, VideoPetProviders } from './video-pet-providers'

interface LoadedExtension extends PetSavedExtension {
  name: string
  fiber?: Fiber
  disposers: (() => void | Promise<void>)[]
}
export class VideoPetCordis {
  readonly providers: VideoPetProviders
  private readonly context = new Context()
  private readonly abort = new AbortController()
  private readonly loaded = new Map<string, LoadedExtension>()
  private closed = false
  constructor(audio?: PetAudioService, balance?: PetBalanceServices) {
    this.providers = new VideoPetProviders(audio, {
      resolveAccount: balance?.resolveAccount,
      resolveKey: async (ref, signal, provider) => {
        const configured = await balance?.resolveKey(ref, signal)

        if (configured || this.closed || signal.aborted || !provider) {
          return configured
        }

        const service = this.context.get('standaloneAi', false) as
          { balanceAuth?: (provider: string) => { provider: string; apiKey: string } } | undefined

        const auth = service?.balanceAuth?.(provider)

        return auth?.provider === provider && typeof auth.apiKey === 'string' ? auth.apiKey : undefined
      }
    })
  }
  async accountBalance(): Promise<unknown> {
    if (this.closed) {
      throw Error('Pet extension scope is closed.')
    }

    const service = this.context.get('deepseekAccount', false) as
      { getBalance?: (metadata: Record<string, unknown>) => Promise<unknown> } | undefined

    if (!service?.getBalance) {
      return undefined
    }

    return service.getBalance({
      version: 'hermes-video-pets',
      locale: 'zh-CN',
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60
    })
  }
  list() {
    return [...this.loaded.values()].map(({ id, name }) => ({ id, name }))
  }
  saved(): PetSavedExtension[] {
    return [...this.loaded.values()].map(({ id, file, config }) => ({ id, file, config: structuredClone(config) }))
  }
  async load(
    file: string,
    config: Record<string, unknown> = {},
    id: string = randomUUID()
  ): Promise<{ id: string; name: string }> {
    if (this.closed) {
      throw Error('Pet extension scope is closed.')
    }

    if (!path.isAbsolute(file) || !['.js', '.mjs', '.cjs'].includes(path.extname(file).toLowerCase())) {
      throw Error('Select a local JavaScript extension.')
    }

    if (this.loaded.has(id)) {
      throw Error('Extension is already loaded.')
    }

    const configuration = structuredClone(config)
    const module = await import(pathToFileURL(file).href + '?hermes-pet-load=' + randomUUID())

    if (this.closed) {
      throw Error('Pet extension scope is closed.')
    }

    const plugin: Plugin = module.default ?? module

    if (typeof plugin !== 'function' && (!plugin || typeof plugin.apply !== 'function')) {
      throw Error('Extension must export a Cordis plugin.')
    }

    const context = this.context.isolate('petApi7340')

    const entry: LoadedExtension = {
      id,
      file,
      config: configuration,
      name: plugin.name || path.basename(file),
      disposers: []
    }

    this.loaded.set(id, entry)

    try {
      entry.disposers.push(
        context.provide(
          'petApi7340',
          this.providers.api(dispose => entry.disposers.push(dispose))
        )
      )
      entry.fiber = context.plugin(plugin, structuredClone(configuration))
      await awaitPetExtension(this.context, entry.fiber, this.abort.signal)

      if (this.closed) {
        throw Error('Pet extension scope is closed.')
      }

      return { id, name: entry.name }
    } catch (error) {
      await this.unload(id)
      throw Error(entry.name + ': ' + String(error), { cause: error })
    }
  }
  async unload(id: string): Promise<void> {
    const entry = this.loaded.get(id)

    if (!entry) {
      return
    }

    this.loaded.delete(id)

    try {
      await entry.fiber?.dispose()
    } finally {
      for (const dispose of entry.disposers.reverse()) {
        await dispose()
      }
    }
  }
  async close(): Promise<void> {
    this.closed = true
    this.abort.abort()
    this.providers.close()
    const results = await Promise.allSettled([...this.loaded.keys()].map(id => this.unload(id)))
    await this.context.fiber.dispose()
    const failed = results.find(result => result.status === 'rejected')

    if (failed?.status === 'rejected') {
      throw failed.reason
    }
  }
}
