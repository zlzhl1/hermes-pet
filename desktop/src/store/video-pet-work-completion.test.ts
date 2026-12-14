import { expect, it } from 'vitest'

import { sessionVideoPetWork, videoPetWorkState } from '../lib/video-pet-work-state'

it('does not celebrate a subtask completion while the parent is still working', () => {
  expect(videoPetWorkState({ busy: true, toolRunning: true, justCompleted: true }, false)).toBe('working')
  expect(videoPetWorkState({ busy: true, reasoning: true, celebrate: true }, false)).toBe('thinking')
  expect(videoPetWorkState({ busy: false, justCompleted: true }, false)).toBe('success')
})
it('waits for the linked session to become idle before its success cue', () => {
  const pets = [{ id: 'pet', chatSessionId: 'parent' }]
  expect(sessionVideoPetWork(pets, 'parent', ['parent'], [], 'success')).toEqual({ pet: 'working' })
  expect(sessionVideoPetWork(pets, 'parent', ['other'], [], 'success')).toEqual({ pet: 'success' })
})
