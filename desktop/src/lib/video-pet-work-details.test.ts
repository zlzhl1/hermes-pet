import { expect, test } from 'vitest'
import { videoPetOwnerMatches, videoPetWorkDetails } from './video-pet-work-details'
import { silenceVideoPetAutomation, sessionVideoPetWork } from './video-pet-work-state'
import type { ClientSessionState } from '@/app/types'

test('work stays on the exact connection and profile, and unknown owners only use a sole legacy backend', () => {
  expect(videoPetOwnerMatches({ connectionId: 'remote', profile: 'default' }, 'local', 'default', false)).toBe(false)
  expect(videoPetOwnerMatches('other', 'local', 'default', false)).toBe(false)
  expect(videoPetOwnerMatches('default', 'remote', 'default', false)).toBe(false)
  expect(videoPetOwnerMatches(undefined, 'local', 'default', false)).toBe(false)
  expect(videoPetOwnerMatches(undefined, 'local', 'default', true)).toBe(true)
  expect(videoPetOwnerMatches({ connectionId: 'remote', profile: 'pet' }, 'remote', 'pet', false)).toBe(true)
  const silent = (id: string) => id === 'foreign'
  expect(
    silenceVideoPetAutomation(
      { busy: true, justCompleted: true, error: true },
      'foreign',
      ['foreign'],
      ['foreign'],
      silent
    )
  ).toEqual({ busy: false, awaitingInput: false })
  expect(
    sessionVideoPetWork([{ id: 'pet', chatSessionId: 'foreign' }], 'foreign', ['foreign'], [], 'success', silent)
  ).toEqual({})
})
test('parallel tools and current plan progress survive partial completion and clear when the parent stops', () => {
  const state = {
    busy: true,
    needsInput: false,
    messages: [
      {
        id: 'reply',
        role: 'assistant',
        parts: [
          { type: 'tool-call', toolCallId: 'a', toolName: 'read_file', args: {}, argsText: '{}' },
          { type: 'tool-call', toolCallId: 'b', toolName: 'search', args: {}, argsText: '{}', result: 'done' },
          { type: 'tool-call', toolCallId: 'c', toolName: 'terminal', args: {}, argsText: '{}' }
        ]
      }
    ]
  } satisfies Pick<ClientSessionState, 'busy' | 'needsInput' | 'messages'>
  const todos = [
    { id: '1', content: 'Read', status: 'completed' },
    { id: '2', content: 'Verify changes', status: 'in_progress' },
    { id: '3', content: 'Abandoned', status: 'cancelled' }
  ] as const
  expect(videoPetWorkDetails(state, todos)).toBe('1/2 · Verify changes · read_file · terminal')
  expect(videoPetWorkDetails({ ...state, busy: false }, todos)).toBeUndefined()
  expect(videoPetWorkDetails({ ...state, needsInput: true }, todos)).toBeUndefined()
})
