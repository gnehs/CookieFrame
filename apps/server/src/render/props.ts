import type { ClockAnchor, PixelSize, RenderRequest } from '@cookieframe/shared'
import type { Rect, RgbaImage, ThemeProps } from '@cookieframe/themes'

/** Theme props with no photo pixels, for probes and layout scoring. */
export function themeProps(
  req: Pick<RenderRequest, 'now' | 'timeZone' | 'options' | 'weather' | 'events' | 'notification'>,
  design: PixelSize,
  extra: { photo: RgbaImage | null; photoRect: Rect | null; meta: ThemeProps['meta']; pairedMeta: ThemeProps['pairedMeta']; clockAnchor: ClockAnchor },
): ThemeProps {
  return {
    size: design,
    now: req.now,
    timeZone: req.timeZone,
    options: req.options,
    photo: extra.photo,
    meta: extra.meta,
    pairedMeta: extra.pairedMeta,
    photoRect: extra.photoRect,
    clockAnchor: extra.clockAnchor,
    textOnTop: false,
    emphasis: { behind: 'none', front: 'none' },
    weather: req.weather,
    events: req.events,
    notification: req.notification,
  }
}
