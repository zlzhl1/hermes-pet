import { act, cleanup, renderHook } from '@testing-library/react'
import type { PointerEvent } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { useVideoPetTouchMenu } from './video-pet-touch-menu'
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function pointer(element: HTMLDivElement, patch: Partial<PointerEvent<HTMLDivElement>> = {}) {
  return {
    currentTarget: element,
    pointerId: 1,
    pointerType: 'touch',
    screenX: 100,
    screenY: 100,
    ...patch
  } as PointerEvent<HTMLDivElement>
}

test('touch hold opens once at 500 ms; dragging, release, unmount, mouse and pen never open it', () => {
  vi.useFakeTimers()
  const element = document.createElement('div')
  document.body.append(element)
  const open = vi.fn(),
    hook = renderHook(() => useVideoPetTouchMenu(open))
  act(() => hook.result.current.arm(pointer(element)))
  act(() => vi.advanceTimersByTime(499))
  expect(open).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(1))
  expect(open).toHaveBeenCalledOnce()
  expect(open.mock.calls[0][0].pointerId).toBe(1)
  open.mockClear()

  for (const pointerType of ['mouse', 'pen'] as const) {
    act(() => hook.result.current.arm(pointer(element, { pointerType })))
    act(() => vi.advanceTimersByTime(600))
  }

  act(() => hook.result.current.arm(pointer(element)))
  act(() => hook.result.current.move(pointer(element, { screenX: 109 })))
  act(() => vi.advanceTimersByTime(600))
  act(() => hook.result.current.arm(pointer(element)))
  act(() => hook.result.current.cancel())
  act(() => vi.advanceTimersByTime(600))
  act(() => hook.result.current.arm(pointer(element)))
  hook.unmount()
  act(() => vi.advanceTimersByTime(600))
  expect(open).not.toHaveBeenCalled()
  element.remove()
})
