import { expect, test } from 'vitest'
import {
  DEFAULT_VIDEO_PET_PHYSICS as defaults,
  stepVideoPetRegion,
  stepVideoPetDrag,
  collideVideoPets
} from './video-pet-motion'
const frame = { width: 320, height: 180 },
  physics = { ...defaults, gravity: 0, groundFriction: 0 },
  ratio = 0.375
const left = { x: -1000, y: 0, width: 1000, height: 800 },
  right = { x: 0, y: 45, width: 1200, height: 900 }
test('high-speed throws cross real panel seams in both directions but respect confinement and gaps', () => {
  const regions = [left, right],
    start = { x: -200, y: 100, vx: 3000, vy: 0 }
  let state = start
  for (let i = 0; i < 5; i++) state = stepVideoPetRegion(state, 0.016, frame, regions, regions, ratio, physics).next
  expect(state.x + frame.width / 2).toBeGreaterThan(0)
  expect(state.vx).toBe(3000)
  for (let i = 0; i < 10; i++)
    state = stepVideoPetRegion({ ...state, vx: -3000 }, 0.016, frame, regions, regions, ratio, physics).next
  expect(state.x + frame.width / 2).toBeLessThan(0)
  const confined = stepVideoPetRegion(start, 0.05, frame, regions, regions, ratio, physics, 0)
  expect(confined.next.vx).toBeLessThan(0)
  const gap = [left, { ...right, x: 100 }]
  expect(stepVideoPetRegion(start, 0.05, frame, gap, gap, ratio, physics).next.vx).toBeLessThan(0)
})
test('stacked monitors cross a taskbar seam and an unbounded ceiling lets gravity bring the pet back', () => {
  const upper = { x: 0, y: 0, width: 1000, height: 800 },
    lower = { x: 0, y: 800, width: 1000, height: 800 }
  let state = { x: 250, y: 620, vx: 0, vy: 2000 }
  for (let i = 0; i < 8; i++)
    state = stepVideoPetRegion(
      state,
      0.016,
      frame,
      [{ ...upper, height: 760 }, lower],
      [upper, lower],
      ratio,
      physics
    ).next
  expect(state.y).toBeGreaterThan(800)
  expect(state.vy).toBe(2000)
  state = { x: 250, y: 0, vx: 0, vy: -900 }
  const gravity = { ...defaults, ceilingBounce: false }
  let highest = 0,
    rest = false
  for (let i = 0; i < 1500 && !rest; i++) {
    const result = stepVideoPetRegion(state, 0.016, frame, [upper], [upper], ratio, gravity)
    state = result.next
    rest = result.rest
    highest = Math.min(highest, state.y)
  }
  expect(highest).toBeLessThan(-100)
  expect(rest).toBe(true)
})
test('strong springs settle without numerical explosions and rigid dragging follows immediately', () => {
  const target = { x: 700, y: 300 }
  let state = { x: 0, y: 0, vx: 0, vy: 0 }
  for (let i = 0; i < 240; i++) state = stepVideoPetDrag(state, target, 0.1, { ...defaults, throwPower: 10 })
  expect(state.x).toBeCloseTo(700, 3)
  expect(state.y).toBeCloseTo(300, 3)
  expect(stepVideoPetDrag(state, { x: 100, y: 200 }, 0.016, { ...defaults, dragSpring: false })).toEqual({
    x: 100,
    y: 200,
    vx: 0,
    vy: 0
  })
})
test('different sizes conserve momentum and separating pets do not get a second impulse', () => {
  const small = { x: 0, y: 25, width: 100, height: 56.25 },
    large = { x: 60, y: -3.125, width: 200, height: 112.5 }
  const result = collideVideoPets({ ...small, vx: 1000, vy: 0 }, small, 1, { ...large, vx: 0, vy: 0 }, large, 1)!
  expect(result.next.vx * 100 ** 2 + result.other.vx * 200 ** 2).toBeCloseTo(1000 * 100 ** 2)
  expect(result.next.vx).toBeLessThan(0)
  expect(result.other.vx).toBeGreaterThan(0)
})
