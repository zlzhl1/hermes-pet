import { cleanup, fireEvent, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useVideoPetHoverKeys, videoPetHoverAction } from './video-pet-hover-keys'
afterEach(cleanup)
test('original hover keys are case-insensitive and never consume typing, IME or modified keys', () => {
  expect(videoPetHoverAction(new KeyboardEvent('keydown', { key: 'L', shiftKey: true }))).toBe('chat')
  expect(videoPetHoverAction(new KeyboardEvent('keydown', { key: '4' }))).toBe('hidden')
  for (const patch of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }, { isComposing: true }])
    expect(videoPetHoverAction(new KeyboardEvent('keydown', { key: 'l', ...patch }))).toBeUndefined()
  const run = vi.fn()
  let hovered = false
  renderHook(() => useVideoPetHoverKeys(() => hovered, run))
  fireEvent.keyDown(window, { key: 'l' })
  expect(run).not.toHaveBeenCalled()
  hovered = true
  fireEvent.keyDown(window, { key: 'l' })
  expect(run).toHaveBeenCalledWith('chat')
  const input = document.createElement('textarea')
  document.body.append(input)
  fireEvent.keyDown(input, { key: 's' })
  expect(run).toHaveBeenCalledTimes(1)
  input.remove()
})
