import type { PixelSize, ThemeOptions } from '@cookieframe/shared'
import { Layer, PhotoImg, font, rectStyle, unit, weatherText } from '../common'
import { clockText, formatDate, photoCaption } from '../format'
import { notificationAt } from '../notification'
import type { Rect, Theme } from '../types'

const MAT = '#f1eee8'
const INK = '#2b2925'
const MUTED = '#77726a'

function frameRect(size: PixelSize, options: ThemeOptions): Rect {
  const s = Math.min(size.width, size.height)
  const pad = Math.round(s * Math.max(0.07, options.margin * 1.4))
  const caption = Math.round(s * 0.13)
  return { x: pad, y: pad, w: size.width - 2 * pad, h: size.height - 2 * pad - caption }
}

/** Museum mat: the whole photo on a paper mat, a small wall label, a quiet clock. */
export const gallery: Theme = {
  id: 'gallery',
  needsMatte: false,
  clockAnchors: [],
  pairsPortraits: false,
  photoFit: 'contain',
  photoRect: frameRect,
  background: (p) => {
    const u = unit(p.size, p.options)
    const box = p.photoRect ?? frameRect(p.size, p.options)
    const edge = Math.max(1, Math.round(2 * u))
    return (
      <Layer size={p.size} style={{ backgroundColor: MAT }}>
        <div
          style={{
            ...rectStyle({ x: box.x - edge, y: box.y - edge, w: box.w + 2 * edge, h: box.h + 2 * edge }),
            backgroundColor: '#ffffff',
            boxShadow: `0 ${6 * u}px ${24 * u}px rgba(40,30,20,0.22)`,
          }}
        />
        {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : null}
      </Layer>
    )
  },
  behind: () => null,
  front: (p) => {
    const u = unit(p.size, p.options)
    const box = p.photoRect ?? frameRect(p.size, p.options)
    const frame = frameRect(p.size, p.options)
    const place = p.options.show.location ? p.meta?.city || p.meta?.country || '' : ''
    const taken = p.meta?.takenAt ? formatDate(p.meta.takenAt, p.timeZone, 'yyyy年M月d日') : ''
    const title = p.meta?.description || place || '無題'
    const sub = p.meta?.description ? photoCaption(p.meta, p.timeZone) : place ? taken : ''
    const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
    const date = p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null
    const weather = weatherText(p)
    const top = Math.min(box.y + box.h, frame.y + frame.h) + Math.round(34 * u)
    const left = box.x
    const right = p.size.width - (box.x + box.w)
    return (
      <Layer size={p.size}>
        <div
          style={{
            position: 'absolute',
            left,
            top,
            maxWidth: box.w * 0.55,
            display: 'flex',
            flexDirection: 'column',
            gap: 8 * u,
            ...font(p.options),
          }}
        >
          <div style={{ fontSize: Math.round(34 * u), fontWeight: 600, color: INK, lineHeight: 1.3 }}>{title}</div>
          {sub && sub !== title ? <div style={{ fontSize: Math.round(26 * u), color: MUTED }}>{sub}</div> : null}
        </div>
        <div
          style={{
            position: 'absolute',
            right,
            top: top - Math.round(6 * u),
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 6 * u,
            ...font(p.options),
          }}
        >
          {p.options.show.clock ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 * u, color: INK }}>
              {period ? <div style={{ fontSize: Math.round(26 * u) }}>{period}</div> : null}
              <div style={{ fontSize: Math.round(64 * u), fontWeight: 300, lineHeight: 1 }}>{time}</div>
            </div>
          ) : null}
          {date || weather ? (
            <div style={{ fontSize: Math.round(26 * u), color: MUTED }}>{[date, weather].filter(Boolean).join('  ')}</div>
          ) : null}
        </div>
      </Layer>
    )
  },
  notification: (p) => notificationAt(p, 'bottom', Math.round(p.size.height * 0.2)),
}
