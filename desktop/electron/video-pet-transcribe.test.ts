import { expect, test } from 'vitest'
import { VideoPetCompatibility } from './video-pet-compat'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import { VIDEO_PET_DEFAULT_SETTINGS } from './video-pet-types'

test('microphone requests use the pet provider without an HTTP listener and cancel its pending work', async () => {
  const host = new VideoPetCompatibility({
    snapshot: () => ({
      scope: 'owner',
      pets: [
        {
          id: 'pet',
          clips: [],
          cues: {},
          bodyWidthRatio: 1,
          settings: { ...VIDEO_PET_DEFAULT_SETTINGS, speech: normalizeVideoPetSpeech({ speechProvider: 'probe' }) }
        }
      ]
    }),
    execute: () => ({}),
    lockChanged: () => {}
  })
  let aborted = false
  let finish!: (text: string) => void
  const unregister = host.cordis.providers.speech.register({
    id: 'probe',
    name: 'Probe',
    transcribe: ({ signal }) =>
      new Promise(resolve => {
        finish = resolve
        signal?.addEventListener(
          'abort',
          () => {
            aborted = true
          },
          { once: true }
        )
      })
  })
  try {
    expect(host.url).toBeUndefined()
    const pending = host.transcribe('pet', 'recording-one', Buffer.from('recording').toString('base64'))
    await Promise.resolve()
    host.cancelDialogue('recording-one')
    expect(await pending).toMatchObject({ ok: false })
    expect(aborted).toBe(true)
    finish('late transcript')
    unregister()
    host.cordis.providers.speech.register({
      id: 'probe',
      name: 'Probe',
      transcribe: async ({ audio }) => 'heard: ' + Buffer.from(audio).toString()
    })
    expect(await host.transcribe('pet', 'recording-two', Buffer.from('hello').toString('base64'))).toEqual({
      ok: true,
      text: 'heard: hello'
    })
    expect(await host.transcribe('other', 'recording-three', 'YQ==')).toMatchObject({
      ok: false,
      reason: 'unknown-pet'
    })
    host.close()
    expect(await host.transcribe('pet', 'recording-four', 'YQ==')).toMatchObject({
      ok: false,
      reason: 'profile-inactive'
    })
  } finally {
    host.close()
  }
})
