import { randomUUID } from 'node:crypto'

export type PetPlaybackStatus = 'accepted' | 'playing' | 'ended' | 'failed' | 'cancelled'
export interface PetPlaybackRecord {
  playbackId: string
  petId: string
  name: string
  status: PetPlaybackStatus
  createdAt: number
  updatedAt: number
  endedAt?: number
  reason?: string
}
export const petPlaybackTerminal = (status: string) => ['ended', 'failed', 'cancelled'].includes(status)
export const petPlaybackStatus = (status: unknown): status is PetPlaybackStatus =>
  typeof status === 'string' && ['accepted', 'playing', 'ended', 'failed', 'cancelled'].includes(status)

/** Receipts advance only from renderer reports; accepting a command does not
 * mean its media decoded, started or finished. */
export class PetCompatPlayback {
  private readonly records = new Map<string, PetPlaybackRecord>()
  private readonly active = new Map<string, string>()
  private readonly listeners = new Set<() => void>()
  constructor(private readonly now = Date.now) {}
  private sweep(): void {
    for (const [id, record] of this.records) {
      if (petPlaybackTerminal(record.status) && this.now() - record.updatedAt >= 60_000) this.records.delete(id)
    }
  }
  create(petId: string, name: string): PetPlaybackRecord {
    this.sweep()
    if (this.records.size >= 1024) throw new Error('Too many retained pet playback records.')
    this.cancel(petId, 'superseded')
    const now = this.now()
    const record: PetPlaybackRecord = {
      playbackId: randomUUID(),
      petId,
      name,
      status: 'accepted',
      createdAt: now,
      updatedAt: now
    }
    this.records.set(record.playbackId, record)
    this.active.set(petId, record.playbackId)
    return { ...record }
  }
  get(id: string): PetPlaybackRecord | undefined {
    this.sweep()
    const record = this.records.get(id)
    return record && { ...record }
  }
  report(id: string, status: unknown, reason?: unknown): 'ok' | 'ignored' | 'unknown' | 'invalid' {
    this.sweep()
    const record = this.records.get(id)
    if (!record) return 'unknown'
    if (!petPlaybackStatus(status) || status === 'accepted') return 'invalid'
    if (petPlaybackTerminal(record.status) || record.status === status) return 'ignored'
    record.status = status
    record.updatedAt = this.now()
    if (status === 'ended') record.endedAt = record.updatedAt
    if (typeof reason === 'string' && reason) record.reason = reason.slice(0, 400)
    if (petPlaybackTerminal(status) && this.active.get(record.petId) === id) this.active.delete(record.petId)
    for (const listener of [...this.listeners]) listener()
    return 'ok'
  }
  cancel(petId: string, reason: string): void {
    const id = this.active.get(petId)
    if (id) this.report(id, 'cancelled', reason)
  }
  close(): void {
    for (const petId of [...this.active.keys()]) this.cancel(petId, 'host-closed')
  }
  wait(
    id: string,
    statuses: PetPlaybackStatus[],
    timeout: number,
    signal: AbortSignal
  ): Promise<(PetPlaybackRecord & { matched: boolean }) | undefined> {
    const record = this.get(id)
    if (!record) return Promise.resolve(undefined)
    if (statuses.includes(record.status) || signal.aborted)
      return Promise.resolve({ ...record, matched: statuses.includes(record.status) })
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer)
        this.listeners.delete(check)
        signal.removeEventListener('abort', finish)
        const current = this.get(id)
        resolve(current && { ...current, matched: statuses.includes(current.status) })
      }
      const check = () => {
        const current = this.get(id)
        if (!current || statuses.includes(current.status)) finish()
      }
      const timer = setTimeout(finish, timeout)
      this.listeners.add(check)
      signal.addEventListener('abort', finish, { once: true })
    })
  }
}
