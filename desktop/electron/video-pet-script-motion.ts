import type { VideoPetPoint } from './video-pet-types'

export interface VideoPetPositionCommand {
  kind: 'position'
  x: number
  y: number
  mode: 'instant' | 'spring' | 'line'
  duration: number
}
export interface VideoPetThrowCommand {
  kind: 'throw'
  angle: number
  power: number
}
export type VideoPetMotionCommand = VideoPetPositionCommand | VideoPetThrowCommand

export function videoPetPositionPath(
  from: VideoPetPoint,
  target: VideoPetPoint,
  command: VideoPetPositionCommand,
  power: number
) {
  let point = { ...from },
    velocity = { x: 0, y: 0 },
    last = 0
  return (elapsed: number): VideoPetPoint & { done: boolean } => {
    if (command.mode === 'instant' || (command.mode === 'line' && command.duration === 0))
      return { ...target, done: true }
    if (command.mode === 'line') {
      const progress = Math.min(1, Math.max(0, elapsed / command.duration))
      return {
        x: from.x + (target.x - from.x) * progress,
        y: from.y + (target.y - from.y) * progress,
        done: progress === 1
      }
    }
    // Match the reference spring's stiffness, damping and maximum frame step.
    const dt = Math.min(Math.max(0, elapsed - last) / 1000, 1 / 30)
    last = elapsed
    for (const axis of ['x', 'y'] as const) {
      velocity[axis] += ((target[axis] - point[axis]) * 200 - velocity[axis] * 30) * power * dt
      point[axis] += velocity[axis] * dt
    }
    const done =
      Math.abs(target.x - point.x) < 0.5 &&
      Math.abs(target.y - point.y) < 0.5 &&
      Math.abs(velocity.x) < 1 &&
      Math.abs(velocity.y) < 1
    return { ...(done ? target : point), done }
  }
}

export function videoPetScriptVelocity(angle: number, power: number, strength: number): VideoPetPoint {
  const speed = 3600 * (1 - Math.exp((-power * 1200) / 3600)) * strength
  const radians = (angle * Math.PI) / 180
  return { x: Math.cos(radians) * speed, y: -Math.sin(radians) * speed }
}
