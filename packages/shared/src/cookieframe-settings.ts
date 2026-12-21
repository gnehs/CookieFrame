import { z } from 'zod'
import { ClockTime, ThemeId } from './device'

/** The `CookieFrame:` block of Settings.yml. ImmichFrame's `General` and `Accounts` blocks are untouched. */
export const CookieFrameSettings = z.object({
  NotifyToken: z.string().nullable().default(null),
  NotifyImageHosts: z.array(z.string()).default([]),
  Matting: z
    .object({
      Url: z.string().default('http://matting:8000'),
      IdleUnloadSeconds: z.number().int().positive().default(300),
      Prefetch: z.boolean().default(true),
    })
    .default({ Url: 'http://matting:8000', IdleUnloadSeconds: 300, Prefetch: true }),
  Cache: z.object({ MaxGB: z.number().positive().default(20) }).default({ MaxGB: 20 }),
  Filters: z
    .object({
      Screenshots: z.boolean().default(true),
      Documents: z.boolean().default(true),
      Blurry: z.boolean().default(true),
      Bursts: z.boolean().default(true),
    })
    .default({ Screenshots: true, Documents: true, Blurry: true, Bursts: true }),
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
