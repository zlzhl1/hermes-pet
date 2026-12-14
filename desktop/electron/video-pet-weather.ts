interface WeatherLocation {
  name: string
  admin1?: string
  country?: string
  latitude: number
  longitude: number
}

interface WeatherCurrent {
  temperature_2m: number
  apparent_temperature: number
  relative_humidity_2m: number
  wind_speed_10m: number
}

export async function readVideoPetWeather(city: string, language: string, request: typeof fetch = fetch) {
  const signal = AbortSignal.timeout(8000)
  const search = new URL('https://geocoding-api.open-meteo.com/v1/search')
  search.search = new URLSearchParams({ name: city, language, count: '1' }).toString()
  const response = await request(search, { signal })

  if (!response.ok) {
    throw new Error('Geocoding request failed.')
  }

  const { results } = (await response.json()) as { results?: WeatherLocation[] }
  const location = results?.[0]

  if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) {
    return null
  }

  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m'
  }).toString()
  const forecast = await request(url, { signal })

  if (!forecast.ok) {
    throw new Error('Weather request failed.')
  }

  const { current } = (await forecast.json()) as { current?: WeatherCurrent }

  if (
    !current ||
    [current.temperature_2m, current.apparent_temperature, current.relative_humidity_2m, current.wind_speed_10m].some(
      value => !Number.isFinite(value)
    )
  ) {
    throw new Error('Weather data is incomplete.')
  }

  return {
    location: [...new Set([location.name, location.admin1, location.country].filter(Boolean))].join(', '),
    current
  }
}
