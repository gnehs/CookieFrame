import type { WeatherPlace } from '@cookieframe/shared'

/** Open-Meteo: current weather and place names without an API key. */
const FORECAST = 'https://api.open-meteo.com/v1/forecast'
const GEOCODING = 'https://geocoding-api.open-meteo.com/v1/search'

export interface Current {
  temperature: number
  description: string
  /** OpenWeatherMap icon id, which ImmichFrame's `WeatherIconUrl` expects. */
  icon: string
}

/** WMO weather codes, as far as Open-Meteo uses them. */
const CODES: Record<number, [description: string, icon: string]> = {
  0: ['晴', '01'],
  1: ['大致晴朗', '02'],
  2: ['多雲時晴', '03'],
  3: ['陰', '04'],
  45: ['霧', '50'],
  48: ['霧淞', '50'],
  51: ['毛毛雨', '09'],
  53: ['毛毛雨', '09'],
  55: ['毛毛雨', '09'],
  56: ['凍雨', '09'],
  57: ['凍雨', '09'],
  61: ['小雨', '10'],
  63: ['雨', '10'],
  65: ['大雨', '10'],
  66: ['凍雨', '13'],
  67: ['凍雨', '13'],
  71: ['小雪', '13'],
  73: ['雪', '13'],
  75: ['大雪', '13'],
  77: ['雪粒', '13'],
  80: ['陣雨', '09'],
  81: ['陣雨', '09'],
  82: ['強陣雨', '09'],
  85: ['陣雪', '13'],
  86: ['強陣雪', '13'],
  95: ['雷雨', '11'],
  96: ['雷雨夾冰雹', '11'],
  99: ['雷雨夾冰雹', '11'],
}

export async function currentWeather(place: WeatherPlace, unit: 'celsius' | 'fahrenheit', fetchImpl: typeof fetch): Promise<Current> {
  const url = new URL(FORECAST)
  url.search = new URLSearchParams({
    latitude: String(place.Latitude),
    longitude: String(place.Longitude),
    current: 'temperature_2m,weather_code,is_day',
    temperature_unit: unit,
  }).toString()
  const r = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`)
  const { current } = (await r.json()) as { current: { temperature_2m: number; weather_code: number; is_day: number } }
  const [description, icon] = CODES[current.weather_code] ?? ['', '03']
  return { temperature: current.temperature_2m, description, icon: `${icon}${current.is_day ? 'd' : 'n'}` }
}

/** Open-Meteo finds hardly any Taiwanese place by its Chinese name, so the counties are listed here. */
const TAIWAN: [name: string, latitude: number, longitude: number][] = [
  ['台北市', 25.0375, 121.5637],
  ['新北市', 25.012, 121.4657],
  ['基隆市', 25.1283, 121.7419],
  ['桃園市', 24.9937, 121.301],
  ['新竹市', 24.8138, 120.9675],
  ['新竹縣', 24.8387, 121.0178],
  ['苗栗縣', 24.5602, 120.8214],
  ['台中市', 24.1477, 120.6736],
  ['彰化縣', 24.0809, 120.5385],
  ['南投縣', 23.9157, 120.6869],
  ['雲林縣', 23.7092, 120.5433],
  ['嘉義市', 23.4801, 120.4491],
  ['嘉義縣', 23.459, 120.3325],
  ['台南市', 22.9999, 120.227],
  ['高雄市', 22.6273, 120.3014],
  ['屏東縣', 22.6762, 120.4929],
  ['宜蘭縣', 24.757, 121.753],
  ['花蓮縣', 23.9872, 121.6016],
  ['台東縣', 22.7583, 121.1444],
  ['澎湖縣', 23.5654, 119.5668],
  ['金門縣', 24.4321, 118.3171],
  ['連江縣', 26.1605, 119.95],
]

export interface FoundPlace extends WeatherPlace {
  /** What tells places of the same name apart. */
  Region: string
}

/** Places for a name, or for coordinates typed as `25.03, 121.56`. */
export async function findPlaces(query: string, fetchImpl: typeof fetch): Promise<FoundPlace[]> {
  const q = query.trim().replaceAll('臺', '台')
  const at = q.match(/^(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)$/)
  if (at) {
    const [Latitude, Longitude] = [Number(at[1]), Number(at[2])]
    if (Math.abs(Latitude) > 90 || Math.abs(Longitude) > 180) return []
    return [{ Name: `${at[1]}, ${at[2]}`, Region: '座標', Latitude, Longitude }]
  }
  if (q.length < 2) return []
  const local = TAIWAN.filter(([name]) => name.startsWith(q) || q.startsWith(name.slice(0, 2)))
  if (local.length) return local.map(([Name, Latitude, Longitude]) => ({ Name, Region: '台灣', Latitude, Longitude }))
  const url = new URL(GEOCODING)
  url.search = new URLSearchParams({ name: query.trim(), count: '8', language: 'zh-TW' }).toString()
  const r = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`)
  const { results = [] } = (await r.json()) as { results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] }
  return results.map((p) => ({
    Name: p.name,
    Region: [...new Set([p.admin1, p.country])].filter((x) => x && x !== p.name).join('，'),
    Latitude: p.latitude,
    Longitude: p.longitude,
  }))
}
