import { afterEach, expect, test, vi } from 'vitest'
import { $videoPets } from '@/store/video-pets'
import { VIDEO_PET_DEFAULT_SETTINGS } from '../../electron/video-pet-types'
import { registerVideoPetReader, videoPetClientService } from './video-pet-client'
import type { VideoPetBridge } from '../../electron/video-pet-types'
let stateChanged: Parameters<VideoPetBridge['onCompatibilityState']>[0]
let menuClick: Parameters<VideoPetBridge['onExtensionMenuClick']>[0]
afterEach(() => {
  $videoPets.set(null)
  vi.unstubAllGlobals()
})
test('page Cordis reads live progress and pose, consumes only local menu events, and revokes on profile change', () => {
  vi.stubGlobal('hermesDesktop', {
    videoPets: {
      onCompatibilityState: (cb: typeof stateChanged) => {
        stateChanged = cb
        return () => {}
      },
      onExtensionMenuClick: (cb: typeof menuClick) => {
        menuClick = cb
        return () => {}
      }
    }
  })
  const scope = 'profile-one'
  $videoPets.set({
    scope,
    compatibilityUrl: 'http://127.0.0.1:7340',
    pets: [
      {
        id: 'uuid',
        legacyId: 'old',
        settings: VIDEO_PET_DEFAULT_SETTINGS,
        clips: [],
        cues: {},
        bodyWidthRatio: 1
      }
    ]
  })
  let currentTime = 1
  const read = () => ({
    pose: { x: 0.2, y: 0.4, facing: 'right' as const },
    progress: {
      playbackId: 'play',
      anim: 'idle',
      currentTime,
      duration: 10,
      paused: false,
      buffering: false
    }
  })
  const unregisterOld = registerVideoPetReader(scope, 'uuid', read)
  const unregisterNew = registerVideoPetReader(scope, 'uuid', read)
  unregisterOld()
  expect(videoPetClientService.pose('old')).toEqual({ x: 0.2, y: 0.4, facing: 'right' })
  currentTime = 4
  expect(videoPetClientService.progress('old')?.currentTime).toBe(4)
  const state = {
    counter: 2,
    pets: {},
    sections: {
      menu: {
        counter: 2,
        data: {
          items: [
            { owner: 'page', label: 'Play', target: 'both' },
            { owner: 'native', label: 'Only desktop', target: 'desktop' }
          ]
        }
      }
    }
  }
  stateChanged(scope, state)
  menuClick(scope, 'page', 'Play', 'old')
  expect(videoPetClientService.menuEvents('page')).toEqual({ ok: true, events: { Play: 'old' } })
  expect(videoPetClientService.menuEvents('page')).toEqual({ ok: true, events: { Play: null } })
  expect(videoPetClientService.menuEvents('native')).toMatchObject({ ok: false, reason: 'unknown-owner' })
  stateChanged(scope, { ...state, counter: 1 })
  expect(videoPetClientService.getState()?.counter).toBe(2)
  const copy = videoPetClientService.getState()!
  copy.counter = 999
  expect(videoPetClientService.getState()?.counter).toBe(2)
  unregisterNew()
  expect(videoPetClientService.progress('old')).toBeNull()
  $videoPets.set({ scope: 'profile-two', pets: [] })
  stateChanged(scope, state)
  menuClick(scope, 'page', 'Play', 'old')
  expect(videoPetClientService.getState()).toBeNull()
  expect(videoPetClientService.pose('old')).toBeNull()
})
