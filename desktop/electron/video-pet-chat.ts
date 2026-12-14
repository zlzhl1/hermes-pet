import { timeContextOf } from './video-pet-time-context/context'
import { petEnvironmentText, type PetEnvironment } from './video-pet-environment'
import type { PetChatImage, PetChatImageRef } from './video-pet-chat-image'
import { petCompatFailure } from './video-pet-compat-state'
import { petCompatId } from './video-pet-compat-actions'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import type { VideoPet, VideoPetSnapshot } from './video-pet-types'
import type { PetMemoryProvider } from './video-pet-providers'

export interface PetChatMessage {
  role: 'user' | 'assistant'
  content: string
  ts: number
  meme?: string
  action?: string
  image?: PetChatImageRef
}
export interface PetDialogueRequest {
  method: 'GET' | 'POST' | 'DELETE'
  requestId?: string
  text?: string
  attachment?: { mediaType: string; data: string }
  rounds?: number
  ts?: number[]
}
export interface PetDialogueResult {
  ok: boolean
  text?: string
  messages?: PetChatMessage[]
  message?: string
  reason?: string
  removed?: number
}
export interface PetChatPrepared {
  system: string
  history: PetChatMessage[]
  userText: string
}
export interface PetChatInput extends PetChatPrepared {
  image?: PetChatImageRef
  imageDataUrl?: string
  pool: { name: string; description: string }[]
  actions: string[]
  preferred?: { provider: string; model: string }
}
export type PetChatReply =
  | { ok: true; text: string; image?: string; action?: string }
  | { ok: false; reason: 'provider-missing' | 'generate-error'; message?: string }
export type PetChatMemory = Record<string, PetChatMessage[]>
export interface PetChatHost {
  environment?: (pet: VideoPet) => Promise<PetEnvironment>
  read: () => unknown
  save: (memory: PetChatMemory) => void
  snapshot: () => VideoPetSnapshot
  provider: (id: string) => PetMemoryProvider | undefined
  generate: (input: PetChatInput, signal: AbortSignal) => Promise<PetChatReply>
  publish: (pet: VideoPet, reply: Extract<PetChatReply, { ok: true }>) => void
  report: (message: string) => void
}
export function isPetChatReply(value: unknown): value is PetChatReply {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return item.ok === true
    ? typeof item.text === 'string' &&
        (!!item.text.trim() || typeof item.image === 'string' || typeof item.action === 'string') &&
        item.text.length <= 16000 &&
        (item.image === undefined || typeof item.image === 'string') &&
        (item.action === undefined || typeof item.action === 'string')
    : item.ok === false && ['provider-missing', 'generate-error'].includes(String(item.reason))
}
function isMessage(value: unknown): value is PetChatMessage {
  if (!value || typeof value !== 'object') return false
  const item = value as PetChatMessage
  return (
    ['user', 'assistant'].includes(item.role) &&
    typeof item.content === 'string' &&
    item.content.length <= 16000 &&
    Number.isSafeInteger(item.ts) &&
    item.ts >= 0
  )
}
function isPrepared(value: unknown): value is PetChatPrepared {
  if (!value || typeof value !== 'object') return false
  const item = value as PetChatPrepared
  return (
    typeof item.system === 'string' &&
    item.system.length <= 16000 &&
    typeof item.userText === 'string' &&
    item.userText.length > 0 &&
    item.userText.length <= 16000 &&
    Array.isArray(item.history) &&
    item.history.length <= 400 &&
    item.history.every(isMessage)
  )
}
export function petChatMemory(value: unknown): PetChatMemory {
  if (value === undefined) return Object.create(null) as PetChatMemory
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid pet chat history.')
  const result = Object.create(null) as PetChatMemory
  for (const [id, messages] of Object.entries(value)) {
    if (!Array.isArray(messages) || !messages.every(isMessage)) throw Error('Invalid pet chat history: ' + id)
    result[id] = messages
  }
  return result
}
async function invoke<T>(
  timeout: number,
  outer: AbortSignal,
  call: (signal: AbortSignal) => T | Promise<T>
): Promise<T> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  outer.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, Math.min(timeout, 120000))
  let cancel: () => void = () => {}
  try {
    if (outer.aborted) throw Error('Pet chat cancelled.')
    const cancelled = new Promise<never>((_, reject) => {
      cancel = () => reject(Error('Pet memory request cancelled or timed out.'))
      controller.signal.addEventListener('abort', cancel, { once: true })
    })
    return await Promise.race([Promise.resolve().then(() => call(controller.signal)), cancelled])
  } finally {
    clearTimeout(timer)
    outer.removeEventListener('abort', abort)
    controller.signal.removeEventListener('abort', cancel)
  }
}

export class VideoPetChat {
  private readonly epochs = new Map<string, number>()
  private readonly queues = new Map<string, Promise<unknown>>()
  constructor(private readonly host: PetChatHost) {}
  private memory() {
    return petChatMemory(this.host.read())
  }
  history(pet: VideoPet, rounds = normalizeVideoPetSpeech(pet.settings.speech).chatMemoryRounds) {
    const messages = this.memory()[pet.id] ?? []
    return { ok: true, messages: rounds ? messages.slice(-rounds * 2) : [], rounds }
  }
  delete(pet: VideoPet, times?: number[]) {
    this.epochs.set(pet.id, (this.epochs.get(pet.id) ?? 0) + 1)
    const memory = this.memory(),
      existing = memory[pet.id] ?? []
    if (times) memory[pet.id] = existing.filter(item => !times.includes(item.ts))
    else delete memory[pet.id]
    this.host.save(memory)
    return { ok: true, removed: existing.length - (memory[pet.id]?.length ?? 0) }
  }
  orphans(remove: boolean) {
    const memory = this.memory(),
      active = new Set(this.host.snapshot().pets.map(pet => pet.id))
    const orphans = Object.entries(memory)
      .filter(([id]) => !active.has(id))
      .map(([id, messages]) => ({
        entry: id,
        petId: id,
        messages: messages.length,
        lastTs: messages.at(-1)?.ts ?? 0
      }))
    if (remove) {
      for (const item of orphans) {
        delete memory[item.petId]
        this.epochs.set(item.petId, (this.epochs.get(item.petId) ?? 0) + 1)
      }
      this.host.save(memory)
    }
    return remove
      ? { ok: true, pets: orphans.length, messages: orphans.reduce((sum, item) => sum + item.messages, 0) }
      : { ok: true, orphans }
  }
  send(pet: VideoPet, text: string, signal: AbortSignal, image?: PetChatImage): Promise<PetChatReply> {
    const epoch = this.epochs.get(pet.id) ?? 0
    const current = this.queues.get(pet.id) ?? Promise.resolve()
    const run = current.catch(() => undefined).then(() => this.turn(pet, text, epoch, signal, image))
    this.queues.set(pet.id, run)
    void run
      .finally(() => {
        if (this.queues.get(pet.id) === run) this.queues.delete(pet.id)
      })
      .catch(() => undefined)
    return run
  }
  private async turn(
    pet: VideoPet,
    text: string,
    epoch: number,
    signal: AbortSignal,
    image?: PetChatImage
  ): Promise<PetChatReply> {
    try {
      if (signal.aborted || !this.host.snapshot().pets.some(item => item.id === pet.id))
        throw Error('Pet chat cancelled.')
      const settings = normalizeVideoPetSpeech(pet.settings.speech)
      const pool = settings.chatImageEnabled
        ? (pet.images ?? [])
            .slice(0, settings.chatImageLimit || undefined)
            .map(({ name, description }) => ({ name, description }))
        : []
      const actions = settings.chatAnimationEnabled ? (pet.actionGroups ?? []).map(group => group.name) : []
      const now = Date.now(),
        publicId = petCompatId(pet, this.host.snapshot().pets)
      const environment = await this.host.environment?.(pet)
      let prepared: PetChatPrepared = {
        system:
          settings.whisperPrompt +
          '\n你的名字是 ' +
          pet.settings.name +
          '。\n' +
          timeContextOf(new Date(now)) +
          (environment ? '\n当前环境：' + petEnvironmentText(environment) : ''),
        history: this.history(pet).messages,
        userText: text
      }
      const provider = this.host.provider(settings.chatMemoryProvider)
      if (provider?.recall) {
        try {
          const recalled = await invoke(provider.timeoutMs ?? 5000, signal, inner =>
            provider.recall!(
              {
                petId: publicId,
                userText: text,
                prepared: structuredClone(prepared),
                raw: {
                  environment,
                  persona: settings.whisperPrompt,
                  now,
                  memes: pool,
                  actions,
                  pet: {
                    id: publicId,
                    name: pet.settings.name,
                    entry: publicId,
                    display: { app: 'web', desktop: 'desktop', both: 'both', hidden: 'none' }[pet.settings.placement]
                  }
                }
              },
              inner
            )
          )
          if (recalled !== undefined && !isPrepared(recalled)) throw Error('Memory recall returned an invalid request.')
          if (isPrepared(recalled)) prepared = recalled
        } catch (error) {
          this.host.report(String(error))
        }
      }
      if (signal.aborted) throw Error('Pet chat cancelled.')
      const input: PetChatInput = {
        ...prepared,
        pool,
        actions,
        image: image?.ref,
        imageDataUrl: image?.dataUrl,
        preferred: { provider: settings.chatProvider, model: settings.chatModel }
      }
      const result = provider?.generate
        ? await invoke(provider.timeoutMs ?? 60000, signal, inner =>
            provider.generate!(input as unknown as Record<string, unknown>, inner)
          )
        : await this.host.generate(input, signal)
      if (!isPetChatReply(result)) throw Error('Pet generator returned an invalid reply.')
      if (!result.ok) return result
      if (signal.aborted || !this.host.snapshot().pets.some(item => item.id === pet.id))
        throw Error('Pet chat was cancelled or removed.')
      if (provider && this.host.provider(settings.chatMemoryProvider) !== provider)
        throw Error('Pet memory provider was unloaded.')
      const reply: Extract<PetChatReply, { ok: true }> = {
        ok: true,
        text: result.text.trim(),
        ...(pool.some(image => image.name === result.image) ? { image: result.image } : {}),
        ...(actions.includes(result.action ?? '') ? { action: result.action } : {})
      }
      if (!reply.text && !reply.image && !reply.action) throw Error('Pet generator returned no usable content.')
      const persisted = (this.epochs.get(pet.id) ?? 0) === epoch
      const memory = this.memory(),
        list = memory[pet.id] ?? []
      const ts = Math.max(Date.now(), (list.at(-1)?.ts ?? 0) + 1)
      memory[pet.id] = [
        ...list,
        { role: 'user', content: text, ts, image: image?.ref },
        { role: 'assistant', content: reply.text, ts, meme: reply.image, action: reply.action }
      ]
      if (persisted) this.host.save(memory)
      this.host.publish(pet, reply)
      if (persisted && provider?.capture)
        void Promise.resolve()
          .then(() =>
            provider.capture!({
              petId: publicId,
              userText: text,
              replyText: reply.text,
              image: reply.image,
              action: reply.action,
              ts
            })
          )
          .catch(error => this.host.report(String(error)))
      return reply
    } catch (error) {
      return { ...petCompatFailure('generate-error', String(error)), reason: 'generate-error' }
    }
  }
}
