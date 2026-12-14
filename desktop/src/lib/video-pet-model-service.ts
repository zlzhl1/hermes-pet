import { hermesApiAs, resolveOwnerNow } from '@/api/client'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { videoPetScope } from '@/store/video-pets'
import { petModelCatalog } from '../../electron/video-pet-models'
import type { VideoPetBridge } from '../../electron/video-pet-types'
export function connectVideoPetModels(api: Pick<VideoPetBridge, 'onModelsRequest' | 'finishModels'>): () => void {
  let epoch = 0
  const changed = () => {
    epoch += 1
  }
  const stopProfile = $activeGatewayProfile.listen(changed),
    stopConnection = $connection.listen(changed)
  const stop = api.onModelsRequest(async (scope, id) => {
    const generation = epoch
    const current = () =>
      generation === epoch && videoPetScope($connection.get(), $activeGatewayProfile.get()) === scope
    if (!current()) return
    const owner = resolveOwnerNow({
      connectionId: $connection.get()?.connectionId,
      profile: $activeGatewayProfile.get()
    })
    try {
      let result = petModelCatalog(
        await hermesApiAs(owner, { path: '/api/model/options?explicit_only=1', timeoutMs: 25000 })
      )
      if (!current()) return
      if (!result.providers.length)
        result = petModelCatalog(
          await hermesApiAs(owner, {
            path: '/api/model/options?include_unconfigured=1&explicit_only=1',
            timeoutMs: 25000
          })
        )
      if (current()) api.finishModels(scope, id, { ok: true, value: result })
    } catch (error) {
      if (current()) api.finishModels(scope, id, { ok: false, message: String(error) })
    }
  })
  return () => {
    changed()
    stop()
    stopProfile()
    stopConnection()
  }
}
