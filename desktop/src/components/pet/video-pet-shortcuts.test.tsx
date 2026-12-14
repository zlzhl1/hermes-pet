import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useVideoPetShortcuts, runVideoPetCommand } from './video-pet-shortcuts'
import { allKeybindActions } from '@/lib/keybinds/actions'
import { bindingsFor, conflictsFor, resetAllBindings, setBinding } from '@/store/keybinds'
import { $videoPets, videoPetScope } from '@/store/video-pets'
import { $videoPetDialogue } from '@/store/video-pet-dialogue'
import { $connection } from '@/store/session'
import { $activeGatewayProfile } from '@/store/profile'
import type { VideoPet } from '../../../electron/video-pet-types'
vi.mock('@/i18n', () => ({ useI18n: () => ({ locale: 'en' }) }))
vi.mock('@/store/notifications', () => ({ notifyError: vi.fn() }))
afterEach(() => {
  cleanup()
  resetAllBindings()
  vi.unstubAllGlobals()
  $videoPets.set(null)
  $videoPetDialogue.set(null)
  $activeGatewayProfile.set('default')
})
test('pet commands use rebindable conflict-aware actions and follow the current dialogue/profile', async () => {
  const scope = videoPetScope(null, 'default'),
    shortcut = vi.fn().mockResolvedValue({ ok: true })
  $connection.set(null)
  $activeGatewayProfile.set('default')
  $videoPets.set({ scope, pets: ['a', 'b'].map(id => ({ id, settings: { placement: 'both' } }) as VideoPet) })
  vi.stubGlobal('hermesDesktop', { videoPets: { available: true, shortcut } })
  renderHook(() => useVideoPetShortcuts(true))
  expect(allKeybindActions().find(item => item.id === 'pet-chat.float')?.label).toBe('Pet: open chat')
  expect(conflictsFor('pet-chat.float', 'mod+alt+l')).toEqual([])
  act(() => setBinding('pet-chat.float', ['mod+shift+l']))
  expect(conflictsFor('pet-chat.float', 'mod+shift+l')).toContain('view.showBrowser')
  act(() => setBinding('pet-chat.float', []))
  expect(bindingsFor('pet-chat.float')).toEqual([])
  $videoPetDialogue.set({ scope, petId: 'b', openAgent: vi.fn() })
  runVideoPetCommand('capture')
  expect(shortcut).toHaveBeenCalledWith('capture', scope, 'b')
  $activeGatewayProfile.set('other')
  runVideoPetCommand('capture')
  expect(shortcut).toHaveBeenCalledTimes(1)
  act(() => resetAllBindings())
  expect(bindingsFor('pet-chat.float')).toEqual(['mod+alt+l'])
})
