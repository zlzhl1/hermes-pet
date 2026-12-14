import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { VideoPetSpeechBubble } from './video-pet-speech-bubble'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPet } from '../../../electron/video-pet-types'
afterEach(cleanup)
test('balance bubbles render safe layout pages, cycle by click and keyboard, and reset on a new result', () => {
  const pet: VideoPet = {
    id: 'pet',
    clips: [],
    cues: {},
    bodyWidthRatio: 1,
    settings: VIDEO_PET_DEFAULT_SETTINGS,
    utterance: {
      id: 'first',
      text: 'fallback',
      expiresAt: Date.now() + 60000,
      balance: {
        ok: true,
        provider: 'custom',
        shape: 'custom',
        data: {
          views: [
            {
              tag: 'div',
              text: 'Primary',
              children: [{ tag: 'img', src: 'https://images.example/test.png', text: 'image' }]
            },
            { tag: 'strong', text: '<script>literal text</script>', style: { color: 'red' } }
          ]
        }
      }
    }
  }
  const view = render(<VideoPetSpeechBubble pet={pet} />)
  expect(screen.getByText('Primary')).toBeTruthy()
  expect(screen.getByAltText('image').getAttribute('src')).toBe('https://images.example/test.png')
  fireEvent.click(screen.getByRole('button', { name: /Next balance page/ }))
  expect(screen.getByText('<script>literal text</script>').style.color).toBe('red')
  expect(view.container.querySelector('script')).toBeNull()
  fireEvent.keyDown(screen.getByRole('button', { name: /Next balance page/ }), { key: 'Enter' })
  expect(screen.getByText('Primary')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Next balance page/ }))
  view.rerender(<VideoPetSpeechBubble pet={{ ...pet, utterance: { ...pet.utterance!, id: 'second' } }} />)
  expect(screen.getByText('Primary')).toBeTruthy()
})
