import { useEffect } from 'react'

import { openSession, type OpenSessionNavigate } from '@/app/open-session'
import { setPetActivity } from '@/store/pet'
import { requestSessionResume } from '@/store/session'
import { $attentionSessionIds, $workingSessionIds } from '@/store/session-states'
import { isAuxiliaryWindow } from '@/store/windows'

import type { GatewayRequester } from '../types'

import { useVideoPetChat } from './use-video-pet-chat'
import { useVideoPetSpeech } from './use-video-pet-speech'

/**
 * Mirror "any open session is running the agent" into the pet's `busy` flag.
 *
 * `toolRunning` / `reasoning` are set only inside the per-session message-stream
 * hook (`use-message-stream/gateway-event.ts`), which is mounted for the
 * foreground session alone — so a background session running tools left the pet
 * stuck in `idle` (#84282). `$workingSessionIds` is a store-level computed over
 * every session's authoritative `busy` state (the same cross-session source
 * `$attentionSessionIds` provides for the `waiting` pose), so it stays live
 * regardless of which session is rendered. `derivePetState` maps `busy` to the
 * `run` pose, so any working session — foreground or background — now animates
 * the pet, while the foreground stream's finer `toolRunning` / `reasoning`
 * signals still refine run-vs-review for the visible session.
 */
export function syncPetBusyFromSessions(): void {
  setPetActivity({ busy: $workingSessionIds.get().length > 0 })
}

interface PetBridgeParams {
  requestGateway: GatewayRequester
  navigate: OpenSessionNavigate
}

export function usePetBridge({ requestGateway, navigate }: PetBridgeParams): void {
  useVideoPetSpeech()
  useVideoPetChat({
    requestGateway,
    openChatSession: (sessionId, owner) => {
      requestSessionResume(sessionId, owner)
      openSession(sessionId, navigate, 'main')
    }
  })

  useEffect(() => {
    if (!isAuxiliaryWindow()) {
      return window.hermesDesktop?.videoPets?.onOpenPanel(panel => {
        const routes = {
          billing: '/settings?tab=billing',
          pets: '/settings?tab=config%3Aappearance&page=pet',
          todos: '/settings?tab=config%3Aappearance&page=pet&panel=todos',
          notes: '/settings?tab=config%3Aappearance&page=pet&panel=notes'
        }

        navigate(routes[panel])
      })
    }
  }, [navigate])

  // Mirror "a session is blocked on the user" (clarify/approval) into the pet's
  // awaitingInput flag so it shows the `waiting` pose.
  useEffect(() => {
    const sync = () => setPetActivity({ awaitingInput: $attentionSessionIds.get().length > 0 })

    sync()

    return $attentionSessionIds.listen(sync)
  }, [])

  // Mirror "any session is running the agent" into the pet's busy flag so the
  // pet reacts to background sessions too, not just the foreground one (#84282).
  useEffect(() => {
    syncPetBusyFromSessions()

    return $workingSessionIds.listen(syncPetBusyFromSessions)
  }, [])
}
