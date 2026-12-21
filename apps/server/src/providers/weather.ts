import type { WeatherInfo } from '@cookieframe/shared'
import type { GeneralSettings } from '../settings/legacy'

/** Swagger `IWeather` (ImmichFrame Weather.cs). */
export interface LegacyWeather {
  location: string | null
  temperature: number
  unit: string | null
  temperatureUnit: string | null
  description: string | null
  iconId: string | null
}

const CACHE_MS = 5 * 60_000
const UNIT_ABBR: Record<string, string> = { metric: '°C', imperial: '°F', standard: 'K' }

interface OwmResponse {
  name: string
  main: { temp: number }
  weather: { description: string; icon: string }[]
}

/** OpenWeatherMap current weather, cached 5 minutes (OpenWeatherMapService.cs). */
export class WeatherProvider {
  private cache: { key: string; value: LegacyWeather | null; expires: number } | null = null

  constructor(
    private readonly settings: () => GeneralSettings,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly baseUrl = 'https://api.openweathermap.org',
  ) {}

  async get(): Promise<LegacyWeather | null> {
    const s = this.settings()
    if (!s.WeatherApiKey) return null
    const key = `${s.WeatherApiKey}|${s.WeatherLatLong}|${s.UnitSystem}|${s.Language}`
    if (this.cache && this.cache.key === key && this.cache.expires > Date.now()) return this.cache.value
    const value = await this.fetchWeather(s).catch(() => null)
    this.cache = { key, value, expires: Date.now() + CACHE_MS }
    return value
  }

  private async fetchWeather(s: GeneralSettings): Promise<LegacyWeather | null> {
    const [lat = '0', lon = '0'] = (s.WeatherLatLong ?? '').split(',').map((x) => x.trim())
    const units = (s.UnitSystem ?? 'imperial').toLowerCase()
    const url = new URL('/data/2.5/weather', this.baseUrl)
    url.search = new URLSearchParams({ lat, lon, appid: s.WeatherApiKey!, units, lang: s.Language }).toString()
    const r = await this.fetchImpl(url, { signal: AbortSignal.timeout(10_000) })
    if (!r.ok) return null
    const w = (await r.json()) as OwmResponse
    const unit = UNIT_ABBR[units] ?? '°F'
    return {
      location: w.name,
      temperature: w.main.temp,
      unit,
      temperatureUnit: `${w.main.temp} ${unit}`,
      description: w.weather.map((x) => x.description).join(','),
      iconId: w.weather.map((x) => x.icon).join(','),
    }
  }

  async forRender(): Promise<WeatherInfo | null> {
    const w = await this.get()
    if (!w) return null
    return { location: w.location ?? '', temperature: w.temperature, unit: w.unit ?? '', description: w.description ?? '', icon: w.iconId ?? '' }
  }
}
