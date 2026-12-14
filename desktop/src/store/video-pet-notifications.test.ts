import { afterEach, expect, test, vi } from 'vitest'
import { dispatchNativeNotification, setNativeNotifyEnabled, setNativeNotifyKind } from './native-notifications'
import { __resetNativeNotifyBaselineForTests } from './notify-baseline'
import { $videoPets, videoPetScope } from './video-pets'
import { $activeGatewayProfile } from './profile'
import { $connection, $sessions, $cronSessions, setActiveSessionId } from './session'
import { silenceVideoPetAutomation, sessionVideoPetWork } from '../lib/video-pet-work-state'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPetSettings } from '../../electron/video-pet-types'
import type { SessionInfo } from '@/types/hermes'
afterEach(() => {
  $videoPets.set(null)
  $sessions.set([])
  $cronSessions.set([])
  vi.unstubAllGlobals()
})
function setup(settings: Partial<VideoPetSettings>, id: string, source = 'desktop', focused = false) {
  $connection.set(null)
  $activeGatewayProfile.set('default')
  $videoPets.set({
    scope: videoPetScope(null, 'default'),
    pets: [
      {
        id: 'pet',
        entryId: 'main',
        clips: [],
        cues: {},
        bodyWidthRatio: 1,
        settings: { ...VIDEO_PET_DEFAULT_SETTINGS, ...settings }
      }
    ]
  })
  const row = { id, source, profile: 'default' } as SessionInfo
  $sessions.set(source === 'cron' ? [] : [row])
  $cronSessions.set(source === 'cron' ? [row] : [])
  setActiveSessionId(id)
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => focused })
  __resetNativeNotifyBaselineForTests()
  setNativeNotifyEnabled(true)
  setNativeNotifyKind('turnDone', true)
  const notify = vi.fn().mockResolvedValue(true)
  vi.stubGlobal('hermesDesktop', { notify })
  return notify
}
test('pet work preferences control the existing notification path without duplicate OS notifications', () => {
  let notify = setup({ notificationsEnabled: false }, 'disabled')
  expect(dispatchNativeNotification({ kind: 'turnDone', title: 'Done', sessionId: 'disabled' })).toBe(false)
  expect(notify).not.toHaveBeenCalled()
  notify = setup({ notifyWhenFocused: false }, 'focused-off', 'desktop', true)
  expect(dispatchNativeNotification({ kind: 'turnDone', title: 'Done', sessionId: 'focused-off' })).toBe(false)
  notify = setup({ notifyWhenFocused: true }, 'focused-on', 'desktop', true)
  expect(dispatchNativeNotification({ kind: 'turnDone', title: 'Done', sessionId: 'focused-on' })).toBe(true)
  expect(notify).toHaveBeenCalledTimes(1)
})
test('scheduled silence suppresses cron notifications and activity while manual sessions still work', () => {
  const notify = setup({ automationSilent: true, notifyWhenFocused: true }, 'scheduled', 'cron')
  expect(dispatchNativeNotification({ kind: 'turnDone', title: 'Cron done', sessionId: 'scheduled' })).toBe(false)
  expect(notify).not.toHaveBeenCalled()
  const scheduled = (id: string) => id === 'scheduled'
  expect(
    silenceVideoPetAutomation(
      { busy: true, error: true, justCompleted: true },
      'scheduled',
      ['scheduled'],
      ['scheduled'],
      scheduled
    )
  ).toEqual({ busy: false, awaitingInput: false })
  expect(
    silenceVideoPetAutomation({ busy: true, reasoning: true }, 'manual', ['manual', 'scheduled'], [], scheduled)
  ).toMatchObject({ busy: true, reasoning: true, awaitingInput: false })
  expect(
    sessionVideoPetWork(
      [
        { id: 'cron-pet', chatSessionId: 'scheduled' },
        { id: 'manual-pet', chatSessionId: 'manual' }
      ],
      'manual',
      ['scheduled', 'manual'],
      [],
      'thinking',
      scheduled
    )
  ).toEqual({ 'manual-pet': 'thinking' })
})
