import { expect, test, vi } from 'vitest'
import { PetEnvironmentService, petEnvironmentText, petWindKph } from './video-pet-environment'
function result(body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }))
}
test('city keyed requests coalesce, refresh and expire without sharing mutable cache data', async () => {
  let time = 1000000
  const request = vi.fn((url: string | URL | Request) =>
    result({
      city: new URL(String(url)).searchParams.get('city') || 'IP city',
      province: 'region',
      weather: '小雨',
      temperature: '12',
      humidity: '60',
      feels_like: '10',
      weather_icon: '305',
      wind_power: '4-5级',
      report_time: '7分钟前发布'
    })
  )
  const service = new PetEnvironmentService(request as typeof fetch, () => time)
  const [first, second] = await Promise.all([service.read('杭州'), service.read('杭州')])
  expect(request).toHaveBeenCalledTimes(1)
  expect(first.weather).toMatchObject({ temperatureC: 12, apparentC: 10, humidityPercent: 60, windKph: 29.5, code: 61 })
  first.city = 'edited'
  first.weather!.temperatureC = 999
  expect(second.city).toBe('杭州')
  expect((await service.read('杭州')).weather?.temperatureC).toBe(12)
  expect((await service.read('上海')).city).toBe('上海')
  expect((await service.read('')).city).toBe('IP city')
  await service.read('杭州', true)
  expect(request).toHaveBeenCalledTimes(4)
  time += 600001
  await service.read('杭州')
  expect(request).toHaveBeenCalledTimes(5)
  service.close()
  expect(await service.read('北京')).toEqual({})
  expect(request).toHaveBeenCalledTimes(5)
})
test('UAPI failure falls back to IP and weather, preserving partial facts when offline', async () => {
  const request = vi.fn((url: string | URL | Request) => {
    const parsed = new URL(String(url))
    if (parsed.hostname === 'uapis.cn') return result({ error: 'offline' })
    if (parsed.hostname === 'ipwho.is') return result({ success: true, city: 'Paris', region: 'IDF' })
    if (parsed.hostname === 'geocoding-api.open-meteo.com')
      return result({ results: [{ name: 'Paris', latitude: 48.8, longitude: 2.3 }] })
    return result({
      current: {
        temperature_2m: 20,
        apparent_temperature: 19,
        relative_humidity_2m: 30,
        wind_speed_10m: 10,
        weather_code: 0,
        time: '2026-01-01T12:00'
      }
    })
  })
  const service = new PetEnvironmentService(request as typeof fetch)
  const facts = await service.read()
  expect(facts).toMatchObject({ city: 'Paris', region: 'IDF', weather: { summary: '晴', code: 0, temperatureC: 20 } })
  expect(petEnvironmentText(facts)).toContain('Paris · 晴')
  expect(petEnvironmentText(facts)).toContain('体感 19 °C')
  service.close()
  const offline = new PetEnvironmentService(
    vi.fn(async () => {
      throw Error('offline')
    }) as typeof fetch
  )
  expect(await offline.read('杭州')).toEqual({ city: '杭州' })
  expect(await offline.read()).toEqual({})
  expect(petEnvironmentText(await offline.read())).toContain('暂不可用')
  offline.close()
})
test('Chinese wind names and ranges use the original Beaufort midpoint conversion', () => {
  expect(petWindKph('微风')).toBe(15.5)
  expect(petWindKph('4-5')).toBe(29.5)
  expect(petWindKph('4～5级')).toBe(29.5)
  expect(petWindKph('Level 1')).toBe(3)
  expect(petWindKph('99级')).toBe(118)
  expect(petWindKph('unknown')).toBe(0)
})
