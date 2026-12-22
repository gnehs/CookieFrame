import type { CSSProperties } from 'react'
import type { PixelSize } from '@cookieframe/shared'
import { Layer, NotificationCard, PhotoImg, font, rectStyle, unit, weatherText } from '../common'
import { clockText, formatDate, formatEventTime } from '../format'
import type { Rect, Theme, ThemeProps } from '../types'

const PANEL = '#16181c'
const TEXT = '#f4f1ea'
const MUTED = '#9a9ca3'
const ACCENT = '#e8b04a'

function split(size: PixelSize): { photo: Rect; panel: Rect } {
  if (size.width >= size.height) {
    const pw = Math.round(size.width * 0.64)
    return { photo: { x: 0, y: 0, w: pw, h: size.height }, panel: { x: pw, y: 0, w: size.width - pw, h: size.height } }
  }
  const ph = Math.round(size.height * 0.6)
  return { photo: { x: 0, y: 0, w: size.width, h: ph }, panel: { x: 0, y: ph, w: size.width, h: size.height - ph } }
}

const MAX_EVENTS = 5

function Events(props: { p: ThemeProps; u: number }) {
  const { p, u } = props
  if (!p.options.show.calendar) return null
  const events = [...p.events].sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime())
  const shown = events.slice(0, MAX_EVENTS)
  const rest = events.length - shown.length
  const row: CSSProperties = { display: 'flex', flexDirection: 'row', gap: 20 * u, alignItems: 'flex-start' }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 * u }}>
      <div style={{ fontSize: Math.round(26 * u), fontWeight: 700, color: ACCENT, letterSpacing: 4 * u }}>今日行程</div>
      {shown.length === 0 ? <div style={{ fontSize: Math.round(32 * u), color: MUTED }}>今天沒有行程</div> : null}
      {shown.map((e, i) => (
        <div key={i} style={row}>
          <div style={{ width: 6 * u, alignSelf: 'stretch', borderRadius: 3 * u, backgroundColor: e.allDay ? ACCENT : '#5b8def', flexShrink: 0 }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 * u, flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
            <div style={{ fontSize: Math.round(24 * u), color: MUTED }}>{formatEventTime(e.start, e.end, e.allDay, p.timeZone)}</div>
            <div style={{ fontSize: Math.round(32 * u), fontWeight: 500, color: TEXT, lineHeight: 1.35, lineClamp: 2 } as CSSProperties}>
              {e.title}
            </div>
          </div>
        </div>
      ))}
      {rest > 0 ? <div style={{ fontSize: Math.round(26 * u), color: MUTED }}>{`還有 ${rest} 項`}</div> : null}
    </div>
  )
}

/** Photo beside a dark panel with the time, weather and today's events. */
export const agenda: Theme = {
  id: 'agenda',
  needsMatte: false,
  usesClockAnchor: false,
  pairsPortraits: true,
  photoFit: 'cover',
  photoRect: (size) => split(size).photo,
  background: (p) => {
    const { panel } = split(p.size)
    return (
      <Layer size={p.size} style={{ backgroundColor: PANEL }}>
        {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : null}
        <div style={{ ...rectStyle(panel), backgroundColor: PANEL }} />
      </Layer>
    )
  },
  behind: () => null,
  front: (p) => {
    const u = unit(p.size, p.options)
    const { panel } = split(p.size)
    const pad = Math.round(Math.max(48 * u, p.options.margin * Math.min(p.size.width, p.size.height)))
    const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
    const date = p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null
    const weather = weatherText(p)
    const landscape = p.size.width >= p.size.height
    return (
      <Layer size={p.size}>
        <div
          style={{
            ...rectStyle(panel),
            display: 'flex',
            flexDirection: landscape ? 'column' : 'row',
            padding: pad,
            gap: landscape ? 44 * u : 56 * u,
            ...font(p.options),
            color: TEXT,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 * u, flexShrink: 0, maxWidth: landscape ? undefined : panel.w * 0.42 }}>
            {p.options.show.clock ? (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 * u }}>
                <div style={{ fontSize: Math.round(140 * u), fontWeight: 300, lineHeight: 1, letterSpacing: -2 * u }}>{time}</div>
                {period ? <div style={{ fontSize: Math.round(36 * u), color: MUTED }}>{period}</div> : null}
              </div>
            ) : null}
            {date ? <div style={{ fontSize: Math.round(38 * u), fontWeight: 500 }}>{date}</div> : null}
            {weather ? (
              <div style={{ fontSize: Math.round(32 * u), color: MUTED }}>
                {p.weather?.location ? `${p.weather.location}  ${weather}` : weather}
              </div>
            ) : null}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
            <Events p={p} u={u} />
          </div>
        </div>
        {p.notification ? (
          <div style={{ position: 'absolute', left: Math.round(32 * u), right: panel.x > 0 ? p.size.width - panel.x + Math.round(32 * u) : Math.round(32 * u), top: Math.round(32 * u), display: 'flex' }}>
            <NotificationCard n={p.notification} u={u} options={p.options} style={{ flexGrow: 1 }} />
          </div>
        ) : null}
      </Layer>
    )
  },
}
