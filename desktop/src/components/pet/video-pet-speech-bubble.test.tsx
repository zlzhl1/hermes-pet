import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { VideoPetSpeechBubble } from './video-pet-speech-bubble'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPet } from '../../../electron/video-pet-types'
import { normalizeVideoPetSpeech } from '../../../electron/video-pet-speech'

class TestAudio {
  static instances: TestAudio[] = []
  src = ''
  volume = 1
  currentTime = 0
  onplay: (() => void) | null = null
  onended: (() => void) | null = null
  onpause: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor() {
    TestAudio.instances.push(this)
  }
  play = vi.fn(async () => {
    this.onplay?.()
  })
  pause = vi.fn(() => {
    this.onpause?.()
  })
}
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  TestAudio.instances = []
})
test('replays identical cached audio on a new request, reports its ending, then hides after the host tail', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(1000)
  vi.stubGlobal('Audio', TestAudio)
  const voiceEvent = vi.fn().mockResolvedValue(true)
  vi.stubGlobal('hermesDesktop', { videoPets: { voiceEvent } })
  const pet: VideoPet = {
    id: 'pet',
    bodyWidthRatio: 1,
    clips: [],
    cues: {},
    settings: { ...VIDEO_PET_DEFAULT_SETTINGS, speech: normalizeVideoPetSpeech({ voiceEnabled: true }) },
    utterance: {
      id: 'line',
      text: 'hello',
      audioUrl: 'data:audio/wav;base64,AQ==',
      audioRequestId: 'first',
      expiresAt: 51000
    }
  }
  const view = render(<VideoPetSpeechBubble pet={pet} desktop />)
  await act(async () => {})
  expect(TestAudio.instances[0].play).toHaveBeenCalledTimes(1)
  const replay = { ...pet, utterance: { ...pet.utterance!, audioRequestId: 'second' } }
  view.rerender(<VideoPetSpeechBubble pet={replay} desktop />)
  await act(async () => {})
  expect(TestAudio.instances).toHaveLength(2)
  expect(TestAudio.instances[1].play).toHaveBeenCalledTimes(1)
  await act(async () => TestAudio.instances[1].onended?.())
  expect(voiceEvent).toHaveBeenLastCalledWith(undefined, undefined, {
    utteranceId: 'line',
    requestId: 'second',
    phase: 'release'
  })
  view.rerender(
    <VideoPetSpeechBubble pet={{ ...replay, utterance: { ...replay.utterance!, expiresAt: 2500 } }} desktop />
  )
  expect(screen.getByRole('status').textContent).toContain('hello')
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(screen.queryByRole('status')).toBeNull()
})

test('a player with no ending callback cannot keep a bubble past the 50 second deadline', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(1000)
  vi.stubGlobal('Audio', TestAudio)
  const pet: VideoPet = {
    id: 'pet',
    bodyWidthRatio: 1,
    clips: [],
    cues: {},
    settings: { ...VIDEO_PET_DEFAULT_SETTINGS, speech: normalizeVideoPetSpeech({ voiceEnabled: true }) },
    utterance: {
      id: 'line',
      text: 'hello',
      audioUrl: 'data:audio/wav;base64,AQ==',
      audioRequestId: 'first',
      expiresAt: 51000
    }
  }
  render(<VideoPetSpeechBubble pet={pet} desktop />)
  await act(async () => vi.advanceTimersByTimeAsync(50000))
  expect(screen.queryByRole('status')).toBeNull()
})

test('work bubbles persist, give way to speech, and show terminal text once for ten seconds', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(1000)
  const pet: VideoPet = {
    id: 'work',
    bodyWidthRatio: 1,
    clips: [],
    cues: {},
    settings: {
      ...VIDEO_PET_DEFAULT_SETTINGS,
      workStatusTexts: [['Thinking'], ['Working'], ['Result'], ['Waiting'], ['Done'], ['Error']]
    },
    workState: 'thinking'
  }
  const view = render(<VideoPetSpeechBubble pet={pet} desktop />)
  expect(screen.getByRole('status').textContent).toBe('Thinking')
  await act(async () => vi.advanceTimersByTimeAsync(60000))
  expect(screen.getByRole('status').textContent).toBe('Thinking')
  const speaking = { ...pet, utterance: { id: 'reply', text: 'Chat reply', expiresAt: Date.now() + 60000 } }
  view.rerender(<VideoPetSpeechBubble pet={speaking} desktop />)
  expect(screen.getByRole('status').textContent).toContain('Chat reply')
  view.rerender(<VideoPetSpeechBubble pet={{ ...speaking, workState: 'success' }} desktop />)
  expect(screen.getByRole('status').textContent).toBe('Done')
  await act(async () => vi.advanceTimersByTimeAsync(10500))
  expect(screen.getByRole('status').textContent).toContain('Chat reply')
  view.rerender(
    <VideoPetSpeechBubble pet={{ ...speaking, workState: 'success', workTask: 'Updated result' }} desktop />
  )
  expect(screen.getByRole('status').textContent).not.toContain('Updated result')
  view.rerender(<VideoPetSpeechBubble pet={{ ...pet, workState: 'waiting', workTask: 'Approve this task' }} desktop />)
  expect(screen.getByRole('status').textContent).toBe('Approve this task')
  view.rerender(<VideoPetSpeechBubble pet={{ ...pet, workState: 'waiting', sleeping: true }} desktop />)
  expect(screen.queryByRole('status')).toBeNull()
  view.rerender(<VideoPetSpeechBubble pet={{ ...pet, lockedUntil: Date.now() + 30000 }} desktop />)
  expect(screen.queryByRole('status')).toBeNull()
  view.rerender(<VideoPetSpeechBubble pet={{ ...pet, workState: null }} desktop />)
  expect(screen.queryByRole('status')).toBeNull()
})
