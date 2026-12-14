import { expect, test, vi } from 'vitest'
import { PetAudioRequests, petRecordingDataUrl } from './video-pet-audio-requests'
import { PetProviderAudio, VideoPetProviders } from './video-pet-providers'

test('audio requests accept only their own replies and reject cancellation and disposed profiles', async () => {
  const requests = new PetAudioRequests()
  let id = ''
  const result = requests.request(value => {
    id = value
  })
  requests.finish('wrong', { ok: true, value: 'wrong' })
  requests.finish(id, { ok: true, value: 'audio' })
  await expect(result).resolves.toBe('audio')
  const abort = new AbortController()
  const cancelled = requests.request(() => {}, abort.signal)
  const rejected = expect(cancelled).rejects.toThrow('cancelled')
  abort.abort()
  await rejected
  const late = requests.request(value => {
    id = value
  })
  const closed = expect(late).rejects.toThrow('profile changed')
  requests.close()
  requests.finish(id, { ok: true, value: 'late' })
  await closed
  await expect(requests.request(() => {})).rejects.toThrow('cancelled')
})

test('Hermes audio preserves the MIME, caches synthesis and relays recording containers without exposing credentials', async () => {
  const wav = Buffer.from('RIFF0000WAVEfmt ')
  const data = petRecordingDataUrl(wav)
  expect(data).toBe('data:audio/wav;base64,' + wav.toString('base64'))
  expect(() => petRecordingDataUrl(Buffer.from('not audio'))).toThrow('Unknown recording')
  const service = vi.fn(async (request: { action: string }) => (request.action === 'speak' ? data : 'recognized'))
  const providers = new VideoPetProviders(service)
  try {
    const audio = (await providers.speak({ text: 'hello' })) as PetProviderAudio
    expect(audio).toBeInstanceOf(PetProviderAudio)
    expect(audio.contentType).toBe('audio/wav')
    expect(audio.bytes).toEqual(wav)
    expect(await providers.speak({ text: 'hello' })).toBe(audio)
    expect(service).toHaveBeenCalledTimes(1)
    expect(await providers.hear({ audio: wav.toString('base64') })).toEqual({ ok: true, text: 'recognized' })
    expect(service).toHaveBeenLastCalledWith({ action: 'hear', dataUrl: data }, expect.any(AbortSignal))
    await providers.speak({ text: 'custom', voice: 'nova' })
    expect(service).toHaveBeenLastCalledWith(
      { action: 'speak', text: 'custom', voice: 'nova', speed: 1 },
      expect.any(AbortSignal)
    )
    expect(await providers.speak({ text: 'speed', rate: '+10%' })).toBeInstanceOf(PetProviderAudio)
    expect(service).toHaveBeenLastCalledWith(
      { action: 'speak', text: 'speed', voice: '', speed: 1.1 },
      expect.any(AbortSignal)
    )
  } finally {
    providers.close()
  }
})

test('transcription from an unloaded provider cannot complete successfully', async () => {
  const providers = new VideoPetProviders()
  let resolve!: (value: string) => void
  const unload = providers.speech.register({
    id: 'old',
    name: 'Old',
    transcribe: () =>
      new Promise(done => {
        resolve = done
      })
  })
  const pending = providers.hear({ audio: 'YQ==', provider: 'old' })
  unload()
  resolve('stale')
  expect(await pending).toMatchObject({ ok: false, reason: 'generate-error' })
  providers.close()
})
