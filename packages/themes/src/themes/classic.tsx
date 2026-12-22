import {
  EdgeNotification,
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
import type { Theme } from '../types'

/** ImmichFrame's look: clock and date bottom-left, photo info bottom-right, over a soft gradient. */
export const classic: Theme = {
  id: 'classic',
  needsMatte: false,
  usesClockAnchor: false,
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
    const caption = p.options.show.location ? photoCaption(p.meta, p.timeZone) : ''
    const description = p.meta?.description ?? ''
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
        </div>
        {caption || description ? (
          <div
            style={{
              position: 'absolute',
              right: m,
              bottom: landscape ? m : m + Math.round(260 * u),
              maxWidth: landscape ? p.size.width * 0.4 : p.size.width - 2 * m,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: 6 * u,
              ...font(p.options),
              color: fg,
              textShadow: sh,
              textAlign: 'right',
            }}
          >
            {description ? <div style={{ fontSize: Math.round(34 * u), fontWeight: 500, lineHeight: 1.35 }}>{description}</div> : null}
            {caption ? <div style={{ fontSize: Math.round(30 * u), fontWeight: 400 }}>{caption}</div> : null}
          </div>
        ) : null}
        <EdgeNotification p={p} bottom={landscape ? m + Math.round(260 * u) : m + Math.round(360 * u)} />
      </Layer>
    )
  },
}
