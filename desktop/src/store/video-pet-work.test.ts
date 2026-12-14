import { describe, expect, it } from 'vitest'

import { sessionVideoPetWork, videoPetWorkState } from '../lib/video-pet-work-state'

describe('video pet work states', () => {
  it('routes simultaneous work and input requests to the linked pets', () => {
    const pets = [{ id: 'a', chatSessionId: 'first' }, { id: 'b', chatSessionId: 'second' }, { id: 'unlinked' }]

    expect(sessionVideoPetWork(pets, 'first', ['first'], ['second'], 'thinking')).toEqual({
      a: 'thinking',
      b: 'waiting'
    })
    expect(sessionVideoPetWork(pets, 'other-chat', ['other-chat'], [], 'success')).toEqual({})
    expect(sessionVideoPetWork(pets, 'first', ['second'], [], 'success')).toEqual({ a: 'success', b: 'working' })
  })

  it('uses the same priority for activity on both pet surfaces', () => {
    expect(videoPetWorkState({}, false)).toBeNull()
    expect(videoPetWorkState({ busy: true, reasoning: true }, false)).toBe('thinking')
    expect(videoPetWorkState({ busy: true, toolRunning: true }, false)).toBe('working')
    expect(videoPetWorkState({ busy: true, reasoning: true }, true)).toBe('result')
    expect(videoPetWorkState({ busy: true, toolRunning: true, awaitingInput: true }, false)).toBe('waiting')
    expect(videoPetWorkState({ awaitingInput: true, justCompleted: true }, false)).toBe('waiting')
    expect(videoPetWorkState({ justCompleted: true, error: true }, false)).toBe('error')
  })
})
