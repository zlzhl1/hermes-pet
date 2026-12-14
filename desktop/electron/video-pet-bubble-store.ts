import type { VideoPetUtterance } from './video-pet-speech'

interface Waiting {
  line: VideoPetUtterance
  remaining: number
}

function priority(line: VideoPetUtterance) {
  if (line.manual || line.source === 'broadcast' || !line.source) {
    return 3
  }

  return line.source === 'whisper' ? 1 : 2
}

export class VideoPetBubbleStore {
  private readonly speech = new Map<string, VideoPetUtterance>()
  private readonly balance = new Map<string, VideoPetUtterance>()
  private readonly environment = new Map<string, VideoPetUtterance>()
  private readonly queues = new Map<string, Waiting[]>()
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  constructor(private readonly changed: () => void = () => {}) {}
  set(id: string, value: VideoPetUtterance) {
    if (value.balance || value.slot === 'environment') {
      ;(value.balance ? this.balance : this.environment).set(id, value)

      return
    }

    const now = Date.now()
    const current = this.speech.get(id)
    const queue = (this.queues.get(id) ?? []).filter(item => item.line.id !== value.id)
    let visible = value

    if (current && current.expiresAt > now && current.id !== value.id) {
      const rank = priority(value),
        active = priority(current)

      if (rank < active || (rank === active && rank < 3)) {
        visible = current

        if (value.expiresAt > now) {
          queue.push({ line: value, remaining: value.expiresAt - now })
        }
      } else if (active < rank) {
        queue.unshift({ line: current, remaining: current.expiresAt - now })
      }
    }

    queue.sort((a, b) => priority(b.line) - priority(a.line))
    this.queues.set(id, queue.slice(0, 8))
    this.speech.set(id, visible)
    this.schedule(id)
  }
  private schedule(id: string) {
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    const current = this.speech.get(id)

    if (!current || !this.queues.get(id)?.length) {
      return
    }

    const timer = setTimeout(
      () => {
        const next = this.queues.get(id)?.shift()

        if (!next) {
          return
        }

        // Audio requests are bound to the original presentation and cannot be resumed.
        this.speech.set(id, {
          ...next.line,
          expiresAt: Date.now() + next.remaining,
          audioHolding: false,
          audioRequestId: undefined,
          audioUrl: undefined
        })
        this.schedule(id)
        this.changed()
      },
      Math.max(0, current.expiresAt - Date.now())
    )

    timer.unref?.()
    this.timers.set(id, timer)
  }
  get(id: string) {
    return this.speech.get(id)
  }
  has(id: string) {
    return this.speech.has(id)
  }
  delete(id: string) {
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    this.queues.delete(id)

    return this.speech.delete(id)
  }
  retain(ids: string[]) {
    const live = new Set(ids)

    for (const key of this.speech.keys()) {
      if (!live.has(key)) {
        this.delete(key)
      }
    }

    for (const slot of [this.balance, this.environment]) {
      for (const key of slot.keys()) {
        if (!live.has(key)) {
          slot.delete(key)
        }
      }
    }
  }
  ambient(id: string) {
    return [this.balance.get(id), this.environment.get(id)].filter((v): v is VideoPetUtterance => !!v)
  }
  clear() {
    this.retain([])
  }
}
