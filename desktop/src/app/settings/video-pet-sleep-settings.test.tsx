import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { VideoPetSpeechSettings } from './video-pet-speech-settings'
import { normalizeVideoPetSpeech } from '../../../electron/video-pet-speech'
test('sleep text editors retain newlines while typing and save multiple or empty pools on blur', () => {
  const onChange = vi.fn()
  render(
    <VideoPetSpeechSettings
      value={normalizeVideoPetSpeech({ sleepStartTexts: ['one'] })}
      onChange={onChange}
      language="en"
    />
  )
  const input = screen.getByLabelText('Falling asleep (one phrase per line)')
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'one\n' } })
  expect((input as HTMLTextAreaElement).value).toBe('one\n')
  expect(onChange).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'one\ntwo' } })
  fireEvent.blur(input)
  expect(onChange.mock.lastCall?.[0].sleepStartTexts).toEqual(['one', 'two'])
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: '' } })
  fireEvent.blur(input)
  expect(normalizeVideoPetSpeech(onChange.mock.lastCall?.[0]).sleepStartTexts).toEqual([])
})
