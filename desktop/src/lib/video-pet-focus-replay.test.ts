import { atom } from 'nanostores'
import { afterEach, expect, test, vi } from 'vitest'
import { observeVideoPetFocus } from './video-pet-focus-replay'
import { $connection } from '@/store/session'
import { $activeGatewayProfile } from '@/store/profile'
import { $videoPets, videoPetScope } from '@/store/video-pets'
import type { PetCompatSnapshot } from '../../electron/video-pet-compat-state'
import type { VideoPetBridge } from '../../electron/video-pet-types'

vi.mock('@/store/session', () => ({ $connection: atom(null) }))
vi.mock('@/store/profile', () => ({ $activeGatewayProfile: atom('default') }))
const stops: Array<() => void> = []
afterEach(() => {
  stops.splice(0).forEach(stop => stop())
  $videoPets.set(null)
  $connection.set(null)
})
function state(counter: number, sessionId = 'stored-session'): PetCompatSnapshot {
  return { counter, sections: { focusSession: { counter, data: { sessionId, ts: counter } } }, pets: {} }
}
function bridge() {
  let receive: Parameters<VideoPetBridge['onCompatibilityState']>[0] | undefined
  const stop = vi.fn()
  return {
    api: {
      onCompatibilityState: (listener: NonNullable<typeof receive>) => {
        receive = listener
        return stop
      }
    },
    emit: (owner: string, value: PetCompatSnapshot) => receive?.(owner, value),
    stop
  }
}
test('a late page replays the pending focus once after its owner becomes ready and across effect remounts', () => {
  $activeGatewayProfile.set('late-focus')
  const owner = videoPetScope(null, 'late-focus'),
    pending = state(100)
  $videoPets.set({ scope: owner, pets: [], compatibilityState: pending })
  let ready = false
  const accepted = vi.fn()
  const focus = vi.fn((sessionId: string, scope: string) => {
    if (!ready) return false
    accepted(sessionId, scope)
    return true
  })
  const events = bridge(),
    stop = observeVideoPetFocus(events.api, focus)
  stops.push(stop)
  expect(focus).toHaveBeenCalledWith('stored-session', owner)
  expect(accepted).not.toHaveBeenCalled()
  ready = true
  $videoPets.set({ scope: owner, pets: [], compatibilityState: pending })
  expect(accepted).toHaveBeenCalledTimes(1)
  events.emit(owner, pending)
  stop()
  stops.push(observeVideoPetFocus(events.api, focus))
  expect(accepted).toHaveBeenCalledTimes(1)
  events.emit(owner, state(101, 'second-session'))
  expect(accepted).toHaveBeenLastCalledWith('second-session', owner)
  expect(accepted).toHaveBeenCalledTimes(2)
})
test('foreign and invalid focus signals cannot navigate the active profile', () => {
  $activeGatewayProfile.set('owned-focus')
  const owner = videoPetScope(null, 'owned-focus'),
    foreign = videoPetScope(null, 'other-focus')
  const events = bridge(),
    focus = vi.fn(() => true)
  stops.push(observeVideoPetFocus(events.api, focus))
  events.emit(foreign, state(900))
  $videoPets.set({ scope: foreign, pets: [], compatibilityState: state(901) })
  events.emit(owner, state(902, 'unknown'))
  expect(focus).not.toHaveBeenCalled()
  events.emit(owner, state(903, 'owned-session'))
  events.emit(owner, state(902, 'older-session'))
  expect(focus).toHaveBeenCalledTimes(1)
  expect(focus).toHaveBeenCalledWith('owned-session', owner)
})
