import { z } from 'zod'

export const ThemeId = z.enum(['classic', 'lockscreen', 'cover', 'gallery', 'agenda', 'cinema', 'bubble', 'words', 'calendar', 'stamp', 'desktop', 'seasons', 'night'])
export type ThemeId = z.infer<typeof ThemeId>

export const DitherMode = z.enum(['off', '6bit', '565'])
export type DitherMode = z.infer<typeof DitherMode>

export const PanelCalibration = z.object({
  temperature: z.number().min(-100).max(100).default(0),
  contrast: z.number().min(0.5).max(1.5).default(1),
  saturation: z.number().min(0).max(2).default(1),
  gamma: z.number().min(0.5).max(2.5).default(1),
  sharpen: z.enum(['none', 'light', 'medium']).default('light'),
  dither: DitherMode.default('off'),
  jpegQuality: z.number().int().min(40).max(100).default(85),
})
export type PanelCalibration = z.infer<typeof PanelCalibration>

/** "HH:mm", 24-hour, server local time (TZ). */
export const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const ThemeOptions = z.object({
  fontFamily: z.string().default('Noto Sans TC'),
  fontScale: z.number().min(0.5).max(2).default(1),
  /** `photo` colours the bubble clock's glass by the photo; everything else treats it as `auto`. */
  color: z.union([z.enum(['auto', 'photo']), z.string().regex(/^#[0-9a-fA-F]{6}$/)]).default('auto'),
  /** glass: the clock is drawn as liquid glass bending the photo behind it, in themes that support it. */
  clockStyle: z.enum(['solid', 'glass']).default('solid'),
  /** How the weather symbol is drawn, in themes that have one. Glass needs a photo; without one it is flat. */
  weatherStyle: z.enum(['glass', 'flat']).default('glass'),
  /** Everything drawn as glass, notifications included: 0 is matt, 1 is fully transparent. */
  glassClarity: z.number().min(0).max(1).default(0.5),
  /** The subject's head rises out of the picture, over the bar above it, in themes that support it. */
  popOut: z.boolean().default(false),
  dateFormat: z.string().default('M月d日 EEEE'),
  hour12: z.boolean().default(false),
  margin: z.number().min(0).max(0.2).default(0.05),
  show: z
    .object({ clock: z.boolean(), date: z.boolean(), weather: z.boolean(), calendar: z.boolean(), location: z.boolean() })
    .default({ clock: true, date: true, weather: true, calendar: true, location: true }),
})
export type ThemeOptions = z.infer<typeof ThemeOptions>

export const DeviceSettings = z.object({
  name: z.string().default(''),
  overrideWidth: z.number().int().positive().nullable().default(null),
  overrideHeight: z.number().int().positive().nullable().default(null),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  theme: ThemeId.default('lockscreen'),
  /** Off: the day theme shows around the clock and no notification is held back. */
  nightEnabled: z.boolean().default(true),
  nightTheme: ThemeId.default('night'),
  nightStart: ClockTime.default('23:00'),
  nightEnd: ClockTime.default('07:00'),
  themeOptions: ThemeOptions.default(ThemeOptions.parse({})),
  calibration: PanelCalibration.default(PanelCalibration.parse({})),
  /** Base URL of the official Android app's local server, e.g. http://192.168.1.20:53287 */
  appUrl: z.string().url().nullable().default(null),
  lowPower: z.boolean().default(true),
})
export type DeviceSettings = z.infer<typeof DeviceSettings>

/** Normalised clientIdentifier: ImmichFrame strips non-alphanumerics before comparing. */
export type DeviceId = string & { readonly __brand: 'DeviceId' }
export function toDeviceId(clientIdentifier: string): DeviceId {
  return clientIdentifier.replace(/[^A-Za-z0-9]/g, '').toLowerCase() as DeviceId
}

export const CheckIn = z.object({
  clientIdentifier: z.string().min(1).max(128),
  width: z.number().positive().max(10000),
  height: z.number().positive().max(10000),
  dpr: z.number().positive().max(8),
  userAgent: z.string().max(512).default(''),
})
export type CheckIn = z.infer<typeof CheckIn>

/** Physical pixel size actually used for rendering. */
export interface PixelSize {
  width: number
  height: number
}

export function physicalSize(c: Pick<CheckIn, 'width' | 'height' | 'dpr'>): PixelSize {
  return { width: Math.round(c.width * c.dpr), height: Math.round(c.height * c.dpr) }
}

export const FrameInput = z.object({
  clientIdentifier: z.string().min(1),
  kind: z.enum(['next', 'previous', 'pause', 'info']),
})
export type FrameInput = z.infer<typeof FrameInput>
