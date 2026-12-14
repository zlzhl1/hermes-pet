import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { VideoPetMicrophone } from './video-pet-microphone'
import type { VideoPetBridge } from '../../../electron/video-pet-types'

const recorder = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), cancel: vi.fn() }))
vi.mock('@/app/chat/composer/hooks/use-mic-recorder', () => ({
  useMicRecorder: () => ({ handle: recorder, recording: false, level: 0.2 })
}))
vi.mock('@/i18n', () => ({ useI18n: () => ({ t: { notifications: { voice: {} } } }) }))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})
function setup(transcribe = vi.fn().mockResolvedValue({ ok: true, text: 'Recognized sentence.' })) {
  recorder.start.mockResolvedValue(undefined)
  recorder.stop.mockResolvedValue({
    audio: new Blob(['recording'], { type: 'audio/wav' }),
    durationMs: 1000,
    heardSpeech: true
  })
  const cancelDialogue = vi.fn(),
    onText = vi.fn(),
    onError = vi.fn()
  const api = { transcribe, cancelDialogue } as unknown as VideoPetBridge
  const view = render(
    <VideoPetMicrophone
      api={api}
      scope="owner"
      petId="pet"
      disabled={false}
      zh={false}
      onText={onText}
      onError={onError}
    />
  )
  const button = screen.getByRole('button', { name: 'Hold to talk' })
  const record = async () => {
    await act(async () => fireEvent.keyDown(button, { key: ' ' }))
    await act(async () => fireEvent.keyUp(button, { key: ' ' }))
  }
  const command = (action: 'hear-press' | 'hear-release' | 'hear-toggle') =>
    view.rerender(
      <VideoPetMicrophone
        api={api}
        scope="owner"
        petId="pet"
        disabled={false}
        zh={false}
        onText={onText}
        onError={onError}
        intent={{ id: crypto.randomUUID(), action }}
      />
    )
  return { ...view, command, button, record, transcribe, cancelDialogue, onText, onError }
}

test('transcribes the selected pet recording and inserts editable text', async () => {
  const fixture = setup()
  await fixture.record()
  await waitFor(() => expect(fixture.onText).toHaveBeenCalledWith('Recognized sentence.'))
  expect(fixture.transcribe).toHaveBeenCalledWith('owner', 'pet', expect.any(String), btoa('recording'))
  expect(recorder.stop).toHaveBeenCalledTimes(1)
})

test.each([
  { durationMs: 100, heardSpeech: true, message: 'Recording too short' },
  { durationMs: 1000, heardSpeech: false, message: 'No speech detected' }
])('does not submit unusable recordings: $message', async ({ durationMs, heardSpeech, message }) => {
  const fixture = setup()
  recorder.stop.mockResolvedValue({ audio: new Blob(['recording']), durationMs, heardSpeech })
  await fixture.record()
  expect(fixture.onError).toHaveBeenLastCalledWith(expect.stringContaining(message))
  expect(fixture.transcribe).not.toHaveBeenCalled()
})

test('cancels pending recognition and never inserts its late result', async () => {
  let finish!: (value: unknown) => void
  const fixture = setup(
    vi.fn(
      () =>
        new Promise(resolve => {
          finish = resolve
        })
    )
  )
  await fixture.record()
  await waitFor(() => expect(fixture.transcribe).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel recording' }))
  expect(fixture.cancelDialogue).toHaveBeenCalledWith('owner', fixture.transcribe.mock.calls[0][2])
  await act(async () => finish({ ok: true, text: 'late' }))
  expect(fixture.onText).not.toHaveBeenCalled()
})

test('unmounting during microphone permission startup releases the eventual stream', async () => {
  const fixture = setup()
  let opened!: () => void
  recorder.start.mockImplementation(
    () =>
      new Promise<void>(resolve => {
        opened = resolve
      })
  )
  await act(async () => fireEvent.keyDown(fixture.button, { key: ' ' }))
  fixture.unmount()
  await act(async () => opened())
  expect(recorder.cancel).toHaveBeenCalled()
  expect(fixture.transcribe).not.toHaveBeenCalled()
  expect(fixture.onText).not.toHaveBeenCalled()
})

test('hover hold finishes on M release even after focus enters the draft, and repeat cannot type', async () => {
  const fixture = setup()
  await act(async () => fixture.command('hear-press'))
  const input = document.createElement('textarea')
  document.body.append(input)
  input.focus()
  expect(fireEvent.keyDown(input, { key: 'm', repeat: true })).toBe(false)
  await act(async () => fireEvent.keyUp(input, { key: 'm' }))
  await waitFor(() => expect(fixture.onText).toHaveBeenCalledWith('Recognized sentence.'))
  expect(recorder.start).toHaveBeenCalledTimes(1)
  expect(recorder.stop).toHaveBeenCalledTimes(1)
  input.remove()
})
test('toggle command stops once and release before microphone permission cancels without recording', async () => {
  const fixture = setup()
  await act(async () => fixture.command('hear-toggle'))
  await act(async () => fixture.command('hear-toggle'))
  await waitFor(() => expect(fixture.onText).toHaveBeenCalledTimes(1))
  let ready!: () => void
  recorder.start.mockImplementation(
    () =>
      new Promise<void>(resolve => {
        ready = resolve
      })
  )
  await act(async () => fixture.command('hear-press'))
  await act(async () => fixture.command('hear-release'))
  await act(async () => ready())
  expect(recorder.cancel).toHaveBeenCalled()
  expect(fixture.onText).toHaveBeenCalledTimes(1)
})
