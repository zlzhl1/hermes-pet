import type { VideoPetRect } from './video-pet-types'

/** Pet position remains the video-stage origin; the speech window is a separate follower. */
export function videoPetBubbleBounds(
  pet: VideoPetRect,
  size: { width: number; height: number },
  area: VideoPetRect
): VideoPetRect {
  const width = Math.min(size.width, area.width),
    height = Math.min(size.height, area.height)

  const anchor = pet.y + pet.width * 0.108

  return {
    x: Math.round(Math.max(area.x, Math.min(area.x + area.width - width, pet.x + pet.width / 2 - width / 2))),
    y: Math.round(Math.max(area.y, Math.min(area.y + area.height - height, anchor - height))),
    width: Math.ceil(width),
    height: Math.ceil(height)
  }
}
