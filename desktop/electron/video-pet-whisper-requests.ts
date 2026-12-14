import { randomUUID } from 'node:crypto'
import { petCompatFailure } from './video-pet-compat-state'

export type PetWhisperResult =
  { ok: true; text: string; image?: string } | { ok: false; reason: string; message: string }
/** Requests belong to one compatibility instance and are revoked with its profile. */
export class PetWhisperRequests {
  private readonly waiting = new Map<string, (value: PetWhisperResult) => void>()
  request(send: (id: string) => void, signal?: AbortSignal): Promise<PetWhisperResult> {
    if (signal?.aborted) return Promise.resolve(petCompatFailure('cancelled', 'Request cancelled.'))
    return new Promise(resolve => {
      const id = randomUUID()
      const abort = () => finish(petCompatFailure('cancelled', 'Request cancelled.'))
      const timer = setTimeout(() => finish(petCompatFailure('generate-error', 'Whisper request timed out.')), 65000)
      const finish = (value: PetWhisperResult) => {
        if (!this.waiting.delete(id)) return
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        resolve(value)
      }
      this.waiting.set(id, finish)
      signal?.addEventListener('abort', abort, { once: true })
      try {
        send(id)
      } catch (error) {
        finish(petCompatFailure('generate-error', String(error)))
      }
    })
  }
  finish(id: string, value: unknown): void {
    if (!value || typeof value !== 'object') return
    const result = value as Record<string, unknown>
    if (result.ok === true && typeof result.text === 'string') {
      this.waiting.get(id)?.({
        ok: true,
        text: result.text,
        ...(typeof result.image === 'string' ? { image: result.image } : {})
      })
    } else if (result.ok === false && typeof result.reason === 'string' && typeof result.message === 'string') {
      this.waiting.get(id)?.({ ok: false, reason: result.reason, message: result.message })
    }
  }
  close(): void {
    for (const finish of [...this.waiting.values()]) finish(petCompatFailure('profile-inactive', 'Pet API closed.'))
  }
}
