import { $connection } from '@/store/session'
import { $activeGatewayProfile } from '@/store/profile'
import { $videoPets, videoPetScope } from '@/store/video-pets'
import type { PetCompatSnapshot } from '../../electron/video-pet-compat-state'
import type { VideoPetBridge } from '../../electron/video-pet-types'
/** Retain acknowledgements across route effects; a full page reload can replay its latest signal once. */
const seen = new Map<string, number>()
export function observeVideoPetFocus(
  api: Pick<VideoPetBridge, 'onCompatibilityState'>,
  focus: (sessionId: string, scope: string) => boolean
): () => void {
  let live: { owner: string; state: PetCompatSnapshot } | undefined
  const consume = (owner: string, state: PetCompatSnapshot | undefined) => {
    if (!state || owner !== videoPetScope($connection.get(), $activeGatewayProfile.get())) return
    const leaf = state.sections.focusSession
    const data = leaf?.data as { sessionId?: unknown; ts?: unknown } | undefined
    if (
      !leaf ||
      leaf.counter <= (seen.get(owner) ?? 0) ||
      typeof data?.sessionId !== 'string' ||
      !data.sessionId ||
      data.sessionId === 'unknown' ||
      data.sessionId.length > 128 ||
      typeof data.ts !== 'number' ||
      !Number.isFinite(data.ts)
    )
      return
    if (!focus(data.sessionId, owner)) return
    seen.set(owner, leaf.counter)
    if (seen.size > 256) seen.delete(seen.keys().next().value!)
  }
  const retry = () => {
    const snapshot = $videoPets.get()
    if (snapshot) consume(snapshot.scope, snapshot.compatibilityState)
    if (live) consume(live.owner, live.state)
  }
  const stopState = api.onCompatibilityState((owner, state) => {
    if (owner !== videoPetScope($connection.get(), $activeGatewayProfile.get())) return
    live = { owner, state }
    consume(owner, state)
  })
  const stops = [$videoPets.listen(retry), $connection.listen(retry), $activeGatewayProfile.listen(retry)]
  retry()
  return () => {
    stopState()
    stops.forEach(stop => stop())
  }
}
