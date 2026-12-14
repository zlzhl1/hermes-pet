import { atom, computed, onMount } from 'nanostores'

import { stableRecord } from '@/lib/stable-array'
import { sessionVideoPetWork, silenceVideoPetAutomation, videoPetWorkState } from '@/lib/video-pet-work-state'

import type { VideoPetWorkState } from '../../electron/video-pet-types'

import { $petActivity } from './pet'
import { $activeGatewayProfile } from './profile'
import { $connection } from './session'
import { $activeSessionId, $cronSessions, $messagingSessions, $selectedStoredSessionId, $sessions } from './session'
import { $attentionSessionIds, $sessionStates, $workingSessionIds } from './session-states'
import { silentVideoPetSession } from './video-pet-work-scope'
import { $videoPets } from './video-pets'

export const $videoPetWork = atom<VideoPetWorkState | null>(null)

// Publishing a native frame also refreshes $videoPets. Don't echo the same
// session map back to the main process on every window or bubble update.
let previousWork: Record<string, VideoPetWorkState> = {}
export const $videoPetSessionWork = computed(
  [
    $videoPets,
    $selectedStoredSessionId,
    $workingSessionIds,
    $attentionSessionIds,
    $videoPetWork,
    $cronSessions,
    $sessions,
    $messagingSessions,
    $connection,
    $activeGatewayProfile,
    $sessionStates
  ],
  (snapshot, selected, working, waiting, foreground) => {
    const next = sessionVideoPetWork(
      snapshot?.pets ?? [],
      selected,
      working,
      waiting,
      foreground,
      silentVideoPetSession
    )

    return (previousWork = stableRecord(previousWork, next))
  }
)

export const $videoPetWorkOwner = computed(
  [
    $videoPetWork,
    $selectedStoredSessionId,
    $workingSessionIds,
    $attentionSessionIds,
    $sessionStates,
    $videoPets,
    $activeGatewayProfile,
    $connection
  ],
  (state, selected, working, waiting) => {
    if (!state) {
      return null
    }

    const candidates = state === 'waiting' ? waiting : state === 'success' || state === 'error' ? [] : working

    if (selected && (!candidates.length || candidates.includes(selected)) && !silentVideoPetSession(selected)) {
      return selected
    }

    return candidates.find(id => !silentVideoPetSession(id)) ?? null
  }
)

onMount($videoPetWork, () => {
  let wasRunning = false
  let resultUntil = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const current = () =>
    silenceVideoPetAutomation(
      $petActivity.get(),
      $selectedStoredSessionId.get() ?? $activeSessionId.get(),
      $workingSessionIds.get(),
      $attentionSessionIds.get(),
      silentVideoPetSession
    )

  const sync = () => {
    const activity = current()

    if (activity.busy && wasRunning && !activity.toolRunning) {
      resultUntil = performance.now() + 900
      clearTimeout(timer)
      timer = setTimeout(() => $videoPetWork.set(videoPetWorkState(current(), false)), 900)
    }

    wasRunning = Boolean(activity.busy && activity.toolRunning)
    $videoPetWork.set(videoPetWorkState(activity, performance.now() < resultUntil))
  }

  const stops = [
    $petActivity.subscribe(sync),
    $videoPets.listen(sync),
    $selectedStoredSessionId.listen(sync),
    $activeSessionId.listen(sync),
    $workingSessionIds.listen(sync),
    $attentionSessionIds.listen(sync),
    $cronSessions.listen(sync),
    $sessions.listen(sync),
    $sessionStates.listen(sync),
    $connection.listen(sync),
    $activeGatewayProfile.listen(sync),
    $messagingSessions.listen(sync)
  ]

  return () => {
    clearTimeout(timer)
    stops.forEach(stop => stop())
  }
})
