import { throwFrame, throwFrameRegion, throwSpace } from './video-pet-physics/physics/throw'
import { collidePet, overlapPush } from './video-pet-physics/physics/collide'
import { springStep } from './video-pet-physics/physics/spring'
import type { VideoPetPoint, VideoPetRect } from './video-pet-types'
export interface VideoPetPhysics {
  gravity: number
  restitution: number
  groundFriction: number
  throwPower: number
  ceilingBounce: boolean
  dragSpring: boolean
  impactAnimEnabled: boolean
  petCollision: boolean
  confineToScreen: boolean
  hapticEnabled?: boolean
  tiltGravity?: boolean
  shakeThrow?: boolean
  flightTilt: boolean
}
export const DEFAULT_VIDEO_PET_PHYSICS: VideoPetPhysics = {
  gravity: 1400,
  restitution: 0.78,
  groundFriction: 2.5,
  throwPower: 1,
  ceilingBounce: true,
  dragSpring: true,
  impactAnimEnabled: true,
  petCollision: true,
  confineToScreen: false,
  hapticEnabled: true,
  tiltGravity: true,
  shakeThrow: true,
  flightTilt: true
}
export interface VideoPetFlight extends VideoPetPoint {
  vx: number
  vy: number
}
export interface VideoPetFlightLimits {
  left: number
  right: number
  top: number
  bottom: number
}
export function videoPetFlightLimits(
  frame: Pick<VideoPetRect, 'width' | 'height'>,
  area: VideoPetRect,
  bodyWidthRatio: number,
  connected: { left?: boolean; right?: boolean; above?: boolean; below?: boolean }
): VideoPetFlightLimits {
  const margin = (frame.width * (1 - bodyWidthRatio)) / 2,
    foot = (frame.height * 330) / 360,
    left = area.x - margin,
    top = area.y
  return {
    left: connected.left ? -Infinity : left,
    right: connected.right ? Infinity : Math.max(left, area.x + area.width - frame.width + margin),
    top: connected.above ? -Infinity : top,
    bottom: connected.below ? Infinity : Math.max(top, area.y + area.height - foot)
  }
}
export function stepVideoPetFlight(
  current: VideoPetFlight,
  seconds: number,
  limits: VideoPetFlightLimits,
  options: VideoPetPhysics
) {
  const { x, y, vx, vy, hit, atRest } = throwFrame(
    current,
    seconds,
    { minX: limits.left, maxX: limits.right, minY: limits.top, maxY: limits.bottom },
    options
  )
  return { next: { x, y, vx, vy }, impact: hit?.speed ?? 0, rest: atRest }
}
/** Use panel seams for crossing, work areas for floors, and the rendered foot anchor for landing. */
export function stepVideoPetRegion(
  current: VideoPetFlight,
  seconds: number,
  frame: Pick<VideoPetRect, 'width' | 'height'>,
  areas: VideoPetRect[],
  panels: VideoPetRect[],
  ratio: number,
  options: VideoPetPhysics,
  locked = -1
) {
  const space = throwSpace({ areas, panels, size: frame.width, sideAllow: (frame.width * (1 - ratio)) / 2 })
  const foot = (frame.height * 330) / 360
  space.bounds = space.bounds.map((bounds, index) => ({
    ...bounds,
    maxY: Math.max(bounds.minY, areas[index].y + areas[index].height - foot)
  }))
  const { x, y, vx, vy, hit, atRest } = throwFrameRegion(current, seconds, space, options, locked)
  return { next: { x, y, vx, vy }, impact: hit?.speed ?? 0, rest: atRest }
}
export function stepVideoPetDrag(
  current: VideoPetFlight,
  target: VideoPetPoint,
  seconds: number,
  options: VideoPetPhysics
): VideoPetFlight {
  if (!options.dragSpring) return { ...target, vx: 0, vy: 0 }
  const dt = Math.min(Math.max(seconds, 0), 1 / 30)
  // Subdivide strong springs so a delayed desktop tick cannot destabilize explicit integration.
  const steps = Math.max(1, Math.ceil(dt * options.throwPower * 120)),
    sub = dt / steps
  let { x, y, vx, vy } = current
  for (let i = 0; i < steps; i++) {
    vx = springStep(vx, x, target.x, sub, options.throwPower)
    vy = springStep(vy, y, target.y, sub, options.throwPower)
    x += vx * sub
    y += vy * sub
  }
  return { x, y, vx, vy }
}
function body(frame: VideoPetRect, ratio: number) {
  const width = frame.width * ratio
  return {
    left: frame.x + (frame.width - width) / 2,
    right: frame.x + (frame.width + width) / 2,
    top: frame.y + (frame.height * 50) / 360,
    bottom: frame.y + (frame.height * 335) / 360
  }
}
export function collideVideoPets(
  moving: VideoPetFlight,
  frame: VideoPetRect,
  ratio: number,
  other: VideoPetFlight,
  otherFrame: VideoPetRect,
  otherRatio: number
) {
  const push = overlapPush(
    body({ ...frame, x: moving.x, y: moving.y }, ratio),
    body({ ...otherFrame, x: other.x, y: other.y }, otherRatio)
  )
  if (!push) return null
  const velocities = collidePet({ ...moving, size: frame.width }, { ...other, size: otherFrame.width })
  return {
    next: {
      ...moving,
      x: moving.x + push.dx,
      y: moving.y + push.dy,
      vx: velocities?.fvx ?? moving.vx,
      vy: velocities?.fvy ?? moving.vy
    },
    other: {
      ...other,
      x: other.x - push.dx,
      y: other.y - push.dy,
      vx: velocities?.hvx ?? other.vx,
      vy: velocities?.hvy ?? other.vy
    },
    speed: velocities?.impactSpeed ?? 0
  }
}

export interface VideoPetMotionFeedback {
  vx: number
  vy: number
  active: boolean
  impact?: number
}
