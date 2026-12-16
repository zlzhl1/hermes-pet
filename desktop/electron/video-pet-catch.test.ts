import { expect, test } from 'vitest'

import { videoPetCatch } from './video-pet-catch'

test('only a moving pet caught at the speed threshold or faster scores', () => {
  expect(videoPetCatch(null, 462)).toBeNull()
  expect(videoPetCatch({ vx: 0, vy: -399.9 }, 462)).toBeNull()
  expect(videoPetCatch({ vx: -240, vy: 320 }, 462)).toEqual({ speed: 400, width: 462, points: 4 })
})

test('catch points scale with the displayed size and never round down to zero', () => {
  expect(videoPetCatch({ vx: 800, vy: 0 }, 231)?.points).toBe(16)
  expect(videoPetCatch({ vx: 800, vy: 0 }, 650)?.points).toBe(6)
  expect(videoPetCatch({ vx: 400, vy: 0 }, 2400)?.points).toBe(1)
  expect(videoPetCatch({ vx: Infinity, vy: 0 }, 462)).toBeNull()
  expect(videoPetCatch({ vx: 600, vy: 0 }, 0)).toBeNull()
})
