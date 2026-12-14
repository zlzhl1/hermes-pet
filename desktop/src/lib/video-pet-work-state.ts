import type { VideoPet, VideoPetWorkState } from '../../electron/video-pet-types'
import type { PetActivity } from '../store/pet'

export function videoPetWorkState(activity: PetActivity, result: boolean): VideoPetWorkState | null {
  if (activity.awaitingInput) {
    return 'waiting'
  }

  if (activity.error) {
    return 'error'
  }

  if (!activity.busy && (activity.justCompleted || activity.celebrate)) {
    return 'success'
  }

  if (!activity.busy) {
    return null
  }

  if (activity.toolRunning) {
    return 'working'
  }

  if (result) {
    return 'result'
  }

  return activity.reasoning ? 'thinking' : 'working'
}

export function sessionVideoPetWork(
  pets: readonly Pick<VideoPet, 'id' | 'chatSessionId'>[],
  selected: string | null,
  working: readonly string[],
  waiting: readonly string[],
  foreground: VideoPetWorkState | null,
  isSilent?: (sessionId: string) => boolean
): Record<string, VideoPetWorkState> {
  const state: Record<string, VideoPetWorkState> = {}
  const busy = new Set(working)
  const attention = new Set(waiting)

  for (const pet of pets) {
    const session = pet.chatSessionId

    if (!session || isSilent?.(session)) {
      continue
    }

    if (attention.has(session)) {
      state[pet.id] = 'waiting'
    } else if (
      session === selected &&
      foreground &&
      !['working', 'waiting'].includes(foreground) &&
      (foreground !== 'success' || !busy.has(session))
    ) {
      state[pet.id] = foreground
    } else if (busy.has(session)) {
      state[pet.id] = 'working'
    }
  }

  return state
}

export function silenceVideoPetAutomation(
  activity: PetActivity,
  selected: string | null,
  working: readonly string[],
  waiting: readonly string[],
  scheduled: (id: string) => boolean
): PetActivity {
  return {
    ...(selected && !scheduled(selected) ? activity : {}),
    busy: working.some(id => !scheduled(id)),
    awaitingInput: waiting.some(id => !scheduled(id))
  }
}
