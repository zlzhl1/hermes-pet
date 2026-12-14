import { afterEach, expect, test, vi } from 'vitest'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { videoPetScope } from '@/store/video-pets'
import { videoPetSessionScope } from './video-pet-session-focus'
vi.mock('@/store/gateway', () => ({ activeGatewayConnectionId: () => 'local' }))
afterEach(() => {
  $connection.set(null)
  $activeGatewayProfile.set('default')
})
test('a legacy pet focus retains an exact owner and refuses stale or foreign session scopes', () => {
  $connection.set(null)
  $activeGatewayProfile.set('default')
  const scope = videoPetScope(null, 'default')
  expect(videoPetSessionScope(scope)).toEqual({
    workspaceMode: 'sessions',
    ownerRoute: { connectionId: 'local', profile: 'default' }
  })
  expect(videoPetSessionScope(videoPetScope(null, 'other'))).toBeUndefined()
  expect(
    videoPetSessionScope(scope, {
      workspaceMode: 'sessions',
      ownerRoute: { connectionId: 'remote', profile: 'default' }
    })
  ).toBeUndefined()
  const existing = {
    workspaceMode: 'bots' as const,
    ownerRoute: { connectionId: 'local', profile: 'default', targetProfile: 'backend-profile' }
  }
  expect(videoPetSessionScope(scope, existing)).toEqual(existing)
})
