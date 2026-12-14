import { expect, test } from 'vitest'
import { videoPetFontPixels, normalizeVideoPetFont } from './video-pet-font'
test('font follows the original 462px stage calibration and can stay fixed while the pet grows', () => {
  expect(videoPetFontPixels({ family: 'candy', size: 21, followPet: true }, 462).bubble).toBeCloseTo(21.021)
  expect(videoPetFontPixels({ family: 'candy', size: 21, followPet: true }, 924).bubble).toBeCloseTo(42.042)
  expect(videoPetFontPixels({ family: 'candy', size: 21, followPet: false }, 924).bubble).toBeCloseTo(21.021)
  expect(videoPetFontPixels({ family: 'system', size: 42, followPet: false }, 100).bubble).toBeCloseTo(42.042)
  expect(normalizeVideoPetFont({ family: 'not-css', size: 500, followPet: false })).toEqual({
    family: 'candy',
    size: 200,
    followPet: false
  })
})
