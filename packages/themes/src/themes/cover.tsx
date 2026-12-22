import {
  EmptyBackground,
  Layer,
  PhotoImg,
  Scrim,
  estimateEm,
  font,
  fullRect,
  marginPx,
  shadow,
  textColor,
  unit,
  weatherText,
} from '../common'
import { clockText, formatDate, zonedParts } from '../format'
import { notificationAt } from '../notification'
import type { Theme, ThemeProps } from '../types'

/** Masthead word: the photo's city, else country, else the year it was taken. */
function masthead(p: ThemeProps): string {
  const m = p.meta
  const place = p.options.show.location ? m?.city || m?.country : ''
  if (place) return place
  if (m?.takenAt) return String(zonedParts(m.takenAt, p.timeZone).year)
  return String(zonedParts(p.now, p.timeZone).year)
}

function geometry(p: ThemeProps) {
  const u = unit(p.size, p.options)
  const m = marginPx(p.size, p.options)
  const word = masthead(p)
  const maxW = p.size.width - 2 * m
  const landscape = p.size.width >= p.size.height
  const size = Math.round(Math.min(maxW / (estimateEm(word) * 1.02), p.size.height * (landscape ? 0.34 : 0.2)))
  const issueTop = m
  const issueSize = Math.round(30 * u)
  const mastTop = issueTop + Math.round(issueSize * 2) - Math.round(size * 0.04)
  return { u, m, word, size, issueTop, issueSize, mastTop }
}

/** Magazine cover: a huge place name behind the subject, cover lines and the time in front. */
export const cover: Theme = {
  id: 'cover',
  needsMatte: true,
  clockAnchors: [],
  pairsPortraits: false,
  photoFit: 'cover',
  photoRect: (size) => fullRect(size),
  background: (p) => (
    <Layer size={p.size}>
      {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : <EmptyBackground size={p.size} />}
    </Layer>
  ),
  behind: (p) => {
    const g = geometry(p)
    return (
      <Layer size={p.size}>
        <Scrim rect={{ x: 0, y: 0, w: p.size.width, h: g.mastTop + Math.round(g.size * 1.2) }} emphasis={p.emphasis.behind} from="top" />
        <div style={{ position: 'absolute', left: 0, top: g.mastTop, width: p.size.width, display: 'flex', justifyContent: 'center' }}>
          <div
            style={{
              ...font(p.options),
              fontSize: g.size,
              fontWeight: 900,
              lineHeight: 1,
              letterSpacing: 0.035 * g.size,
              color: textColor(p.options),
              textShadow: shadow(p.emphasis.behind, 2 * g.u),
              whiteSpace: 'nowrap',
            }}
          >
            {g.word}
          </div>
        </div>
      </Layer>
    )
  },
  front: (p) => {
    const g = geometry(p)
    const fg = textColor(p.options)
    const sh = shadow(p.emphasis.front, 1.5 * g.u)
    const now = zonedParts(p.now, p.timeZone)
    const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
    const date = p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null
    const taken = p.meta?.takenAt ? formatDate(p.meta.takenAt, p.timeZone, 'yyyy年M月d日') : null
    const weather = weatherText(p)
    const bandH = Math.round(p.size.height * 0.34)
    return (
      <Layer size={p.size}>
        <Scrim rect={{ x: 0, y: p.size.height - bandH, w: p.size.width, h: bandH }} emphasis={p.emphasis.front} from="bottom" />
        <div
          style={{
            position: 'absolute',
            left: g.m,
            top: g.issueTop,
            width: p.size.width - 2 * g.m,
            display: 'flex',
            justifyContent: 'space-between',
            ...font(p.options),
            fontSize: g.issueSize,
            fontWeight: 700,
            letterSpacing: 0.2 * g.issueSize,
            color: fg,
            textShadow: sh,
          }}
        >
          <div>{`${now.year} 年 ${now.month} 月號`}</div>
          <div>{`VOL. ${String(now.month).padStart(2, '0')}`}</div>
        </div>
        <div
          style={{
            position: 'absolute',
            left: g.m,
            bottom: g.m,
            display: 'flex',
            flexDirection: 'column',
            ...font(p.options),
            color: fg,
            textShadow: sh,
          }}
        >
          {p.options.show.clock ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 * g.u }}>
              <div style={{ fontSize: Math.round(120 * g.u), fontWeight: 300, lineHeight: 1 }}>{time}</div>
              {period ? <div style={{ fontSize: Math.round(36 * g.u) }}>{period}</div> : null}
            </div>
          ) : null}
          {date ? <div style={{ fontSize: Math.round(36 * g.u), fontWeight: 500, marginTop: 10 * g.u }}>{date}</div> : null}
        </div>
        <div
          style={{
            position: 'absolute',
            right: g.m,
            bottom: g.m,
            maxWidth: p.size.width * 0.42,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 8 * g.u,
            ...font(p.options),
            color: fg,
            textShadow: sh,
            textAlign: 'right',
          }}
        >
          {p.meta?.description ? (
            <div style={{ fontSize: Math.round(40 * g.u), fontWeight: 700, lineHeight: 1.3 }}>{p.meta.description}</div>
          ) : null}
          {taken ? <div style={{ fontSize: Math.round(28 * g.u), fontWeight: 400, letterSpacing: 2 * g.u }}>{`攝於 ${taken}`}</div> : null}
          {weather ? <div style={{ fontSize: Math.round(28 * g.u), fontWeight: 400 }}>{weather}</div> : null}
        </div>
      </Layer>
    )
  },
  notification: (p) => {
    const g = geometry(p)
    return notificationAt(p, 'bottom', g.m + Math.round(220 * g.u))
  },
}
