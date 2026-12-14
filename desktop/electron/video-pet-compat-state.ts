import { randomUUID } from 'node:crypto'

export interface PetCompatLeaf {
  counter: number
  data: unknown
}
export interface PetCompatSnapshot {
  counter: number
  sections: Record<string, PetCompatLeaf>
  pets: Record<string, Record<string, PetCompatLeaf>>
}
export interface PetCompatFailure {
  ok: false
  reason: string
  message: string
  cause?: string
  expiresAt?: number
}
export const petCompatFailure = (reason: string, message: string): PetCompatFailure => ({ ok: false, reason, message })

export class PetCompatState {
  private counter = 0
  private readonly sections = Object.fromEntries(
    ['balance', 'workStatus', 'notify', 'config', 'menu', 'focusSession', 'env'].map(name => [
      name,
      { counter: 0, data: null } as PetCompatLeaf
    ])
  )
  private readonly pets = new Map<string, Record<string, PetCompatLeaf>>()
  private readonly listeners = new Set<() => void>()
  constructor(
    private readonly now = Date.now,
    private readonly changed?: () => void
  ) {}

  read(): PetCompatSnapshot {
    return structuredClone({ counter: this.counter, sections: this.sections, pets: Object.fromEntries(this.pets) })
  }
  private leaf(data: unknown): PetCompatLeaf {
    this.counter = Math.max(this.now(), this.counter + 1)

    return { counter: this.counter, data }
  }
  section(name: string, data: unknown): void {
    this.sections[name] = this.leaf(data)
    this.wake()
  }
  pet(id: string, name: string, data: unknown): void {
    const entry =
      this.pets.get(id) ??
      Object.fromEntries(
        ['say', 'anim', 'position', 'throw', 'lock', 'sleep'].map(key => [key, { counter: 0, data: null }])
      )

    entry[name] = this.leaf(data)
    this.pets.set(id, entry)
    this.wake()
  }
  remove(id: string): void {
    if (this.pets.delete(id)) {
      this.section('config', {})
    }
  }
  wake(): void {
    this.changed?.()

    for (const listener of [...this.listeners]) {
      listener()
    }
  }
  wait(since: number, timeout: number, signal: AbortSignal): Promise<PetCompatSnapshot> {
    if (this.counter !== since || signal.aborted) {
      return Promise.resolve(this.read())
    }

    if (this.listeners.size >= 128) {
      throw new Error('Too many pending pet requests.')
    }

    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer)
        this.listeners.delete(finish)
        signal.removeEventListener('abort', finish)
        resolve(this.read())
      }

      const timer = setTimeout(finish, Math.min(10_000, Math.max(0, timeout)))
      this.listeners.add(finish)
      signal.addEventListener('abort', finish, { once: true })
    })
  }
}

interface PetCompatLock {
  id: string
  ttl: number
  expiresAt: number
}
export class PetCompatLocks {
  private readonly locks = new Map<string, PetCompatLock>()
  private readonly lost = new Map<string, { id: string; cause: string }>()
  constructor(
    private readonly changed: (pet: string, deadline: number) => void,
    private readonly now = Date.now
  ) {}
  deadline(pet: string): number {
    return this.locks.get(pet)?.expiresAt ?? 0
  }
  private current(pet: string): PetCompatLock | undefined {
    const current = this.locks.get(pet)

    if (current && current.expiresAt <= this.now()) {
      this.drop(pet, 'expired')

      return undefined
    }

    return current
  }
  private failure(pet: string, id: string): PetCompatFailure {
    return {
      ...petCompatFailure('lock-lost', 'The pet lock is no longer owned by this caller.'),
      cause: this.lost.get(pet)?.id === id ? this.lost.get(pet)!.cause : 'unknown'
    }
  }
  gate(pet: string, id: string): { ok: true } | PetCompatFailure {
    const current = this.current(pet)

    if (current && !id) {
      return petCompatFailure('lock-required', 'This pet is locked; supply lock=<lockId>.')
    }

    if (id && current?.id !== id) {
      return this.failure(pet, id)
    }

    return { ok: true }
  }
  acquire(pet: string, body: Record<string, unknown>) {
    if (body.lockId != null && typeof body.lockId !== 'string') {
      return petCompatFailure('bad-request', 'lockId must be a string.')
    }

    const id = typeof body.lockId === 'string' ? body.lockId.trim() : ''
    const current = this.current(pet)

    if (id && current?.id !== id) {
      return this.failure(pet, id)
    }

    if (!id && current) {
      return { ...petCompatFailure('locked', 'This pet is already locked.'), expiresAt: current.expiresAt }
    }

    const ttl = body.ttl ?? current?.ttl ?? 120_000

    if (typeof ttl !== 'number' || !Number.isFinite(ttl) || ttl < 1000 || ttl > 1_800_000) {
      return petCompatFailure('bad-request', 'ttl must be 1000–1800000 milliseconds.')
    }

    const record = { id: id || randomUUID(), ttl, expiresAt: this.now() + ttl }
    this.locks.set(pet, record)

    if (!id) {
      this.lost.delete(pet)
    }

    this.changed(pet, record.expiresAt)

    return { ok: true as const, lockId: record.id, petId: pet, expiresAt: record.expiresAt }
  }
  release(pet: string, body: Record<string, unknown>) {
    if (body.lockId != null && typeof body.lockId !== 'string') {
      return petCompatFailure('bad-request', 'lockId must be a string.')
    }

    const id = typeof body.lockId === 'string' ? body.lockId.trim() : ''
    const force = body.force === true

    if ((!id && !force) || (id && force)) {
      return petCompatFailure('bad-request', 'Supply either lockId or force=true.')
    }

    const current = this.current(pet)

    if (!current) {
      return { ok: true as const }
    }

    if (!force && id !== current.id) {
      return this.failure(pet, id)
    }

    this.drop(pet, force ? 'preempted' : 'released')

    return { ok: true as const }
  }
  drop(pet: string, cause = 'preempted'): void {
    const current = this.locks.get(pet)

    if (!current) {
      return
    }

    this.locks.delete(pet)
    this.lost.set(pet, { id: current.id, cause })
    this.changed(pet, 0)
  }
}

export interface PetCompatMenuItem {
  owner: string
  label: string
  target: 'web' | 'desktop' | 'both'
}
export class PetCompatMenus {
  private readonly owners = new Map<
    string,
    { target: PetCompatMenuItem['target']; events: Map<string, string | null> }
  >()
  private readonly waiters = new Set<() => void>()
  constructor(private readonly changed: () => void) {}
  private valid(value: unknown, length: number): value is string {
    return (
      typeof value === 'string' &&
      !!value.trim() &&
      value.trim().length <= length &&
      Array.from(value).every(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)
    )
  }
  register(body: Record<string, unknown>) {
    if (!this.valid(body.owner, 64)) {
      return petCompatFailure('invalid-owner', 'owner must contain 1–64 display characters.')
    }

    if (!Array.isArray(body.labels) || !body.labels.length) {
      return petCompatFailure('invalid-labels', 'labels must be a nonempty array.')
    }

    if (body.labels.length > 20) {
      return petCompatFailure('too-many-items', 'At most 20 items per owner.')
    }

    if (!body.labels.every(label => this.valid(label, 32))) {
      return petCompatFailure('invalid-label', 'Each label must contain 1–32 display characters.')
    }

    const target = body.target ?? 'both'

    if (typeof target !== 'string' || !['web', 'desktop', 'both'].includes(target)) {
      return petCompatFailure('invalid-target', 'target must be web, desktop or both.')
    }

    const owner = body.owner.trim()

    if (!this.owners.has(owner) && this.owners.size >= 32) {
      return petCompatFailure('too-many-owners', 'At most 32 menu owners.')
    }

    this.owners.set(owner, {
      target: target as PetCompatMenuItem['target'],
      events: new Map(body.labels.map(label => [label.trim(), null]))
    })
    this.changed()
    this.wake()

    return { ok: true as const }
  }
  clear(owner: string) {
    if (!this.valid(owner, 64)) {
      return petCompatFailure('invalid-owner', 'Invalid owner.')
    }

    const removed = this.owners.get(owner.trim())?.events.size ?? 0
    this.owners.delete(owner.trim())
    this.changed()
    this.wake()

    return { ok: true as const, removed }
  }
  items(): PetCompatMenuItem[] {
    return [...this.owners].flatMap(([owner, entry]) =>
      [...entry.events.keys()].map(label => ({ owner, label, target: entry.target }))
    )
  }
  click(owner: string, label: string, pet: string): boolean {
    const entry = this.owners.get(owner)

    if (!entry?.events.has(label) || !pet) {
      return false
    }

    entry.events.set(label, pet)
    this.wake()

    return true
  }
  take(owner: string) {
    const entry = this.owners.get(owner)

    if (!entry) {
      return null
    }

    const events = Object.fromEntries(entry.events)

    for (const label of entry.events.keys()) {
      entry.events.set(label, null)
    }

    return events
  }
  hasEvents(owner: string): boolean {
    return [...(this.owners.get(owner)?.events.values() ?? [])].some(Boolean)
  }
  private wake(): void {
    for (const listener of [...this.waiters]) {
      listener()
    }
  }
  poll(owner: string, timeout: number, signal: AbortSignal): Promise<Record<string, string | null> | null> {
    if (!this.owners.has(owner) || this.hasEvents(owner) || !timeout || signal.aborted) {
      return Promise.resolve(this.take(owner))
    }

    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer)
        this.waiters.delete(check)
        signal.removeEventListener('abort', finish)
        resolve(signal.aborted ? null : this.take(owner))
      }

      const check = () => {
        if (!this.owners.has(owner) || this.hasEvents(owner)) {
          finish()
        }
      }

      const timer = setTimeout(finish, timeout)
      this.waiters.add(check)
      signal.addEventListener('abort', finish, { once: true })
    })
  }
}
