import { normalizeVideoPetWorkPreferences } from '../../electron/video-pet-work-preferences'
import { $activeGatewayProfile } from './profile'
import { $connection, ownerLookupSessionRows, sessionMatchesStoredId } from './session'
import { storedSessionIdForRuntimeId } from './session-states'
import { $videoPets, videoPetScope } from './video-pets'

function sessionRow(sessionId: string) {
  const stored = storedSessionIdForRuntimeId(sessionId) ?? sessionId
  return ownerLookupSessionRows().find(row => sessionMatchesStoredId(row, stored))
}
export function activeVideoPetWorkPreferences(sessionId?: string | null) {
  const snapshot = $videoPets.get(),
    connection = $connection.get(),
    profile = $activeGatewayProfile.get()
  if (!snapshot?.pets.length || snapshot.scope !== videoPetScope(connection, profile)) return
  const row = sessionId ? sessionRow(sessionId) : undefined
  if (row?.profile && row.profile !== profile) return
  if (row?.connection_id && row.connection_id !== connection?.connectionId) return
  const main = snapshot.pets.find(pet => pet.entryId === 'main') ?? snapshot.pets[0]
  return normalizeVideoPetWorkPreferences(main.settings)
}
export function videoPetScheduledSession(sessionId: string): boolean {
  return sessionRow(sessionId)?.source === 'cron'
}
export function videoPetNotificationPolicy(kind: string, sessionId?: string | null) {
  if (!['approval', 'input', 'turnDone', 'turnError', 'backgroundDone'].includes(kind)) return
  const preferences = activeVideoPetWorkPreferences(sessionId)
  if (!preferences) return
  return {
    allowed:
      preferences.notificationsEnabled &&
      !(preferences.automationSilent && !!sessionId && videoPetScheduledSession(sessionId)),
    whileFocused: preferences.notifyWhenFocused
  }
}
