import { hermesApiAs, resolveOwnerNow } from '@/api/client'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { videoPetScope } from '@/store/video-pets'
import type { VideoPetBridge } from '../../electron/video-pet-types'

/** Relay only two audio operations; the authenticated profile owns all credentials. */
export function connectVideoPetAudio(api: Pick<VideoPetBridge, 'onAudioRequest' | 'finishAudio'>): () => void {
  let generation = 0
  const changed = () => {
    generation += 1
  }
  const stopProfile = $activeGatewayProfile.listen(changed)
  const stopConnection = $connection.listen(changed)
  const stop = api.onAudioRequest(async (scope, id, request) => {
    const epoch = generation
    const current = () =>
      epoch === generation && videoPetScope($connection.get(), $activeGatewayProfile.get()) === scope
    if (!current()) return
    const owner = resolveOwnerNow({
      connectionId: $connection.get()?.connectionId,
      profile: $activeGatewayProfile.get()
    })
    try {
      let value: string
      if (request.action === 'speak') {
        const result = await hermesApiAs<{ data_url: string }>(owner, {
          path: '/api/audio/speak',
          method: 'POST',
          timeoutMs: 60000,
          body: { text: request.text, voice_id: request.voice || null, speed: request.speed }
        })
        value = result.data_url
      } else {
        const result = await hermesApiAs<{ transcript: string }>(owner, {
          path: '/api/audio/transcribe',
          method: 'POST',
          timeoutMs: 60000,
          body: { data_url: request.dataUrl }
        })
        value = result.transcript
      }
      if (current()) api.finishAudio(scope, id, { ok: true, value })
    } catch {
      if (current())
        api.finishAudio(scope, id, {
          ok: false,
          message: 'Hermes audio service failed; check the profile voice settings.'
        })
    }
  })
  return () => {
    changed()
    stop()
    stopProfile()
    stopConnection()
  }
}
