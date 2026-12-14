import { hermesApiAs, resolveOwnerNow } from '@/api/client'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { videoPetScope } from '@/store/video-pets'
import type { VideoPetBridge } from '../../electron/video-pet-types'
import type { PetChatReply } from '../../electron/video-pet-chat'

export function connectVideoPetChat(api: Pick<VideoPetBridge, 'onChatRequest' | 'finishChat'>): () => void {
  let generation = 0
  const changed = () => {
    generation += 1
  }
  const stopProfile = $activeGatewayProfile.listen(changed)
  const stopConnection = $connection.listen(changed)
  const stop = api.onChatRequest(async (scope, id, request) => {
    const epoch = generation
    const current = () =>
      epoch === generation && videoPetScope($connection.get(), $activeGatewayProfile.get()) === scope
    if (!current()) return
    const owner = resolveOwnerNow({
      connectionId: $connection.get()?.connectionId,
      profile: $activeGatewayProfile.get()
    })
    try {
      const value = await hermesApiAs<PetChatReply>(owner, {
        path: '/api/pets/chat',
        method: 'POST',
        timeoutMs: 122000,
        body: {
          system: request.system,
          history: request.history.map(({ role, content, ts, meme, action }) => ({ role, content, ts, meme, action })),
          user_text: request.userText,
          image_data_url: request.imageDataUrl,
          images: request.pool,
          actions: request.actions,
          model: request.preferred?.model,
          provider: request.preferred?.provider
        }
      })
      if (current()) api.finishChat(scope, id, { ok: true, value })
    } catch {
      if (current())
        api.finishChat(scope, id, {
          ok: false,
          message: 'Hermes pet chat service failed; check the profile model settings.'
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
