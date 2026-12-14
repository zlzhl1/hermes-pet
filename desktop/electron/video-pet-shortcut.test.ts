import { expect, test, vi } from 'vitest'
import { runVideoPetShortcut } from './video-pet-shortcut'
import type { VideoPet } from './video-pet-types'
test('sleep and display keys remain usable while sleeping; chat honors the disturbance guard', () => {
  const pet = { id: 'pet', sleeping: true } as VideoPet
  const actions = { chat: vi.fn(), sleep: vi.fn(), panel: vi.fn(), display: vi.fn(), refuse: vi.fn(() => true) }
  runVideoPetShortcut('sleep', pet, actions)
  expect(actions.sleep).toHaveBeenCalledWith(false)
  runVideoPetShortcut('desktop', pet, actions)
  expect(actions.display).toHaveBeenCalledWith('desktop')
  runVideoPetShortcut('capture', pet, actions)
  expect(actions.chat).not.toHaveBeenCalled()
  actions.refuse.mockReturnValue(false)
  runVideoPetShortcut('capture', pet, actions)
  expect(actions.chat).toHaveBeenCalledWith({ id: expect.any(String), action: 'capture' })
  expect(() => runVideoPetShortcut('execute', pet, actions)).toThrow('Unknown')
})
