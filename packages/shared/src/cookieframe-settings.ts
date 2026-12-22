import { z } from 'zod'
import { ClockTime, ThemeId } from './device'

export const WeatherPlace = z.object({
  Name: z.string(),
  Latitude: z.number().min(-90).max(90),
  Longitude: z.number().min(-180).max(180),
})
export type WeatherPlace = z.infer<typeof WeatherPlace>

/** The `CookieFrame:` block of Settings.yml. ImmichFrame's `General` and `Accounts` blocks are untouched. */
export const CookieFrameSettings = z.object({
  NotifyToken: z.string().nullable().default(null),
  NotifyImageHosts: z.array(z.string()).default([]),
  Matting: z
    .object({
      Enabled: z.boolean().default(true),
      IdleUnloadSeconds: z.number().int().positive().default(300),
      Prefetch: z.boolean().default(true),
    })
    .default({ Enabled: true, IdleUnloadSeconds: 300, Prefetch: true }),
  Cache: z.object({ MaxGB: z.number().positive().default(20) }).default({ MaxGB: 20 }),
  Filters: z
    .object({
      Screenshots: z.boolean().default(true),
      Documents: z.boolean().default(true),
      Blurry: z.boolean().default(true),
      Bursts: z.boolean().default(true),
    })
    .default({ Screenshots: true, Documents: true, Blurry: true, Bursts: true }),
  /** Weather from Open-Meteo for `Place`; without one, ImmichFrame's OpenWeatherMap settings apply. */
  Weather: z
    .object({ Place: WeatherPlace.nullable().default(null), Unit: z.enum(['celsius', 'fahrenheit']).default('celsius') })
    .default({ Place: null, Unit: 'celsius' }),
  DeviceDefaults: z
    .object({
      Theme: ThemeId.default('lockscreen'),
      NightTheme: ThemeId.default('night'),
      NightStart: ClockTime.default('23:00'),
      NightEnd: ClockTime.default('07:00'),
      JpegQuality: z.number().int().min(40).max(100).default(85),
    })
    .default({ Theme: 'lockscreen', NightTheme: 'night', NightStart: '23:00', NightEnd: '07:00', JpegQuality: 85 }),
})
export type CookieFrameSettings = z.infer<typeof CookieFrameSettings>
