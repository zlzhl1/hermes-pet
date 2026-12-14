import type { VideoPetUtterance } from './video-pet-speech'

export interface VideoPetVoiceEvent {
  utteranceId: string
  requestId: string
  phase: 'prepare' | 'release'
  manual?: boolean
}

// The host owns the deadline so the web and desktop bubbles disappear together.
export function petVoiceEvent(
  current: VideoPetUtterance | undefined,
  event: VideoPetVoiceEvent,
  now: number
): VideoPetUtterance | undefined {
  if (
    !current ||
    !event ||
    current.id !== event.utteranceId ||
    typeof event.requestId !== 'string' ||
    !event.requestId ||
    event.requestId.length > 100
  )
    return current
  if (event.phase === 'prepare') {
    if (current.audioRequestId === event.requestId || (current.expiresAt <= now && !event.manual)) return current
    return {
      ...current,
      audioUrl: undefined,
      audioRequestId: event.requestId,
      audioHolding: true,
      manual: event.manual === true,
      error: undefined,
      expiresAt: now + 50_000
    }
  }
  if (
    event.phase !== 'release' ||
    current.audioRequestId !== event.requestId ||
    !current.audioHolding ||
    current.expiresAt <= now
  )
    return current
  return { ...current, audioHolding: false, expiresAt: now + 1500 }
}
