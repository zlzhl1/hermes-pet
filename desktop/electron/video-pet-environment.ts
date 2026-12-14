export interface PetWeather {
  city: string
  temperatureC: number
  apparentC: number
  humidityPercent: number
  windKph: number
  code: number
  summary: string
  observedAt: string
}
export interface PetEnvironment {
  region?: string
  city?: string
  weather?: PetWeather
}
const windNames = [
  '无风',
  '软风',
  '轻风',
  '微风',
  '和风',
  '清风',
  '强风',
  '疾风',
  '大风',
  '烈风',
  '狂风',
  '暴风',
  '飓风'
]
const windSpeeds = [0.5, 3, 8.5, 15.5, 24.5, 34.5, 44.5, 55.5, 68, 81, 94, 108, 118]
export function petWindKph(value: string): number {
  const named = windNames.indexOf(value.trim())
  const speed = (level: number) => windSpeeds[Math.min(12, Math.max(0, level))] ?? 0
  if (named >= 0) return speed(named)
  const range = /(\d+)\s*[-~～至到]\s*(\d+)/.exec(value)
  if (range) return (speed(Number(range[1])) + speed(Number(range[2]))) / 2
  const single = /(\d+)/.exec(value)
  return single ? speed(Number(single[1])) : 0
}
const iconCodes: Record<number, number> = {
  100: 0,
  150: 0,
  101: 1,
  102: 1,
  103: 2,
  104: 3,
  300: 80,
  301: 81,
  302: 95,
  303: 95,
  304: 96,
  305: 61,
  309: 61,
  306: 63,
  314: 63,
  307: 65,
  308: 65,
  310: 65,
  311: 65,
  312: 65,
  315: 65,
  316: 65,
  317: 65,
  318: 65,
  399: 61,
  313: 66,
  400: 71,
  408: 71,
  499: 71,
  404: 71,
  405: 71,
  406: 71,
  401: 73,
  409: 73,
  402: 75,
  403: 75,
  410: 75,
  407: 85,
  500: 45,
  501: 45,
  509: 45,
  514: 45,
  515: 45,
  502: 45,
  511: 45,
  512: 45,
  513: 45,
  503: 45,
  504: 45,
  507: 45,
  508: 45
}
function number(value: unknown): number | undefined {
  if ((typeof value !== 'number' && typeof value !== 'string') || value === '') return
  const result = Number(value)
  return Number.isFinite(result) ? result : undefined
}
function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim().slice(0, 128) || undefined : undefined
}
function observedAt(value: unknown, now: number): string {
  const raw = typeof value === 'string' ? value : ''
  const absolute = /(\d{1,2}):(\d{2})/.exec(raw)
  if (absolute) return absolute[1].padStart(2, '0') + ':' + absolute[2]
  const relative = /(\d+)\s*分钟前/.exec(raw)
  const date = new Date(now - (relative ? Number(relative[1]) * 60000 : 0))
  return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0')
}
function weatherText(code: number): string {
  const names: Record<number, string> = {
    0: '晴',
    1: '晴间多云',
    2: '多云',
    3: '阴',
    45: '雾',
    48: '雾凇',
    51: '小毛毛雨',
    53: '毛毛雨',
    55: '大毛毛雨',
    56: '冻毛毛雨',
    57: '冻毛毛雨',
    61: '小雨',
    63: '中雨',
    65: '大雨',
    66: '冻雨',
    67: '冻雨',
    71: '小雪',
    73: '中雪',
    75: '大雪',
    77: '米雪',
    80: '小阵雨',
    81: '阵雨',
    82: '强阵雨',
    85: '阵雪',
    86: '强阵雪',
    95: '雷雨',
    96: '雷雨伴冰雹',
    99: '强雷雨伴冰雹'
  }
  return names[code] ?? '天气状况未知'
}
export function petWeatherIcon(code: number): string {
  if (code === 0) return '☀️'
  if (code < 4) return code === 3 ? '☁️' : '⛅'
  if (code >= 95) return '⛈️'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '❄️'
  if (code === 45 || code === 48) return '🌫️'
  return '🌧️'
}
export function petEnvironmentText(facts: PetEnvironment, language = 'zh'): string {
  const weather = facts.weather,
    city = [facts.region, facts.city]
      .filter(Boolean)
      .filter((v, i, a) => a.indexOf(v) === i)
      .join(' ')
  if (!weather)
    return (city ? city + '\n' : '') + (language === 'zh' ? '天气数据暂不可用。' : 'Weather data is unavailable.')
  return (
    petWeatherIcon(weather.code) +
    ' ' +
    (city || weather.city) +
    ' · ' +
    weather.summary +
    '\n' +
    (language === 'zh' ? '气温 ' : 'Temperature ') +
    weather.temperatureC +
    ' °C · ' +
    (language === 'zh' ? '体感 ' : 'Feels like ') +
    weather.apparentC +
    ' °C\n' +
    (language === 'zh' ? '湿度 ' : 'Humidity ') +
    weather.humidityPercent +
    '% · ' +
    (language === 'zh' ? '风速 ' : 'Wind ') +
    weather.windKph +
    ' km/h'
  )
}
/** A cache belongs to one pet profile. Different city requests never share a result. */
export class PetEnvironmentService {
  private readonly cache = new Map<string, { value: PetEnvironment; until: number }>()
  private readonly pending = new Map<string, Promise<PetEnvironment>>()
  private readonly lifetime = new AbortController()
  constructor(
    private readonly request: typeof fetch = fetch,
    private readonly now = Date.now
  ) {}
  close(): void {
    this.lifetime.abort()
    this.cache.clear()
    this.pending.clear()
  }
  async read(city = '', fresh = false): Promise<PetEnvironment> {
    city = city.trim().slice(0, 32)
    if (this.lifetime.signal.aborted) return {}
    const cached = this.cache.get(city)
    if (!fresh && cached && cached.until > this.now()) return structuredClone(cached.value)
    const current = this.pending.get(city)
    if (current) return structuredClone(await current)
    const work = this.query(city)
      .then(value => {
        if (!this.lifetime.signal.aborted) {
          this.cache.set(city, { value, until: this.now() + (value.weather ? 600000 : 30000) })
          if (this.cache.size > 32) this.cache.delete(this.cache.keys().next().value!)
        }
        return value
      })
      .finally(() => this.pending.delete(city))
    this.pending.set(city, work)
    return structuredClone(await work)
  }
  private async json(url: string | URL, signal: AbortSignal): Promise<Record<string, unknown> | undefined> {
    try {
      const response = await this.request(url, {
        signal: AbortSignal.any([signal, this.lifetime.signal, AbortSignal.timeout(2500)])
      })
      if (!response.ok) return
      const result: unknown = await response.json()
      if (result && typeof result === 'object' && !Array.isArray(result)) return result as Record<string, unknown>
    } catch {
      /* Optional environment data must not prevent a pet reply. */
    }
  }
  private async query(city: string): Promise<PetEnvironment> {
    const signal = AbortSignal.timeout(8000)
    const url = new URL('https://uapis.cn/api/v1/misc/weather')
    url.searchParams.set('extended', 'true')
    if (city) url.searchParams.set('city', city)
    const body = await this.json(url, signal)
    const temperature = number(body?.temperature),
      humidity = number(body?.humidity)
    const place = text(body?.city),
      summary = text(body?.weather)
    if (place && summary && temperature !== undefined && humidity !== undefined) {
      return {
        city: place,
        region: text(body?.province),
        weather: {
          city: place,
          summary,
          temperatureC: temperature,
          apparentC: number(body?.feels_like) ?? temperature,
          humidityPercent: humidity,
          windKph: petWindKph(text(body?.wind_power) ?? ''),
          code: iconCodes[number(body?.weather_icon) ?? -1] ?? 3,
          observedAt: observedAt(body?.report_time, this.now())
        }
      }
    }
    const facts: PetEnvironment = city ? { city } : {}
    if (!city) {
      const location = await this.json('https://ipwho.is/', signal)
      if (location?.success === true && text(location.city)) {
        facts.city = text(location.city)
        facts.region = text(location.region)
      }
    }
    if (!facts.city || signal.aborted || this.lifetime.signal.aborted) return facts
    const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search')
    geoUrl.search = new URLSearchParams({ name: facts.city, language: 'zh', count: '1' }).toString()
    const geo = await this.json(geoUrl, signal)
    const candidate = Array.isArray(geo?.results) ? geo.results[0] : undefined
    if (!candidate || typeof candidate !== 'object') return facts
    const lat = number(candidate.latitude),
      lon = number(candidate.longitude)
    if (lat === undefined || lon === undefined || Math.abs(lat) > 90 || Math.abs(lon) > 180) return facts
    const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast')
    forecastUrl.search = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      timezone: 'auto',
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code'
    }).toString()
    const forecast = await this.json(forecastUrl, signal)
    const raw = forecast?.current as Record<string, unknown> | undefined
    const values = [
      'temperature_2m',
      'apparent_temperature',
      'relative_humidity_2m',
      'wind_speed_10m',
      'weather_code'
    ].map(key => number(raw?.[key]))
    if (values.some(value => value === undefined)) return facts
    const [temperatureC, apparentC, humidityPercent, windKph, code] = values as number[]
    facts.weather = {
      city: text(candidate.name) ?? facts.city,
      temperatureC,
      apparentC,
      humidityPercent,
      windKph,
      code,
      summary: weatherText(code),
      observedAt: text(raw?.time) ?? new Date(this.now()).toISOString()
    }
    facts.region ??= text(candidate.admin1)
    return facts
  }
}
