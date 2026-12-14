import { afterEach, expect, test, vi } from 'vitest'
import { VideoPetAppMotion } from './video-pet-app-motion'
import { DEFAULT_VIDEO_PET_PHYSICS } from '../../../electron/video-pet-motion'
function fixture() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), 16))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  const physics = { ...DEFAULT_VIDEO_PET_PHYSICS, gravity: 0, groundFriction: 0, dragSpring: false, restitution: 1 }
  const position = vi.fn(),
    feedback = vi.fn(),
    settled = vi.fn()
  const motion = new VideoPetAppMotion({
    view: () => ({
      point: { x: 0, y: 0 },
      frame: { width: 320, height: 180 },
      area: { x: 0, y: 0, width: 4000, height: 2000 },
      ratio: 0.375,
      physics
    }),
    position,
    feedback,
    settled
  })
  return { motion, position, feedback, settled }
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
test('a fast pointer release starts inertial flight and continues beyond ten seconds', () => {
  const { motion, position } = fixture()
  motion.begin({ x: 100, y: 100 }, { x: 200, y: 200 })
  vi.advanceTimersByTime(32)
  motion.move({ x: 300, y: 200 })
  vi.advanceTimersByTime(32)
  motion.move({ x: 400, y: 200 })
  vi.advanceTimersByTime(16)
  expect(motion.release()).toBe(true)
  const released = position.mock.lastCall![0].x
  vi.advanceTimersByTime(80)
  expect(position.mock.lastCall![0].x).toBeGreaterThan(released)
  vi.advanceTimersByTime(11000)
  expect(motion.active).toBe(true)
  motion.dispose()
})
test('a held double-press slingshot launches backwards, while a stale ordinary drag and cancel settle', () => {
  const { motion, feedback } = fixture()
  motion.begin({ x: 500, y: 200 }, { x: 550, y: 250 })
  motion.release()
  vi.advanceTimersByTime(100)
  motion.begin({ x: 500, y: 200 }, { x: 550, y: 250 })
  motion.move({ x: 750, y: 250 })
  vi.advanceTimersByTime(3300)
  expect(motion.release()).toBe(true)
  expect(feedback.mock.lastCall![0].vx).toBeLessThan(0)
  motion.stop()
  vi.advanceTimersByTime(300)
  motion.begin({ x: 500, y: 200 }, { x: 550, y: 250 })
  motion.move({ x: 750, y: 250 })
  vi.advanceTimersByTime(200)
  expect(motion.release()).toBe(false)
  expect(motion.active).toBe(false)
  motion.begin({ x: 500, y: 200 }, { x: 550, y: 250 })
  motion.move({ x: 750, y: 250 })
  vi.advanceTimersByTime(32)
  expect(motion.release(true)).toBe(false)
  expect(motion.active).toBe(false)
})
test('two in-app pets exchange momentum within their own scene and remove their collision slots on unmount', () => {
  fixture().motion.dispose()
  const scene = new Set<VideoPetAppMotion>(),
    physics = { ...DEFAULT_VIDEO_PET_PHYSICS, gravity: 0, groundFriction: 0, restitution: 1 }
  let firstPoint = { x: 100, y: 100 },
    secondPoint = { x: 350, y: 100 }
  const firstFeedback = vi.fn(),
    secondFeedback = vi.fn(),
    beforeFlight = vi.fn()
  const base = {
    frame: { width: 320, height: 180 },
    area: { x: 0, y: 0, width: 4000, height: 2000 },
    ratio: 0.375,
    physics
  }
  const first = new VideoPetAppMotion(
    {
      view: () => ({ ...base, point: firstPoint }),
      position: p => {
        firstPoint = p
      },
      feedback: firstFeedback,
      settled: p => {
        firstPoint = p
      }
    },
    scene
  )
  const second = new VideoPetAppMotion(
    {
      view: () => ({ ...base, point: secondPoint }),
      position: p => {
        secondPoint = p
      },
      feedback: secondFeedback,
      settled: p => {
        secondPoint = p
      },
      beforeFlight
    },
    scene
  )
  first.mount()
  second.mount()
  first.throw(firstPoint, { x: 1200, y: 0 })
  vi.advanceTimersByTime(250)
  expect(beforeFlight).toHaveBeenCalledTimes(1)
  expect(secondPoint.x).toBeGreaterThan(350)
  const a = firstFeedback.mock.lastCall![0],
    b = secondFeedback.mock.lastCall![0]
  expect(a.vx + b.vx).toBeCloseTo(1200)
  expect(b.vx).toBeGreaterThan(1100)
  first.dispose()
  second.dispose()
  expect(scene.size).toBe(0)
})
