import { VIDEO_PET_WORK_STATES, type VideoPet, type VideoPetWorkState } from './video-pet-types'
export interface WorkFrame {
  state: VideoPetWorkState | null
  task: string | null
  sessionId: string | null
}

const priorities: VideoPetWorkState[] = ['waiting', 'error', 'success', 'working', 'thinking', 'result']

export function preferExternal(native: VideoPetWorkState | null, external: VideoPetWorkState | null) {
  return !!external && (!native || priorities.indexOf(external) <= priorities.indexOf(native))
}

export function notificationFrame(kind: unknown, id: unknown, body: unknown) {
  if (typeof id !== 'string' || !id.trim() || id.length > 512) {
    return
  }
  const text = typeof body === 'string' ? body.slice(0, 2000) : ''

  switch (kind) {
    case 'approval':
      return { type: 'approval/requested', sessionId: id, reason: text }

    case 'input':
      return { type: 'question/requested', sessionId: id, questions: [{ question: text }] }

    case 'turnDone':
    case 'turnError': {
      const data =
        kind === 'turnDone'
          ? { reason: { kind: 'completed' }, text }
          : { reason: { kind: 'error', error: { message: text } } }

      return { type: 'session/event', sessionId: id, event: { type: 'turn/end', data } }
    }
  }
}

/** Validated work snapshots from the owning main renderer. */
export class VideoPetWorkStatus {
  private state: VideoPetWorkState | null = null
  private sessionId: string | null = null
  frame(): WorkFrame {
    return { state: this.state, task: this.state ? (this.tasks['*'] ?? null) : null, sessionId: this.sessionId }
  }
  private byPet: Record<string, VideoPetWorkState> = {}
  private tasks: Record<string, string> = {}
  forPet(pet: VideoPet) {
    return pet.chatSessionId ? (this.byPet[pet.id] ?? null) : this.state
  }
  task(pet: VideoPet) {
    return this.tasks[pet.chatSessionId ? pet.id : '*']
  }
  reset() {
    this.sessionId = null
    this.state = null
    this.byPet = {}
    this.tasks = {}
  }
  update(
    pets: readonly VideoPet[],
    state: VideoPetWorkState | null,
    byPet: unknown,
    tasks: unknown,
    owner?: unknown
  ): boolean {
    const sessionId = state && typeof owner === 'string' && owner.length <= 512 && owner.trim() ? owner : null

    const nextPets: Record<string, VideoPetWorkState> = {},
      nextTasks: Record<string, string> = {}

    const claimed = byPet && typeof byPet === 'object' ? (byPet as Record<string, VideoPetWorkState>) : {}

    for (const pet of pets) {
      if (pet.chatSessionId && Object.hasOwn(claimed, pet.id) && VIDEO_PET_WORK_STATES.includes(claimed[pet.id])) {
        nextPets[pet.id] = claimed[pet.id]
      }
    }

    if (tasks && typeof tasks === 'object') {
      for (const key of ['*', ...pets.map(pet => pet.id)]) {
        const text = (tasks as Record<string, unknown>)[key]

        if (typeof text === 'string' && text.length <= 2000) {
          nextTasks[key] = text
        }
      }
    }

    const changed =
      this.sessionId !== sessionId ||
      this.state !== state ||
      JSON.stringify(nextPets) !== JSON.stringify(this.byPet) ||
      JSON.stringify(nextTasks) !== JSON.stringify(this.tasks)

    this.sessionId = sessionId
    this.state = state
    this.byPet = nextPets
    this.tasks = nextTasks

    return changed
  }
}
