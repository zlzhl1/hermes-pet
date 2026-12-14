import { VIDEO_PET_DEFAULT_WIDTH, type VideoPet, type VideoPetRect } from './video-pet-types'

export interface VideoPetWalkOptions {
  minDist: number
  maxDist: number
  margin: number
  leadSec: number
  tailSec: number
}

export interface VideoPetWalkRequest {
  clipId: string
  duration: number
  direction: -1 | 1
}

export const DEFAULT_VIDEO_PET_WALK: VideoPetWalkOptions = {
  minDist: 60,
  maxDist: 240,
  margin: 20,
  leadSec: 2,
  tailSec: 2
}

export function planVideoPetWalk(
  pet: VideoPet,
  origin: VideoPetRect,
  area: VideoPetRect,
  request: VideoPetWalkRequest,
  random = Math.random
) {
  const clip = pet.clips.find(clip => clip.id === request.clipId)
  const duration = request.duration
  const direction = request.direction

  if (
    !clip ||
    !pet.cues.move?.includes(clip.name) ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > 60 ||
    (direction !== -1 && direction !== 1)
  ) {
    return undefined
  }

  const override = pet.walkOptions && Object.hasOwn(pet.walkOptions, clip.name) ? pet.walkOptions[clip.name] : undefined
  const { minDist, maxDist, margin, leadSec, tailSec } = override ?? DEFAULT_VIDEO_PET_WALK
  const travelMs = (duration - leadSec - tailSec) * 1000
  const inset = (origin.width * (1 - pet.bodyWidthRatio)) / 2
  const left = area.x - inset + margin
  const right = area.x + area.width - origin.width + inset - margin
  const distance = ((minDist + random() * (maxDist - minDist)) * origin.width) / VIDEO_PET_DEFAULT_WIDTH
  const limit = direction < 0 ? Math.max(0, origin.x - left) : Math.max(0, right - origin.x)
  const delta = direction * Math.min(limit, distance)

  if (travelMs <= 0 || Math.abs(delta) < 1) {
    return undefined
  }

  const leadMs = leadSec * 1000

  return {
    durationMs: leadMs + travelMs,
    xAt: (elapsed: number) => Math.round(origin.x + delta * Math.max(0, Math.min(1, (elapsed - leadMs) / travelMs)))
  }
}
