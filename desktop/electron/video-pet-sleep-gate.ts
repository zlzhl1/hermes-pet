import type { VideoPet } from './video-pet-types'
/** Match the original dispatcher: maintenance, movement and wake remain available. */
export function petSleepGated(route: string, method: string, pet: VideoPet | undefined, lockedUntil: number): boolean {
  if (!pet?.sleeping || lockedUntil > Date.now()) return false
  if (route === 'chat') return method === 'POST'
  if (route === 'todos') return method === 'POST' || method === 'DELETE'
  return ['anim', 'whisper', 'balance', 'environment', 'broadcast', 'bubble/clear', 'menu/click', 'voice'].includes(
    route
  )
}
