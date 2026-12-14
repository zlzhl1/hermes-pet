import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { hermesApiAs } from '@/api/client'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { $videoPets, videoPetScope } from '@/store/video-pets'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPet } from '../../../../electron/video-pet-types'
import { normalizeVideoPetSpeech } from '../../../../electron/video-pet-speech'
import { useVideoPetSpeech } from './use-video-pet-speech'
vi.mock('@/api/client', async importOriginal => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  hermesApiAs: vi.fn(),
  resolveOwnerNow: (value: unknown) => value
}))
vi.mock('@/store/windows', async original => ({
  ...(await original<typeof import('@/store/windows')>()),
  isAuxiliaryWindow: () => false
}))
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  $videoPets.set(null)
})
function mount(patch: Partial<VideoPet> = {}) {
  $connection.set(null)
  $activeGatewayProfile.set('default')
  const scope = videoPetScope(null, 'default')
  $videoPets.set({
    scope,
    pets: [{ id: 'one', settings: VIDEO_PET_DEFAULT_SETTINGS, bodyWidthRatio: 1, clips: [], cues: {}, ...patch }]
  })
  let receive!: (scope: string, id: string, image?: string, requestId?: string, surface?: 'web' | 'desktop') => void
  let receiveRead!: (scope: string, id: string, manual?: boolean) => void
  const environment = vi.fn().mockResolvedValue({ city: '杭州' })
  const providerSpeak = vi.fn().mockResolvedValue({ handled: false })
  const say = vi.fn().mockResolvedValue({ ok: true })
  const finishWhisper = vi.fn()
  vi.stubGlobal('hermesDesktop', {
    videoPets: {
      available: true,
      environment,
      onChatRequest: () => () => {},
      onAudioRequest: () => () => {},
      providerSpeak,
      voiceEvent: vi.fn().mockResolvedValue(true),
      finishWhisper,
      say,
      onReadAloud: (listener: typeof receiveRead) => {
        receiveRead = listener
        return () => undefined
      },
      onWhisper: (listener: typeof receive) => {
        receive = listener
        return () => undefined
      }
    }
  })
  renderHook(() => useVideoPetSpeech())
  return {
    environment,
    say,
    providerSpeak,
    scope,
    speak: () => receive(scope, 'one'),
    finishWhisper,
    request: (id: string) => receive(scope, 'one', undefined, id, 'web'),
    read: (manual = true) => receiveRead(scope, 'one', manual)
  }
}
test('coalesces requests and discards a reply even when its profile is selected again', async () => {
  let finish!: (value: { text: string }) => void
  vi.mocked(hermesApiAs).mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve as typeof finish
      })
  )
  const { say, speak } = mount()
  await act(async () => {
    speak()
    speak()
  })
  expect(hermesApiAs).toHaveBeenCalledTimes(1)
  await act(async () => {
    $activeGatewayProfile.set('other')
    $activeGatewayProfile.set('default')
    finish({ text: 'late reply' })
  })
  expect(say).not.toHaveBeenCalled()
})
test('shows text without creating a chat or requesting voice when playback is off', async () => {
  vi.mocked(hermesApiAs).mockResolvedValue({ text: 'hello' })
  const { say, speak } = mount()
  await act(async () => speak())
  expect(hermesApiAs).toHaveBeenCalledTimes(1)
  expect(hermesApiAs).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ path: '/api/pets/whisper' }))
  expect(say).toHaveBeenCalledWith(videoPetScope(null, 'default'), 'one', expect.objectContaining({ text: 'hello' }))
})
test('automatic sleeping whispers are dreams with no voice and hidden pets stay silent', async () => {
  vi.useFakeTimers()
  vi.mocked(hermesApiAs).mockResolvedValue({ text: 'dream' })
  mount({
    sleeping: true,
    settings: {
      ...VIDEO_PET_DEFAULT_SETTINGS,
      speech: normalizeVideoPetSpeech({
        whisperEnabled: true,
        whisperIntervalSec: 300,
        sleepTalkIntervalSec: 30,
        voiceEnabled: true
      })
    }
  })
  await act(async () => vi.advanceTimersByTimeAsync(35_000))
  expect(hermesApiAs).toHaveBeenCalledTimes(1)
  expect(hermesApiAs).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ path: '/api/pets/whisper', body: expect.objectContaining({ sleeping: true }) })
  )
  const current = $videoPets.get()!
  await act(async () => {
    $videoPets.set({
      ...current,
      pets: current.pets.map(pet => ({ ...pet, settings: { ...pet.settings, placement: 'hidden' } }))
    })
    await vi.advanceTimersByTimeAsync(120_000)
  })
  expect(hermesApiAs).toHaveBeenCalledTimes(1)
})
test('task voice respects its source switch but manual reading remains available and cached', async () => {
  vi.mocked(hermesApiAs).mockResolvedValue({ data_url: 'data:audio/wav;base64,AQ==' })
  const { say, read, scope } = mount({
    settings: {
      ...VIDEO_PET_DEFAULT_SETTINGS,
      speech: normalizeVideoPetSpeech({ voiceEnabled: true, voiceTodoEnabled: false })
    },
    utterance: { id: 'todo1', text: 'task due', source: 'todo', expiresAt: Date.now() + 30_000 }
  })
  await act(async () => read(false))
  expect(hermesApiAs).not.toHaveBeenCalled()
  await act(async () => read())
  expect(say).toHaveBeenCalledWith(
    scope,
    'one',
    expect.objectContaining({ manual: true, audioUrl: 'data:audio/wav;base64,AQ==' })
  )
  const firstRequest = say.mock.calls.at(-1)![2].audioRequestId
  await act(async () => read())
  expect(say.mock.calls.at(-1)![2].audioRequestId).not.toBe(firstRequest)
  expect(hermesApiAs).toHaveBeenCalledTimes(1)
})
test('automatic task reading calls the owning profile and speech failure keeps the text', async () => {
  vi.mocked(hermesApiAs).mockRejectedValue(new Error('provider failed'))
  const { say, read, scope } = mount({
    settings: {
      ...VIDEO_PET_DEFAULT_SETTINGS,
      speech: normalizeVideoPetSpeech({ voiceEnabled: true, voiceTodoEnabled: true })
    },
    utterance: { id: 'todo2', text: 'keep this reminder', source: 'todo', expiresAt: Date.now() + 30_000 }
  })
  await act(async () => read(false))
  expect(hermesApiAs).toHaveBeenCalledWith(
    expect.objectContaining({ profile: 'default' }),
    expect.objectContaining({ path: '/api/audio/speak' })
  )
  expect(say).toHaveBeenCalledWith(
    scope,
    'one',
    expect.objectContaining({ text: 'keep this reminder', error: expect.any(String) })
  )
})
test('a failed synthesis cannot overwrite a newer bubble', async () => {
  let reject!: (error: Error) => void
  vi.mocked(hermesApiAs).mockImplementation(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail
      })
  )
  const { say, read } = mount({ utterance: { id: 'first', text: 'first', expiresAt: Date.now() + 30_000 } })
  await act(async () => read())
  const current = $videoPets.get()!
  await act(async () => {
    $videoPets.set({
      ...current,
      pets: current.pets.map(pet => ({
        ...pet,
        utterance: { id: 'second', text: 'second', expiresAt: Date.now() + 30_000 }
      }))
    })
    reject(new Error('late failure'))
  })
  expect(say).not.toHaveBeenCalled()
})

test('uses an extension voice through the owning desktop profile', async () => {
  const settings = {
    ...VIDEO_PET_DEFAULT_SETTINGS,
    speech: normalizeVideoPetSpeech({ voiceEnabled: true, voiceName: 'legacy/demo', voiceWhisperEnabled: true })
  }
  const { say, speak, providerSpeak, scope } = mount({ settings })
  vi.mocked(hermesApiAs).mockResolvedValue({ text: 'hello' })
  providerSpeak.mockResolvedValue({ handled: true, audioUrl: 'data:audio/wav;base64,UklGRg==' })
  await act(async () => speak())
  expect(providerSpeak).toHaveBeenCalledWith(scope, 'hello', 'legacy/demo')
  expect(hermesApiAs).toHaveBeenCalledTimes(1)
  expect(say).toHaveBeenLastCalledWith(
    scope,
    'one',
    expect.objectContaining({ audioUrl: 'data:audio/wav;base64,UklGRg==' })
  )
})

test('legacy whisper completion contains generated text, obeys the selected surface, and rejects busy requests', async () => {
  let finish!: (value: { text: string }) => void
  vi.mocked(hermesApiAs).mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve as typeof finish
      })
  )
  const { request, finishWhisper, say, scope } = mount()
  await act(async () => {
    request('first')
    request('second')
  })
  expect(finishWhisper).toHaveBeenCalledWith(scope, 'second', expect.objectContaining({ ok: false, reason: 'busy' }))
  await act(async () => finish({ text: 'script reply' }))
  expect(say).toHaveBeenCalledWith(scope, 'one', expect.objectContaining({ text: 'script reply', surface: 'web' }))
  expect(finishWhisper).toHaveBeenCalledWith(scope, 'first', { ok: true, text: 'script reply' })
})

test('hidden app pets and clock changes restart the whisper clock without a catch-up burst', async () => {
  vi.useFakeTimers()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  vi.mocked(hermesApiAs).mockResolvedValue({ text: 'scheduled' })
  mount({
    settings: {
      ...VIDEO_PET_DEFAULT_SETTINGS,
      placement: 'app',
      speech: normalizeVideoPetSpeech({ whisperEnabled: true, whisperIntervalSec: 30 })
    }
  })
  try {
    await act(async () => vi.advanceTimersByTimeAsync(90000))
    expect(hermesApiAs).not.toHaveBeenCalled()
    hidden.mockReturnValue(false)
    await act(async () => vi.advanceTimersByTimeAsync(30000))
    expect(hermesApiAs).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + 3600000)
    await act(async () => vi.advanceTimersByTimeAsync(1000))
    expect(hermesApiAs).toHaveBeenCalledTimes(1)
    await act(async () => vi.advanceTimersByTimeAsync(30000))
    expect(hermesApiAs).toHaveBeenCalledTimes(2)
  } finally {
    hidden.mockRestore()
  }
})

test('whispers include profile environment and unavailable weather without inventing readings', async () => {
  vi.mocked(hermesApiAs).mockResolvedValue({ text: 'hello' })
  const { speak, environment, scope } = mount()
  await act(async () => speak())
  expect(environment).toHaveBeenCalledWith(scope, 'one')
  expect(hermesApiAs).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      body: expect.objectContaining({ prompt: expect.stringContaining('当前环境：杭州\n天气数据暂不可用。') })
    })
  )
})

test('web-only automatic speech waits for a current page heartbeat and resets its interval while unattended', async () => {
  vi.useFakeTimers()
  vi.mocked(hermesApiAs).mockResolvedValue({ text: 'hello' })
  mount({
    settings: {
      ...VIDEO_PET_DEFAULT_SETTINGS,
      placement: 'app',
      speech: normalizeVideoPetSpeech({ whisperEnabled: true, whisperIntervalSec: 30 })
    }
  })
  await act(async () => {
    $videoPets.set({ ...$videoPets.get()!, webVisibleUntil: 0 })
    await vi.advanceTimersByTimeAsync(35000)
  })
  expect(hermesApiAs).not.toHaveBeenCalled()
  await act(async () => {
    $videoPets.set({ ...$videoPets.get()!, webVisibleUntil: Date.now() + 60000 })
    await vi.advanceTimersByTimeAsync(31000)
  })
  expect(hermesApiAs).toHaveBeenCalledTimes(1)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100000)
  })
  expect(hermesApiAs).toHaveBeenCalledTimes(1)
})
