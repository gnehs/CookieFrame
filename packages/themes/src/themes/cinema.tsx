import type { PixelSize } from '@cookieframe/shared'
import { Layer, PhotoImg, font, unit, weatherText } from '../common'
import { clockText, formatDate, photoCaption } from '../format'
import { notificationAt } from '../notification'
import type { Rect, Theme } from '../types'

const SUBTITLE = '#f5efd6'
const BAR_TEXT = '#a6a29a'

/** Scope (2.39:1) on landscape panels; on portrait panels a square frame reads as cinematic. */
function band(size: PixelSize): Rect {
  const h = size.width >= size.height ? Math.round(size.width / 2.39) : size.width
  return { x: 0, y: Math.round((size.height - h) / 2), w: size.width, h }
}

/** How far a head rises into the top bar, as shares of the bar. The time and date take the rest. */
const POP_OUT = { min: 0.2, max: 0.52 }

/** Letterbox bars, a subtitle line for place and date, the time quietly in the top bar. */
export const cinema: Theme = {
  id: 'cinema',
  needsMatte: false,
  clockAnchors: [],
  pairsPortraits: false,
  photoFit: 'cover',
  photoRect: band,
  popOut: (options) => (options.popOut ? POP_OUT : null),
  background: (p) => (
    <Layer size={p.size} style={{ backgroundColor: '#000000' }}>
      {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : null}
      {p.popOut ? <PhotoImg photo={p.popOut.photo} rect={p.popOut.rect} /> : null}
    </Layer>
  ),
  behind: () => null,
  front: (p) => {
    const u = unit(p.size, p.options)
    const b = band(p.size)
    const bar = b.y
    const m = Math.round(Math.max(40 * u, p.options.margin * p.size.width))
    const caption = p.options.show.location ? photoCaption(p.meta, p.timeZone) : ''
    const line2 = p.meta?.description ?? ''
    const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
    const date = p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null
    const weather = weatherText(p)
    const barText = Math.round(Math.min(30 * u, bar * 0.32))
    const subSize = Math.round(Math.min(40 * u, bar * 0.3))
    return (
      <Layer size={p.size}>
        <div
          style={{
            position: 'absolute',
            left: m,
            top: 0,
            width: p.size.width - 2 * m,
            height: p.popOut ? Math.round(bar * (1 - POP_OUT.max)) : bar,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            ...font(p.options),
            fontSize: barText,
            color: BAR_TEXT,
            letterSpacing: 0.25 * barText,
          }}
        >
          <div>{p.options.show.clock ? [period, time].filter(Boolean).join(' ') : ''}</div>
          <div>{[date, weather].filter(Boolean).join('   ')}</div>
        </div>
        {caption || line2 ? (
          <div
            style={{
              position: 'absolute',
              left: m,
              top: b.y + b.h,
              width: p.size.width - 2 * m,
              height: p.size.height - b.y - b.h,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8 * u,
              ...font(p.options),
              color: SUBTITLE,
              textAlign: 'center',
            }}
          >
            {line2 ? <div style={{ fontSize: subSize, fontWeight: 500, lineHeight: 1.3 }}>{line2}</div> : null}
            {caption ? <div style={{ fontSize: Math.round(subSize * (line2 ? 0.75 : 1)), fontWeight: line2 ? 400 : 500 }}>{caption}</div> : null}
          </div>
        ) : null}
      </Layer>
    )
  },
  notification: (p) => {
    const b = band(p.size)
    return notificationAt(p, 'bottom', p.size.height - b.y - b.h + Math.round(24 * unit(p.size, p.options)))
  },
}
