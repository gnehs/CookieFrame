import {
  EmptyBackground,
  Layer,
  PhotoImg,
  Scrim,
  font,
  fullRect,
  marginPx,
  shadow,
  textColor,
  unit,
  weatherText,
} from '../common'
import { clockText, formatDate, photoCaption } from '../format'
import { notificationAt } from '../notification'
import type { Theme, ThemeProps } from '../types'

/** A photo's description and caption, or null when it has neither to show. */
function photoInfo(p: ThemeProps, meta: ThemeProps['meta']) {
  const caption = p.options.show.location ? photoCaption(meta, p.timeZone) : ''
  const description = meta?.description ?? ''
  if (!caption && !description) return null
  const u = unit(p.size, p.options)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 * u }}>
      {description ? <div style={{ fontSize: Math.round(34 * u), fontWeight: 500, lineHeight: 1.35 }}>{description}</div> : null}
      {caption ? <div style={{ fontSize: Math.round(30 * u), fontWeight: 400 }}>{caption}</div> : null}
    </div>
  )
}

/**
 * ImmichFrame's look: clock and date bottom-left, photo info bottom-right, over a soft gradient. The
 * first photo of a pair is the left one, so its info goes under the clock.
 */
export const classic: Theme = {
  id: 'classic',
  needsMatte: false,
  clockAnchors: [],
  pairsPortraits: true,
  photoFit: 'cover',
  photoRect: (size) => fullRect(size),
  background: (p) => (
    <Layer size={p.size}>
      {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : <EmptyBackground size={p.size} />}
    </Layer>
  ),
  behind: () => null,
  front: (p) => {
    const u = unit(p.size, p.options)
    const m = marginPx(p.size, p.options)
    const fg = textColor(p.options)
    const sh = shadow(p.emphasis.front, 2 * u)
    const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
    const date = p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null
    const weather = weatherText(p)
    const leftInfo = p.pairedMeta ? photoInfo(p, p.meta) : null
    const rightInfo = photoInfo(p, p.pairedMeta ?? p.meta)
    const bandH = Math.round(p.size.height * 0.38)
    const landscape = p.size.width >= p.size.height
    return (
      <Layer size={p.size}>
        <Scrim rect={{ x: 0, y: p.size.height - bandH, w: p.size.width, h: bandH }} emphasis={p.emphasis.front} from="bottom" />
        <div
          style={{
            position: 'absolute',
            left: m,
            bottom: m,
            display: 'flex',
            flexDirection: 'column',
            ...font(p.options),
            color: fg,
            textShadow: sh,
          }}
        >
          {p.options.show.clock ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 14 * u }}>
              <div style={{ fontSize: Math.round(150 * u), fontWeight: 500, lineHeight: 1, letterSpacing: -2 * u }}>{time}</div>
              {period ? <div style={{ fontSize: Math.round(44 * u), fontWeight: 500 }}>{period}</div> : null}
            </div>
          ) : null}
          {date || weather ? (
            <div style={{ display: 'flex', gap: 24 * u, marginTop: 12 * u, fontSize: Math.round(44 * u), fontWeight: 400 }}>
              {date ? <div>{date}</div> : null}
              {weather ? <div>{weather}</div> : null}
            </div>
          ) : null}
          {leftInfo ? <div style={{ display: 'flex', marginTop: 12 * u, maxWidth: p.size.width * 0.4 }}>{leftInfo}</div> : null}
        </div>
        {rightInfo ? (
          <div
            style={{
              position: 'absolute',
              right: m,
              bottom: landscape ? m : m + Math.round(260 * u),
              maxWidth: landscape ? p.size.width * 0.4 : p.size.width - 2 * m,
              display: 'flex',
              ...font(p.options),
              color: fg,
              textShadow: sh,
              textAlign: 'right',
            }}
          >
            {rightInfo}
          </div>
        ) : null}
      </Layer>
    )
  },
  notification: (p) => {
    // Clear of the clock, and of the photo's details where those stand above or below it.
    const above = p.size.width < p.size.height ? 360 : p.pairedMeta && photoInfo(p, p.meta) ? 380 : 260
    return notificationAt(p, 'bottom', marginPx(p.size, p.options) + Math.round(above * unit(p.size, p.options)))
  },
}
