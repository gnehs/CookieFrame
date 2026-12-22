import { afterEach, describe, expect, test } from 'bun:test'
import { harness, testConfig, writeSettings, type Harness } from './helpers/harness'

let h: Harness | null = null
afterEach(() => {
  h?.close()
  h = null
})

const headers = { authorization: 'Bearer pw', 'content-type': 'application/json' }
const taipei = { Name: '台北市', Latitude: 25.0375, Longitude: 121.5637 }

async function boot(general: Record<string, unknown> = {}) {
  const calls: URL[] = []
  const config = testConfig()
  writeSettings(config.configDir, { General: { AdminPassword: 'pw', ...general }, Accounts: [] })
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())
    calls.push(url)
    if (url.hostname === 'api.open-meteo.com') return Response.json({ current: { temperature_2m: 22.5, weather_code: 61, is_day: 0 } })
    if (url.hostname === 'geocoding-api.open-meteo.com')
      return Response.json(url.searchParams.get('name') === 'Osaka' ? { results: [{ name: '大阪市', admin1: '大阪府', country: '日本', latitude: 34.69, longitude: 135.5 }] } : {})
    if (url.hostname === 'api.openweathermap.org') return Response.json({ name: 'Elsewhere', main: { temp: 9 }, weather: [{ description: 'rain', icon: '10d' }] })
    return new Response(null, { status: 404 })
  }) as typeof fetch
  h = await harness(config, { fetch: fetchImpl })
  return calls
}
const get = async (path: string) => (await (await h!.request(path, { headers })).json()) as any
const put = async (body: unknown) => h!.request('/api/Admin/Weather', { method: 'PUT', headers, body: JSON.stringify(body) })
const weatherCalls = (calls: URL[]) => calls.filter((u) => /open-?(meteo|weather)/.test(u.hostname))

describe('weather', () => {
  test('nothing is asked of anyone until a place is chosen', async () => {
    const calls = await boot()
    expect(await get('/api/Admin/Weather')).toMatchObject({ Place: null, source: null, now: null })
    expect(weatherCalls(calls)).toEqual([])
  })

  test('a chosen place gives its weather without a key, to frames and ImmichFrame clients alike', async () => {
    const calls = await boot()
    const res = await put({ Place: taipei, Unit: 'celsius' })
    expect(((await res.json()) as any).now).toMatchObject({ location: '台北市', temperature: 22.5, unit: '°C', description: '小雨' })
    expect(await get('/api/Weather')).toMatchObject({ location: '台北市', temperature: 22.5, unit: '°C', description: '小雨', iconId: '10n' })
    expect(weatherCalls(calls)).toHaveLength(1)
    expect(calls.at(-1)!.searchParams.get('latitude')).toBe('25.0375')
  })

  test('an imported OpenWeatherMap key keeps working until a place is chosen', async () => {
    await boot({ WeatherApiKey: 'k' })
    expect(await get('/api/Admin/Weather')).toMatchObject({ source: 'openweathermap', now: { location: 'Elsewhere' } })
    await put({ Place: taipei, Unit: 'fahrenheit' })
    expect(await get('/api/Admin/Weather')).toMatchObject({ source: 'open-meteo', now: { location: '台北市', unit: '°F' } })
  })

  test('places are found by county, by foreign name and by coordinates', async () => {
    await boot()
    const names = async (q: string) => (await get(`/api/Admin/Weather/Places?q=${encodeURIComponent(q)}`)).places.map((p: any) => p.Name)
    expect(await names('臺北')).toEqual(['台北市'])
    expect(await names('台中市西屯區')).toEqual(['台中市'])
    expect(await names('新竹')).toEqual(['新竹市', '新竹縣'])
    expect(await names('Osaka')).toEqual(['大阪市'])
    expect(await names('nowhere')).toEqual([])
    expect((await get('/api/Admin/Weather/Places?q=25.03,121.56')).places).toEqual([{ Name: '25.03, 121.56', Region: '座標', Latitude: 25.03, Longitude: 121.56 }])
    expect((await put({ Place: { ...taipei, Latitude: 99 }, Unit: 'celsius' })).status).toBe(400)
  })
})
