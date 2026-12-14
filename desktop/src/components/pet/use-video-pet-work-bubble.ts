import { useEffect, useMemo, useState } from 'react'
import { videoPetWorkText } from '../../../electron/video-pet-work-text'
import type { VideoPet } from '../../../electron/video-pet-types'
export function useVideoPetWorkBubble(pet: VideoPet, now: number, hover: boolean) {
  const state = pet.workState ?? null
  const [phase, setPhase] = useState({ state, since: Date.now() })
  useEffect(() => {
    setPhase({ state, since: Date.now() })
  }, [state])
  const texts = JSON.stringify(pet.settings.workStatusTexts)
  const text = useMemo(
    () => (state ? videoPetWorkText(pet.settings, state, pet.workTask) : undefined),
    [state, texts, pet.workTask]
  )
  const terminal = state === 'success' || state === 'error'
  const enabled = pet.settings.workStatusEnabled && !pet.sleeping && (pet.lockedUntil ?? 0) <= now
  const visible = enabled && state && phase.state === state && text && (!terminal || now < phase.since + 10000 || hover)
  return visible ? { text, terminal } : null
}
