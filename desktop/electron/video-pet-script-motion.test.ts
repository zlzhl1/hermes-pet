import { expect, test } from 'vitest'
import { videoPetPositionPath, videoPetScriptVelocity } from './video-pet-script-motion'

test('line motion preserves endpoints and duration; spring settles without overshoot', () => {
  const command = { kind: 'position' as const, x: 1, y: 1, mode: 'line' as const, duration: 1000 }
  const line = videoPetPositionPath({ x: -100, y: 50 }, { x: 100, y: 250 }, command, 1)
  expect(line(500)).toEqual({ x: 0, y: 150, done: false })
  expect(line(1100)).toEqual({ x: 100, y: 250, done: true })
  const spring = videoPetPositionPath({ x: 0, y: 0 }, { x: 300, y: -100 }, { ...command, mode: 'spring' }, 1)
  let result = spring(0)
  for (let time = 16; time <= 5000 && !result.done; time += 16) {
    result = spring(time)
    expect(result.x).toBeLessThanOrEqual(300)
    expect(result.y).toBeGreaterThanOrEqual(-100)
  }
  expect(result).toEqual({ x: 300, y: -100, done: true })
})

test('script throws use degrees counterclockwise and a soft speed ceiling', () => {
  const right = videoPetScriptVelocity(0, 1, 1)
  expect(right.x).toBeCloseTo(1020.4873, 3)
  expect(right.y).toBeCloseTo(0)
  const up = videoPetScriptVelocity(90, 1, 1)
  expect(up.x).toBeCloseTo(0)
  expect(up.y).toBeCloseTo(-right.x)
  expect(videoPetScriptVelocity(0, 100, 1).x).toBeLessThanOrEqual(3600)
})
