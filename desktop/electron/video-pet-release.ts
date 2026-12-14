import type { VideoPetPoint } from './video-pet-types'
export interface VideoPetDragSample extends VideoPetPoint {
  time: number
}
// Matches dsh-pet v0.4.13 shared/physics/release.ts: 150 ms release window,
// peak/mean blending, acceleration gain and a smooth speed limit.
export function videoPetThrowVelocity(
  samples: readonly VideoPetDragSample[],
  power: number,
  now = samples.at(-1)?.time ?? 0
): VideoPetPoint {
  const stopped = { x: 0, y: 0 },
    last = samples.at(-1)
  if (!last || now - last.time > 150) return stopped
  const trail = samples.filter(sample => now - sample.time <= 150)
  if (trail.length < 2) return stopped
  const first = trail[0],
    end = trail.at(-1)!,
    span = end.time - first.time
  if (span < 20) return stopped
  const vx = ((end.x - first.x) * 1000) / span,
    vy = ((end.y - first.y) * 1000) / span
  const mean = Math.hypot(vx, vy)
  if (mean < 1e-6) return stopped
  const segments: { speed: number; time: number }[] = []
  let previous = first
  for (const point of trail.slice(1)) {
    const dt = point.time - previous.time
    if (dt < 8) continue
    segments.push({ speed: (Math.hypot(point.x - previous.x, point.y - previous.y) * 1000) / dt, time: point.time })
    previous = point
  }
  const peak = segments.length ? Math.max(...segments.map(segment => segment.speed)) : mean
  let acceleration = 0
  if (segments.length >= 2) {
    const a = segments[0],
      b = segments.at(-1)!
    acceleration = (b.speed - a.speed) / Math.max((b.time - a.time) / 1000, 0.02)
  }
  const gain = 1 + Math.min(Math.max(acceleration, 0) / 8000, 1) * 0.6
  const speed = 3600 * (1 - Math.exp((-((mean + peak) / 2) * gain) / 3600)) * power
  return speed < 500 ? stopped : { x: (vx / mean) * speed, y: (vy / mean) * speed }
}
export function videoPetSlingshot(
  origin: VideoPetPoint & { width: number },
  end: VideoPetPoint,
  power: number
): VideoPetPoint {
  if (origin.width <= 0 || power <= 0) return { x: 0, y: 0 }
  const scale = (1200 * power) / (origin.width * 0.6)
  return { x: (origin.x - end.x) * scale, y: (origin.y - end.y) * scale }
}
