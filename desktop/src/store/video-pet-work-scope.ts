import { computed } from 'nanostores'

import { stableRecord } from '@/lib/stable-array'
import { videoPetOwnerMatches, videoPetWorkDetails } from '@/lib/video-pet-work-details'

import { $activeGatewayProfile } from './profile'
import { $connection, $selectedStoredSessionId, $sessions, lineageAliases } from './session'
import { ambientGatewayOwnsEverySession } from './session-owner-resolution'
import { $sessionStates, knownOwnerForSession } from './session-states'
import { $todosBySession } from './todos'
import { activeVideoPetWorkPreferences, videoPetScheduledSession } from './video-pet-work-preferences'
import { $videoPets, videoPetScope } from './video-pets'

export function videoPetOwnsSession(id: string): boolean {
  const connection = $connection.get(),
    profile = $activeGatewayProfile.get()

  const snapshot = $videoPets.get()

  if (!snapshot || snapshot.scope !== videoPetScope(connection, profile)) {
    return false
  }
  const key = connection?.connectionId ?? (connection?.mode === 'remote' ? connection.baseUrl : 'local')
  let owner = knownOwnerForSession(id)

  if (!owner) {
    const runtime = Object.entries($sessionStates.get()).find(([, state]) => state.storedSessionId === id)?.[0]

    if (runtime) {
      owner = knownOwnerForSession(runtime)
    }
  }

  return videoPetOwnerMatches(owner, key, profile, ambientGatewayOwnsEverySession())
}

export function silentVideoPetSession(id: string): boolean {
  return (
    !videoPetOwnsSession(id) || (!!activeVideoPetWorkPreferences()?.automationSilent && videoPetScheduledSession(id))
  )
}

let previous: Record<string, string> = {}
export const $videoPetWorkDetails = computed(
  [
    $sessionStates,
    $todosBySession,
    $videoPets,
    $selectedStoredSessionId,
    $connection,
    $activeGatewayProfile,
    $sessions
  ],
  (states, todos, snapshot, selected, _connection, _profile, sessions) => {
    const bySession: Record<string, string> = {}

    for (const [runtime, state] of Object.entries(states)) {
      if (silentVideoPetSession(runtime)) {
        continue
      }
      const text = videoPetWorkDetails(state, todos[runtime] ?? [])

      if (text) {
        for (const alias of lineageAliases(state.storedSessionId ?? runtime, sessions)) {
          bySession[alias] = text
        }
      }
    }

    const next: Record<string, string> = {}
    const global = (selected && bySession[selected]) || Object.values(bySession)[0]

    if (global) {
      next['*'] = global
    }

    for (const pet of snapshot?.pets ?? []) {
      if (pet.chatSessionId && bySession[pet.chatSessionId]) {
        next[pet.id] = bySession[pet.chatSessionId]
      }
    }

    return (previous = stableRecord(previous, next))
  }
)
