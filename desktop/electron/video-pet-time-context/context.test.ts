import { expect, test } from 'vitest'
import { festivalOf, historyStampOf, timeContextOf } from './context'
test('local midnight, weekdays and lunar festivals follow the original context rules', () => {
  expect(timeContextOf(new Date(2026, 11, 11, 23, 59))).toContain('星期五 23:59')
  expect(timeContextOf(new Date(2026, 11, 11, 23, 59))).toContain('工作日')
  expect(timeContextOf(new Date(2026, 11, 12, 0, 0))).toContain('星期六 00:00')
  expect(timeContextOf(new Date(2026, 11, 12, 0, 0))).toContain('周末')
  expect(festivalOf(new Date(2026, 1, 17, 12))).toContain('大年初一')
  expect(festivalOf(new Date(2026, 9, 1, 12))).toContain('国庆')
  expect(timeContextOf(new Date(NaN))).toBe('')
})
test('context distinguishes unknown weather and keeps cross-year history unambiguous', () => {
  const now = new Date(2026, 11, 12, 10, 30)
  expect(timeContextOf(now, { city: '杭州' })).toContain('别编')
  expect(
    timeContextOf(now, {
      city: '杭州',
      weather: { summary: '晴', temperatureC: 12, apparentC: 10, humidityPercent: 60, windKph: 5 }
    })
  ).toContain('风速 5 km/h')
  expect(historyStampOf(new Date(2025, 11, 31, 23, 50).getTime(), now)).toBe('2025年12月31日 23:50')
})
