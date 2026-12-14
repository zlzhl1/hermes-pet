import { randomUUID } from 'node:crypto'

export type PetServiceReply<T> = { ok: true; value: T } | { ok: false; message: string }

/** A profile owns the pending calls; closing it revokes all late replies. */
export class PetServiceRequests<T> {
  private readonly pending = new Map<string, (reply: PetServiceReply<T>) => void>()
  private closed = false
  constructor(
    private readonly valid: (value: unknown) => value is T,
    private readonly timeout = 60000
  ) {}

  request(send: (id: string) => void, signal?: AbortSignal): Promise<T> {
    if (this.closed || signal?.aborted) return Promise.reject(Error('Pet request cancelled.'))
    return new Promise((resolve, reject) => {
      const id = randomUUID()
      const finish = (reply: PetServiceReply<T>) => {
        if (!this.pending.delete(id)) return
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        if (reply.ok === true) resolve(reply.value)
        else reject(Error(reply.message))
      }
      const abort = () => finish({ ok: false, message: 'Pet request cancelled.' })
      const timer = setTimeout(() => finish({ ok: false, message: 'Pet request timed out.' }), this.timeout)
      this.pending.set(id, finish)
      signal?.addEventListener('abort', abort, { once: true })
      try {
        send(id)
      } catch {
        finish({ ok: false, message: 'Pet service unavailable.' })
      }
    })
  }

  finish(id: string, value: unknown): void {
    if (!value || typeof value !== 'object') return
    const reply = value as Record<string, unknown>
    if (reply.ok === true && this.valid(reply.value)) this.pending.get(id)?.({ ok: true, value: reply.value })
    else if (reply.ok === false && typeof reply.message === 'string')
      this.pending.get(id)?.({ ok: false, message: reply.message.slice(0, 1000) })
  }

  close(): void {
    this.closed = true
    for (const finish of [...this.pending.values()]) finish({ ok: false, message: 'Pet profile changed.' })
  }
}
