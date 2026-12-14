import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useVideoPetWorkNotice } from './use-video-pet-work-notice'
import { petSpeechAudio } from '@/lib/video-pet-speech-audio'
import { $videoPets, videoPetScope } from '@/store/video-pets'
import { $connection } from '@/store/session'
import { $activeGatewayProfile } from '@/store/profile'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPet } from '../../../../electron/video-pet-types'
import { normalizeVideoPetSpeech } from '../../../../electron/video-pet-speech'
vi.mock('@/lib/video-pet-speech-audio', () => ({ petSpeechAudio: vi.fn() }))
vi.mock('@/store/windows', async original => ({
  ...(await original<typeof import('@/store/windows')>()),
  isAuxiliaryWindow: () => false
}))
vi.mock('@/store/notify-baseline', () => ({ withinNativeNotifyBaseline: () => false }))
vi.mock('@/api/client', async original => ({
  ...(await original<typeof import('@/api/client')>()),
  resolveOwnerNow: (value: unknown) => value
}))
class NoticeAudio {
  static instances: NoticeAudio[] = []
  src: string
  volume = 1
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  play = vi.fn(async () => {})
  pause = vi.fn()
  constructor(src: string) {
    this.src = src
    NoticeAudio.instances.push(this)
  }
}
afterEach(() => {
  cleanup()
  $videoPets.set(null)
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  NoticeAudio.instances = []
})
function setup(focused = false) {
  $connection.set(null)
  $activeGatewayProfile.set('work-voice')
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => focused })
  vi.stubGlobal('Audio', NoticeAudio)
  vi.stubGlobal('hermesDesktop', { videoPets: { available: true } })
  const pet: VideoPet = {
    id: 'one',
    entryId: 'main',
    bodyWidthRatio: 1,
    clips: [],
    cues: {},
    workState: null,
    settings: {
      ...VIDEO_PET_DEFAULT_SETTINGS,
      placement: 'both',
      workStatusTexts: [['Think'], ['Work'], ['Result'], ['Please confirm'], ['Finished'], ['Failed']],
      speech: normalizeVideoPetSpeech({
        voiceEnabled: true,
        voiceNotifyEnabled: true,
        voiceName: 'hermes/default',
        voiceVolume: 0.4
      })
    }
  }
  const scope = videoPetScope(null, 'work-voice')
  $videoPets.set({ scope, pets: [pet] })
  renderHook(() => useVideoPetWorkNotice())
  const publish = (patch: Partial<VideoPet>) => $videoPets.set({ scope, pets: [{ ...pet, ...patch }] })
  return { pet, publish }
}
test('work voice reads configured lines once, obeys focus and does not overwrite a chat bubble', async () => {
  vi.mocked(petSpeechAudio).mockResolvedValue({ data_url: 'data:audio/wav;base64,AQ==' })
  const { pet, publish } = setup(true)
  await act(async () => publish({ workState: 'waiting', workTask: 'private tool path' }))
  expect(petSpeechAudio).not.toHaveBeenCalled()
  await act(async () => publish({ workState: 'waiting', settings: { ...pet.settings, notifyWhenFocused: true } }))
  expect(petSpeechAudio).not.toHaveBeenCalled()
  const utterance = { id: 'chat', text: 'preserve this', expiresAt: Date.now() + 30000 }
  await act(async () =>
    publish({ workState: 'success', utterance, settings: { ...pet.settings, notifyWhenFocused: true } })
  )
  expect(petSpeechAudio).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ profile: 'work-voice' }),
    videoPetScope(null, 'work-voice'),
    'Finished',
    'hermes/default'
  )
  expect(NoticeAudio.instances).toHaveLength(1)
  expect(NoticeAudio.instances[0].volume).toBe(0.4)
  expect($videoPets.get()?.pets[0].utterance).toEqual(utterance)
  await act(async () =>
    publish({
      workState: 'success',
      settings: { ...pet.settings, notifyWhenFocused: true, speech: { ...pet.settings.speech!, voiceVolume: 0.8 } }
    })
  )
  expect(petSpeechAudio).toHaveBeenCalledTimes(1)
  expect(NoticeAudio.instances[0].volume).toBe(0.8)
  await act(async () =>
    publish({
      workState: 'success',
      settings: { ...pet.settings, speech: { ...pet.settings.speech!, voiceEnabled: false } }
    })
  )
  expect(NoticeAudio.instances[0].pause).toHaveBeenCalled()
})
test('a pending work voice cannot play after switching away and returning to the profile', async () => {
  let finish!: (value: { data_url: string }) => void
  vi.mocked(petSpeechAudio).mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve
      })
  )
  const { publish } = setup()
  await act(async () => publish({ workState: 'error' }))
  expect(petSpeechAudio).toHaveBeenCalledTimes(1)
  await act(async () => {
    $activeGatewayProfile.set('other')
    $activeGatewayProfile.set('work-voice')
    finish({ data_url: 'data:audio/wav;base64,AQ==' })
  })
  expect(NoticeAudio.instances).toHaveLength(0)
})
