import { easeTiltDeg, flightTiltDeg, petTransform } from '../../../electron/video-pet-physics/physics/tilt'
import { landingSquash, squashScale } from '../../../electron/video-pet-physics/physics/squash'
import { SQ_DURATION_MS } from '../../../electron/video-pet-physics/physics/constants'
import type { VideoPetMotionFeedback } from '../../../electron/video-pet-motion'
/** Own only per-frame video transforms; React continues to own the player and its media lifecycle. */
export class VideoPetVisualMotion {
  private state: VideoPetMotionFeedback = { vx: 0, vy: 0, active: false }
  private tilt = 0
  private squashStarted = -Infinity
  private squash = 0
  private frame = 0
  private last = 0
  private enabled = true
  private facing = new WeakMap<HTMLVideoElement, 'left' | 'right'>()
  constructor(private readonly videos: () => readonly (HTMLVideoElement | null)[]) {}
  face(video: HTMLVideoElement, mirror: boolean) {
    this.facing.set(video, mirror ? 'right' : 'left')
    this.paint(performance.now())
  }
  update(state: VideoPetMotionFeedback, tiltEnabled: boolean) {
    this.state = state
    this.enabled = tiltEnabled
    if ((state.impact ?? 0) > 0) {
      this.squash = landingSquash(state.impact!)
      this.squashStarted = performance.now()
    }
    if (!this.frame) {
      this.last = performance.now()
      this.frame = requestAnimationFrame(now => this.tick(now))
    }
  }
  private paint(now: number) {
    const progress = (now - this.squashStarted) / SQ_DURATION_MS
    const scale = progress >= 0 && progress < 1 ? squashScale(progress, this.squash) : undefined
    for (const video of this.videos())
      if (video)
        video.style.transform = petTransform({
          facing: this.facing.get(video) ?? 'left',
          tiltDeg: this.tilt,
          scaleY: scale
        })
  }
  private tick(now: number) {
    const dt = Math.min((now - this.last) / 1000, 0.05)
    this.last = now
    this.tilt =
      this.state.active && this.enabled ? flightTiltDeg(this.state.vx, this.state.vy) : easeTiltDeg(this.tilt, 0, dt)
    this.paint(now)
    this.frame =
      this.state.active || this.tilt !== 0 || now - this.squashStarted < SQ_DURATION_MS
        ? requestAnimationFrame(time => this.tick(time))
        : 0
  }
  dispose() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
  }
}
/** Undo rotation, mirroring and squash before sampling the actual alpha mask. */
export function videoPetLocalPoint(video: HTMLVideoElement, x: number, y: number) {
  const rect = video.getBoundingClientRect(),
    width = video.clientWidth,
    height = video.clientHeight
  const css = getComputedStyle(video).transform
  const matrix = css && css !== 'none' ? new DOMMatrix(css) : new DOMMatrix()
  const centerX = rect.left + rect.width / 2 - matrix.e,
    centerY = rect.top + rect.height / 2 - matrix.f
  const point = new DOMPoint(x - centerX, y - centerY).matrixTransform(matrix.inverse())
  return { x: point.x + width / 2, y: point.y + height / 2, width, height }
}
