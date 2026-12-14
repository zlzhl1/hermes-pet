import {
  collideVideoPets,
  stepVideoPetDrag,
  stepVideoPetFlight,
  type VideoPetFlight,
  videoPetFlightLimits,
  type VideoPetMotionFeedback,
  type VideoPetPhysics
} from '../../../electron/video-pet-motion'
import { type VideoPetDragSample, videoPetSlingshot, videoPetThrowVelocity } from '../../../electron/video-pet-release'
import type { VideoPetPoint, VideoPetRect } from '../../../electron/video-pet-types'

import { videoPetPress } from './video-pet-press'
interface MotionView {
  point: VideoPetPoint
  sleeping?: boolean
  frame: Pick<VideoPetRect, 'width' | 'height'>
  area: VideoPetRect
  ratio: number
  physics: VideoPetPhysics
}
interface MotionHost {
  beforeFlight?: () => void
  view: () => MotionView
  position: (point: VideoPetPoint) => void
  feedback: (frame: VideoPetMotionFeedback) => void
  settled: (point: VideoPetPoint) => void
}
/** Pointer following and released flight share one owner, so animation changes cannot cancel a throw. */
export class VideoPetAppMotion {
  private raf = 0
  private flight: VideoPetFlight | null = null
  private drag: {
    start: VideoPetPoint
    offset: VideoPetPoint
    target: VideoPetPoint
    sling: boolean
    samples: VideoPetDragSample[]
  } | null = null
  private lastPress: number | undefined
  private last = 0
  constructor(
    private readonly host: MotionHost,
    private readonly scene = new Set<VideoPetAppMotion>()
  ) {}
  mount() {
    this.scene.add(this)

    return () => this.dispose()
  }
  get active() {
    return this.flight !== null
  }
  get dragging() {
    return this.drag !== null
  }
  stop(notify = true) {
    cancelAnimationFrame(this.raf)
    this.raf = 0
    const point = this.flight ? { x: this.flight.x, y: this.flight.y } : null
    this.flight = null
    this.drag = null

    if (notify) {
      this.host.feedback({ vx: 0, vy: 0, active: false })

      if (point) {this.host.settled(point)}
    }

    return point
  }
  begin(point: VideoPetPoint, pointer: VideoPetPoint, now = performance.now()) {
    this.stop(false)
    const press = videoPetPress(this.lastPress, now)
    this.lastPress = press.next
    this.flight = { ...point, vx: 0, vy: 0 }
    this.drag = {
      start: point,
      offset: { x: pointer.x - point.x, y: pointer.y - point.y },
      target: point,
      sling: press.sling,
      samples: [{ ...pointer, time: now }]
    }
    this.last = now
    this.raf = requestAnimationFrame(time => this.tick(time))
  }
  move(pointer: VideoPetPoint, now = performance.now()) {
    if (!this.drag) {return}
    this.drag.target = { x: pointer.x - this.drag.offset.x, y: pointer.y - this.drag.offset.y }
    this.drag.samples.push({ ...pointer, time: now })
    this.drag.samples = this.drag.samples.filter(sample => now - sample.time <= 200)
  }
  release(cancelled = false, now = performance.now()) {
    if (!this.drag || !this.flight) {return false}

    const view = this.host.view(),
      drag = this.drag,
      point = { x: this.flight.x, y: this.flight.y }

    const velocity = cancelled
      ? { x: 0, y: 0 }
      : drag.sling
        ? videoPetSlingshot({ ...drag.start, width: view.frame.width }, point, view.physics.throwPower)
        : videoPetThrowVelocity(drag.samples, view.physics.throwPower, now)

    this.drag = null

    return this.throw(point, velocity)
  }
  throw(point: VideoPetPoint, velocity: VideoPetPoint) {
    if (Math.hypot(velocity.x, velocity.y) === 0) {
      this.stop()

      return false
    }

    this.stop(false)
    this.host.beforeFlight?.()
    this.flight = { ...point, vx: velocity.x, vy: velocity.y }
    this.last = performance.now()
    this.host.feedback({ vx: velocity.x, vy: velocity.y, active: true })
    this.raf = requestAnimationFrame(time => this.tick(time))

    return true
  }
  private collide(): number {
    if (!this.flight || !this.host.view().physics.petCollision) {return 0}
    const view = this.host.view()

    for (const other of this.scene) {
      const neighbor = other.host.view()

      if (other === this || other.drag || neighbor.sleeping || !neighbor.physics.petCollision) {continue}
      const state = other.flight ?? { ...neighbor.point, vx: 0, vy: 0 }

      const collision = collideVideoPets(
        this.flight,
        { ...this.flight, ...view.frame },
        view.ratio,
        state,
        { ...state, ...neighbor.frame },
        neighbor.ratio
      )

      if (!collision) {continue}
      this.flight = collision.next
      other.host.position(collision.other)

      if (other.flight) {other.flight = collision.other}
      else if (Math.hypot(collision.other.vx, collision.other.vy) > 0)
        {other.throw(collision.other, { x: collision.other.vx, y: collision.other.vy })}
      else {other.host.settled(collision.other)}

      return collision.speed
    }

    return 0
  }
  private tick(now: number) {
    if (!this.flight) {return}

    const view = this.host.view(),
      dt = (now - this.last) / 1000

    this.last = now

    let rest = false,
      impact = 0

    if (this.drag) {
      this.flight = stepVideoPetDrag(this.flight, this.drag.target, dt, view.physics)
      const limits = videoPetFlightLimits(view.frame, view.area, view.ratio, {})
      this.flight.x = Math.max(limits.left, Math.min(limits.right, this.flight.x))
      this.flight.y = Math.max(limits.top, Math.min(limits.bottom, this.flight.y))
    } else {
      const result = stepVideoPetFlight(
        this.flight,
        dt,
        videoPetFlightLimits(view.frame, view.area, view.ratio, {}),
        view.physics
      )

      this.flight = result.next
      rest = result.rest
      impact = Math.max(result.impact, this.collide())

      if (impact > result.impact) {rest = false}
      this.host.feedback({ vx: this.flight.vx, vy: this.flight.vy, active: true, impact })
    }

    this.host.position({ x: this.flight.x, y: this.flight.y })

    if (rest) {this.stop()}
    else {this.raf = requestAnimationFrame(time => this.tick(time))}
  }
  dispose() {
    this.scene.delete(this)
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.flight = null
    this.drag = null
  }
}
