import type { OpenSessionWorkspaceScope } from '@/app/open-session'
import { activeGatewayConnectionId } from '@/store/gateway'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { videoPetScope } from '@/store/video-pets'
/** A legacy script belongs to the pet profile; it cannot select a foreign session's owner. */
export function videoPetSessionScope(
  scope: string,
  existing?: OpenSessionWorkspaceScope
): OpenSessionWorkspaceScope | undefined {
  const connection = $connection.get(),
    profile = $activeGatewayProfile.get()
  if (scope !== videoPetScope(connection, profile)) return
  const connectionId = activeGatewayConnectionId() ?? connection?.connectionId
  if (!connectionId) return
  const owner = existing?.ownerRoute
  if (owner && (owner.connectionId !== connectionId || owner.profile !== profile)) return
  return {
    ...existing,
    workspaceMode: existing?.workspaceMode ?? 'sessions',
    ownerRoute: owner ?? { connectionId, profile }
  }
}
