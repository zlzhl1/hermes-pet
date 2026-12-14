import type { VideoPet } from '../../../electron/video-pet-types'
export function selectVideoPetBubble(
  pet: Pick<VideoPet, 'utterance' | 'ambientBubbles'>,
  now: number,
  desktop: boolean,
  hovered?: string
) {
  return [pet.utterance, ...(pet.ambientBubbles ?? [])].find(
    bubble =>
      bubble &&
      (!bubble.surface || bubble.surface === (desktop ? 'desktop' : 'web')) &&
      (bubble.expiresAt > now || bubble.id === hovered)
  )
}
