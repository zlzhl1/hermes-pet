import { afterEach, expect, test } from 'vitest'

import { createClientSessionState } from '@/lib/chat-runtime'

import { VIDEO_PET_DEFAULT_SETTINGS } from '../../electron/video-pet-types'

import { $petActivity } from './pet'
import { $activeGatewayProfile } from './profile'
import { $connection, $selectedStoredSessionId, _resetSessionOwnerHintsForTests, setSessionOwnerHint } from './session'
import { $sessionStates, clearAllSessionStates } from './session-states'
import { $todosBySession } from './todos'
import { $videoPetSessionWork, $videoPetWork } from './video-pet-work'
import { $videoPetWorkDetails } from './video-pet-work-scope'
import { $videoPets } from './video-pets'
const stops: (() => void)[] = []
afterEach(() => {
  stops.splice(0).forEach(stop => stop())
  clearAllSessionStates()
  $todosBySession.set({})
  $videoPets.set(null)
  $petActivity.set({})
  $selectedStoredSessionId.set(null)
  _resetSessionOwnerHintsForTests({ storage: true })
})
test('actual stores exclude foreign work and retain own parallel tools and progress on both pet assignments', () => {
  $connection.set(null)
  $activeGatewayProfile.set('default')
  $videoPets.set({
    scope: JSON.stringify(['local', 'default']),
    pets: [
      { id: 'all', entryId: 'main', settings: VIDEO_PET_DEFAULT_SETTINGS, clips: [], cues: {}, bodyWidthRatio: 1 },
      {
        id: 'linked',
        entryId: 'copy',
        chatSessionId: 'own',
        settings: VIDEO_PET_DEFAULT_SETTINGS,
        clips: [],
        cues: {},
        bodyWidthRatio: 1
      }
    ]
  })
  setSessionOwnerHint('foreign', { connectionId: 'remote', profile: 'default' })
  setSessionOwnerHint('own', { connectionId: 'local', profile: 'default' })
  $selectedStoredSessionId.set('foreign')
  $sessionStates.set({ remote: { ...createClientSessionState('foreign'), busy: true, needsInput: true } })
  $petActivity.set({ busy: true, awaitingInput: true, justCompleted: true })
  stops.push(
    $videoPetWork.subscribe(() => {}),
    $videoPetSessionWork.subscribe(() => {}),
    $videoPetWorkDetails.subscribe(() => {})
  )
  expect($videoPetWork.get()).toBeNull()
  expect($videoPetSessionWork.get()).toEqual({})

  const state = {
    ...createClientSessionState('own', [
      {
        id: 'message',
        role: 'assistant',
        parts: [{ type: 'tool-call', toolName: 'terminal', toolCallId: 'call', args: {}, argsText: '{}' }]
      }
    ]),
    busy: true
  }

  $sessionStates.set({ ...$sessionStates.get(), local: state })
  $todosBySession.set({ local: [{ id: 'task', content: 'Run checks', status: 'in_progress' }] })
  expect($videoPetWork.get()).toBe('working')
  expect($videoPetSessionWork.get()).toEqual({ linked: 'working' })
  const sent: unknown[] = []
  stops.push($videoPetSessionWork.listen(value => sent.push(value)))
  const snapshot = $videoPets.get()!
  $videoPets.set({ ...snapshot, pets: snapshot.pets.map(pet => ({ ...pet, workState: 'working' as const })) })
  expect(sent).toEqual([])
  expect($videoPetWorkDetails.get()).toEqual({
    '*': '0/1 · Run checks · terminal',
    linked: '0/1 · Run checks · terminal'
  })
  $sessionStates.set({ ...$sessionStates.get(), local: { ...state, busy: false } })
  expect($videoPetWork.get()).toBeNull()
  expect($videoPetWorkDetails.get()).toEqual({})
  expect(sent).toEqual([{}])
})
