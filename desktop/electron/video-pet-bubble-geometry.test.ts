import { expect, test } from 'vitest'
import { videoPetBubbleBounds } from './video-pet-bubble-geometry'
test('speech remains above the head at both sizes without changing the pet stage', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 }
  for (const width of [360, 650]) {
    const pet = { x: 400, y: 500, width, height: (width * 9) / 16 },
      before = { ...pet }
    const bubble = videoPetBubbleBounds(pet, { width: 300, height: 160 }, area)
    expect(bubble.x + bubble.width / 2).toBe(pet.x + pet.width / 2)
    expect(bubble.y + bubble.height).toBeCloseTo(pet.y + pet.width * 0.108, 0)
    expect(pet).toEqual(before)
  }
})
test('speech stays readable at display corners, negative coordinates and after a size change', () => {
  const area = { x: -1920, y: 45, width: 1920, height: 1080 }
  for (const [x, y] of [
    [-2000, 50],
    [-100, 1100]
  ]) {
    const bubble = videoPetBubbleBounds({ x, y, width: 650, height: 366 }, { width: 460, height: 400 }, area)
    expect(bubble.x).toBeGreaterThanOrEqual(area.x)
    expect(bubble.y).toBeGreaterThanOrEqual(area.y)
    expect(bubble.x + bubble.width).toBeLessThanOrEqual(area.x + area.width)
    expect(bubble.y + bubble.height).toBeLessThanOrEqual(area.y + area.height)
  }
})
