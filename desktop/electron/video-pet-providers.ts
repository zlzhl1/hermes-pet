import { type PetAudioRequest, petRecordingDataUrl } from './video-pet-audio-requests'
import { petBalanceResult, type PetBalanceResult } from './video-pet-balance'
import { petCompatFailure } from './video-pet-compat-state'
import type { VideoPetTranscriptionResult } from './video-pet-speech'

interface NamedProvider {
  id: string
  name: string
  timeoutMs?: number
}
export interface PetVoiceProvider extends NamedProvider {
  voices: readonly { id: string; name: string; tag?: string }[]
  format?: 'mp3' | 'wav'
  synthesize: (input: {
    text: string
    voice: string
    rate: number
    signal?: AbortSignal
  }) => Promise<Uint8Array | PetProviderAudio>
}
export interface PetSpeechProvider extends NamedProvider {
  transcribe: (input: { audio: Uint8Array; signal?: AbortSignal }) => Promise<string>
}
export interface PetBalanceServices {
  resolveKey: (
    reference: string,
    signal: AbortSignal,
    provider?: string
  ) => string | undefined | Promise<string | undefined>
  resolveAccount?: () => Promise<unknown>
}
export interface PetBalanceProvider extends NamedProvider {
  credential?: { mode: 'none' } | { mode: 'ref'; ref: string }
  fetch: (input: { provider: string; key: string; resolveAccount?: () => Promise<unknown> }) => Promise<unknown>
}
export interface PetMemoryProvider extends NamedProvider {
  recall?: (request: Record<string, unknown>, signal: AbortSignal) => unknown
  capture?: (turn: Record<string, unknown>) => unknown
  generate?: (input: Record<string, unknown>, signal: AbortSignal) => unknown
}

class ProviderRegistry<T extends NamedProvider> {
  readonly values = new Map<string, T>()
  closed = false
  constructor(private readonly validate: (provider: T) => void) {}
  register = (provider: T): (() => void) => {
    if (this.closed) {
      throw Error('Pet provider scope is closed.')
    }

    if (
      !provider ||
      typeof provider !== 'object' ||
      typeof provider.id !== 'string' ||
      !/^[a-z0-9][a-z0-9-]*$/.test(provider.id)
    ) {
      throw TypeError('Provider id must be lowercase kebab-case.')
    }

    if (typeof provider.name !== 'string' || !provider.name.trim()) {
      throw TypeError('Provider name is required.')
    }

    if (provider.timeoutMs !== undefined && (!Number.isFinite(provider.timeoutMs) || provider.timeoutMs <= 0)) {
      throw TypeError('Invalid provider timeout.')
    }

    this.validate(provider)

    if (this.values.has(provider.id)) {
      throw TypeError('Provider already registered: ' + provider.id)
    }

    this.values.set(provider.id, provider)

    return () => {
      if (this.values.get(provider.id) === provider) {
        this.values.delete(provider.id)
      }
    }
  }
  list = () => ({ providers: [...this.values.values()].map(provider => ({ id: provider.id, name: provider.name })) })
  close(): void {
    this.closed = true
    this.values.clear()
  }
}

function requireMethod(value: unknown, name: string): void {
  if (typeof value !== 'function') {
    throw TypeError(name + ' must be a function.')
  }
}

function validateVoice(provider: PetVoiceProvider): void {
  requireMethod(provider.synthesize, 'synthesize')

  if (provider.format !== undefined && !['mp3', 'wav'].includes(provider.format)) {
    throw TypeError('Unsupported voice format.')
  }

  if (!Array.isArray(provider.voices) || !provider.voices.length) {
    throw TypeError('At least one voice is required.')
  }

  const ids = new Set<string>()

  for (const voice of provider.voices) {
    if (
      !voice ||
      typeof voice.id !== 'string' ||
      !voice.id.trim() ||
      voice.id.includes('/') ||
      typeof voice.name !== 'string' ||
      !voice.name.trim() ||
      ids.has(voice.id)
    ) {
      throw TypeError('Invalid or duplicate voice.')
    }

    ids.add(voice.id)
  }
}

function validateMemory(provider: PetMemoryProvider): void {
  if (provider.id === 'native') {
    throw TypeError('native is reserved.')
  }

  if (![provider.recall, provider.capture, provider.generate].some(method => typeof method === 'function')) {
    throw TypeError('Memory provider needs recall, capture or generate.')
  }
}

function validateBalance(provider: PetBalanceProvider): void {
  requireMethod(provider.fetch, 'fetch')
  const credential = provider.credential

  if (
    credential !== undefined &&
    (!credential ||
      !['none', 'ref'].includes(credential.mode) ||
      (credential.mode === 'ref' && (typeof credential.ref !== 'string' || !credential.ref.trim())))
  ) {
    throw TypeError('Invalid balance credential specification.')
  }
}

export class PetProviderAudio {
  constructor(
    readonly bytes: Uint8Array,
    readonly contentType: string
  ) {}
}

export type PetAudioService = (request: PetAudioRequest, signal?: AbortSignal) => Promise<string>

export class VideoPetProviders {
  constructor(
    private readonly audioService?: PetAudioService,
    private readonly balanceServices?: PetBalanceServices
  ) {
    if (!audioService) {
      return
    }

    this.voice.register({
      id: 'hermes',
      name: 'Hermes',
      voices: [{ id: 'default', name: 'Profile default' }],
      timeoutMs: 60000,
      synthesize: async ({ text, voice, rate, signal }) => {
        const value = await audioService(
          { action: 'speak', text, voice: voice === 'default' ? '' : voice, speed: 1 + rate / 100 },
          signal
        )

        const match = /^data:(audio\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value)

        if (!match) {
          throw Error('Invalid audio response.')
        }

        return new PetProviderAudio(Buffer.from(match[2], 'base64'), match[1])
      }
    })
    this.speech.register({
      id: 'hermes',
      name: 'Hermes',
      timeoutMs: 60000,
      transcribe: ({ audio, signal }) => audioService({ action: 'hear', dataUrl: petRecordingDataUrl(audio) }, signal)
    })
  }

  readonly voice = new ProviderRegistry<PetVoiceProvider>(validateVoice)
  readonly speech = new ProviderRegistry<PetSpeechProvider>(provider =>
    requireMethod(provider.transcribe, 'transcribe')
  )
  readonly balance = new ProviderRegistry<PetBalanceProvider>(validateBalance)
  readonly memory = new ProviderRegistry<PetMemoryProvider>(validateMemory)
  private readonly nativeMemory: PetMemoryProvider = {
    id: 'native',
    name: 'Native memory',
    recall: request => request.prepared
  }
  private readonly active = new Set<AbortController>()
  private readonly cache = new Map<string, { provider: PetVoiceProvider; audio: PetProviderAudio }>()
  private queue = Promise.resolve()
  private queued = 0
  private closed = false

  voiceCatalog = () => ({
    providers: [...this.voice.values.values()].map(provider => ({
      id: provider.id,
      name: provider.name,
      voices: provider.voices.map(voice => ({ ...voice, id: provider.id + '/' + voice.id }))
    }))
  })
  api(own: (dispose: () => void) => void = () => {}) {
    const registration =
      <T extends NamedProvider>(registry: ProviderRegistry<T>) =>
      (provider: T) => {
        const dispose = registry.register(provider)
        own(dispose)

        return dispose
      }

    return {
      balance: { register: registration(this.balance), list: this.balance.list },
      voice: { register: registration(this.voice), list: this.voiceCatalog },
      speech: { register: registration(this.speech), list: this.speech.list },
      memory: {
        register: registration(this.memory),
        list: () => ({ providers: [{ id: 'native', name: this.nativeMemory.name }, ...this.memory.list().providers] }),
        resolve: (id: string) => this.memory.values.get(id) ?? this.nativeMemory
      }
    }
  }
  private async call<T>(
    timeout: number,
    outer: AbortSignal | undefined,
    task: (signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    if (this.closed || outer?.aborted) {
      throw Error('Pet provider request cancelled.')
    }

    const controller = new AbortController()
    this.active.add(controller)
    const abort = () => controller.abort()
    outer?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, timeout)

    let rejectAbort: () => void = () => {}

    try {
      const cancelled = new Promise<never>((_, reject) => {
        rejectAbort = () => reject(Error('Pet provider request cancelled or timed out.'))
        controller.signal.addEventListener('abort', rejectAbort, { once: true })
      })

      return await Promise.race([task(controller.signal), cancelled])
    } finally {
      clearTimeout(timer)
      outer?.removeEventListener('abort', abort)
      controller.signal.removeEventListener('abort', rejectAbort)
      this.active.delete(controller)
    }
  }
  async queryBalance(id: string, signal?: AbortSignal): Promise<PetBalanceResult> {
    const provider = this.balance.values.get(id)

    const failure = (reason: string, message?: string): PetBalanceResult => ({
      ok: false,
      provider: id,
      reason,
      message
    })

    if (!provider) {
      return failure('unsupported')
    }

    try {
      return await this.call(provider.timeoutMs ?? 20000, signal, async inner => {
        const credential = provider.credential
        const key = credential?.mode === 'ref' ? await this.balanceServices?.resolveKey(credential.ref, inner, id) : ''
        const resolveAccount = credential?.mode === 'none' ? this.balanceServices?.resolveAccount : undefined

        if ((credential?.mode === 'ref' && !key) || (credential?.mode === 'none' && !resolveAccount)) {
          return failure('credential-missing')
        }

        if (inner.aborted || this.balance.values.get(id) !== provider) {
          throw Error('Balance request cancelled.')
        }

        const result = await provider.fetch({
          provider: id,
          key: key ?? '',
          ...(resolveAccount ? { resolveAccount } : {})
        })

        if (inner.aborted || this.balance.values.get(id) !== provider) {
          throw Error('Balance provider was unloaded.')
        }

        return petBalanceResult(result, id)
      })
    } catch (error) {
      return failure('fetch-error', error instanceof Error ? error.message : String(error))
    }
  }
  async speak(body: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    if (this.closed || signal?.aborted) {
      return petCompatFailure('generate-error', 'Pet audio request cancelled.')
    }

    const text = typeof body.text === 'string' ? body.text.trim() : ''
    const voice = typeof body.voice === 'string' && body.voice ? body.voice : 'hermes/default'
    const rate = body.rate ?? '+0%'

    if (!text || text.length > 500 || typeof rate !== 'string' || !/^[+-]\d{1,3}%$/.test(rate)) {
      return petCompatFailure('bad-request', 'Supply text (1?500 characters), voice and rate such as +0%.')
    }

    const percent = Number(rate.slice(0, -1))

    if (percent < -50 || percent > 100) {
      return petCompatFailure('bad-request', 'rate must be between -50% and +100%.')
    }

    const slash = voice.indexOf('/'),
      provider =
        this.voice.values.get(voice.slice(0, slash)) ??
        (this.audioService && (slash < 0 || voice.startsWith('edge/')) ? this.voice.values.get('hermes') : undefined),
      voiceId = provider?.id === 'hermes' && (slash < 0 || voice.startsWith('edge/')) ? voice : voice.slice(slash + 1)

    if (
      !provider ||
      !(
        provider.voices.some(item => item.id === voiceId) ||
        (provider.id === 'hermes' && (slash < 0 || voiceId.startsWith('edge/')))
      )
    ) {
      return petCompatFailure('bad-request', 'Unknown voice.')
    }

    const key = JSON.stringify([voice, percent, text]),
      cached = this.cache.get(key)

    if (cached?.provider === provider) {
      return cached.audio
    }

    if (this.queued >= 3) {
      return petCompatFailure('voice-busy', 'Voice queue is full.')
    }

    const submitted = Date.now()
    this.queued += 1

    const run = this.queue.then(async () => {
      if (Date.now() - submitted > 28000) {
        return petCompatFailure('voice-busy', 'Queued too long.')
      }

      if (this.voice.values.get(provider.id) !== provider) {
        return petCompatFailure('generate-error', 'Voice provider was unloaded.')
      }

      try {
        const result = await this.call(provider.timeoutMs ?? 15000, signal, signal =>
          provider.synthesize({ text, voice: voiceId, rate: percent, signal })
        )

        if (this.voice.values.get(provider.id) !== provider) {
          throw Error('Voice provider was unloaded.')
        }

        const bytes = result instanceof PetProviderAudio ? result.bytes : result

        if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 16 * 1024 * 1024) {
          throw Error('Invalid audio returned by provider.')
        }

        const audio =
          result instanceof PetProviderAudio
            ? result
            : new PetProviderAudio(bytes, provider.format === 'wav' ? 'audio/wav' : 'audio/mpeg')

        this.cache.set(key, { provider, audio })

        while (
          this.cache.size > 32 ||
          [...this.cache.values()].reduce((sum, entry) => sum + entry.audio.bytes.byteLength, 0) > 32 * 1024 * 1024
        ) {
          this.cache.delete(this.cache.keys().next().value!)
        }

        return audio
      } catch (error) {
        return petCompatFailure('generate-error', error instanceof Error ? error.message : String(error))
      }
    })

    this.queue = run.then(
      () => {},
      () => {}
    )

    try {
      return await run
    } finally {
      this.queued -= 1
    }
  }
  async hear(body: Record<string, unknown>, signal?: AbortSignal): Promise<VideoPetTranscriptionResult> {
    if (this.closed || signal?.aborted) {
      return petCompatFailure('generate-error', 'Pet audio request cancelled.')
    }

    const encoded = typeof body.audio === 'string' ? body.audio.trim() : ''

    if (!encoded || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) || encoded.replace(/=+$/, '').length % 4 === 1) {
      return petCompatFailure('bad-request', 'audio must be base64.')
    }

    const audio = Buffer.from(encoded, 'base64')

    if (!audio.length || audio.length > 7 * 1024 * 1024) {
      return petCompatFailure('bad-request', 'Invalid audio size.')
    }

    const providerId = typeof body.provider === 'string' && body.provider.trim() ? body.provider.trim() : 'hermes'

    const provider =
      this.speech.values.get(providerId) ??
      (this.audioService && providerId === 'dsh' ? this.speech.values.get('hermes') : undefined)

    if (!provider) {
      return petCompatFailure('bad-request', 'Unknown speech provider.')
    }

    try {
      const text = await this.call(provider.timeoutMs ?? 30000, signal, signal =>
        provider.transcribe({ audio, signal })
      )

      if (this.speech.values.get(provider.id) !== provider) {
        throw Error('Speech provider was unloaded.')
      }

      if (typeof text !== 'string') {
        throw Error('Invalid transcript returned by provider.')
      }

      return { ok: true, text }
    } catch (error) {
      return petCompatFailure(
        error instanceof Error && error.name === 'SpeechUnavailableError' ? 'unsupported' : 'generate-error',
        error instanceof Error ? error.message : String(error)
      )
    }
  }
  close(): void {
    this.closed = true

    for (const controller of this.active) {
      controller.abort()
    }

    for (const registry of [this.voice, this.speech, this.balance, this.memory]) {
      registry.close()
    }

    this.cache.clear()
  }
}
