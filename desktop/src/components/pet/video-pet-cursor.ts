import type { CSSProperties } from 'react'
import type { VideoPet } from '../../../electron/video-pet-types'
interface PetCursorStyle extends CSSProperties {
  '--video-pet-cursor': string
  '--video-pet-cursor-dragging': string
}
export function videoPetCursorStyle(pet: Pick<VideoPet, 'resources'>, dragging = false): PetCursorStyle {
  const cursor = (name: string, fallback: string) => {
    const image = pet.resources?.find(resource => resource.name === 'pic/' + name + '.png')
    return image ? 'url(' + JSON.stringify(image.url) + ') 16 16, ' + fallback : fallback
  }
  return {
    cursor: dragging ? 'var(--video-pet-cursor-dragging)' : 'var(--video-pet-cursor)',
    '--video-pet-cursor': cursor('cursor-grab', 'grab'),
    '--video-pet-cursor-dragging': cursor('cursor-grabbing', 'grabbing')
  }
}
