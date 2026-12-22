import { DeviceSettings, PanelCalibration, ThemeId, ThemeOptions, physicalSize, type PixelSize } from '@cookieframe/shared'
import { z } from 'zod'
import type { DeviceDto } from '@/components/device-select'
import type { Look } from '@/render/protocol'

const pixels = z.string().regex(/^([1-9]\d{0,4})?$/, '請輸入整數，或留白')

/** A frame's settings while they are being edited. Differs from `DeviceSettings` only where an input holds text. */
export const Draft = z.object({
  name: z.string().max(60, '最多 60 字'),
  theme: ThemeId,
  nightEnabled: z.boolean(),
  nightTheme: ThemeId,
  nightStart: DeviceSettings.shape.nightStart.unwrap(),
  nightEnd: DeviceSettings.shape.nightEnd.unwrap(),
  themeOptions: ThemeOptions.required(),
  calibration: PanelCalibration.required(),
  overrideWidth: pixels,
  overrideHeight: pixels,
  rotation: z.enum(['0', '90', '180', '270']),
  appUrl: z.union([z.literal(''), z.url('請輸入完整網址，例如 http://192.168.1.20:53287')]),
  lowPower: z.boolean(),
})
export type Draft = z.output<typeof Draft>

export function toDraft(s: DeviceSettings): Draft {
  return {
    name: s.name,
    theme: s.theme,
    nightEnabled: s.nightEnabled,
    nightTheme: s.nightTheme,
    nightStart: s.nightStart,
    nightEnd: s.nightEnd,
    themeOptions: s.themeOptions,
    calibration: s.calibration,
    overrideWidth: s.overrideWidth?.toString() ?? '',
    overrideHeight: s.overrideHeight?.toString() ?? '',
    rotation: String(s.rotation) as Draft['rotation'],
    appUrl: s.appUrl ?? '',
    lowPower: s.lowPower,
  }
}

/** Dithering only survives light compression. */
export const DITHER_MIN_QUALITY = 95
const calibrationOf = (d: Draft): PanelCalibration => ({
  ...d.calibration,
  jpegQuality: d.calibration.dither === 'off' ? d.calibration.jpegQuality : Math.max(d.calibration.jpegQuality, DITHER_MIN_QUALITY),
})

export function toSettings(d: Draft): DeviceSettings {
  return {
    ...d,
    name: d.name.trim(),
    calibration: calibrationOf(d),
    overrideWidth: d.overrideWidth ? Number(d.overrideWidth) : null,
    overrideHeight: d.overrideHeight ? Number(d.overrideHeight) : null,
    rotation: Number(d.rotation) as DeviceSettings['rotation'],
    appUrl: d.appUrl || null,
  }
}

const FALLBACK_SIZE: PixelSize = { width: 1920, height: 1080 }

/** The pixels the server will draw once the draft is saved. */
export function draftSize(d: Pick<Draft, 'overrideWidth' | 'overrideHeight'>, device: DeviceDto): PixelSize {
  const reported = device.reported ? physicalSize(device.reported) : FALLBACK_SIZE
  return { width: Number(d.overrideWidth) || reported.width, height: Number(d.overrideHeight) || reported.height }
}

/** How the draft looks with `theme`, or null while a size field holds something that cannot be drawn. */
export function lookOf(d: Draft, device: DeviceDto, theme: ThemeId): Look | null {
  if (!pixels.safeParse(d.overrideWidth).success || !pixels.safeParse(d.overrideHeight).success) return null
  return { theme, options: d.themeOptions, calibration: calibrationOf(d), rotation: Number(d.rotation) as Look['rotation'], size: draftSize(d, device) }
}
