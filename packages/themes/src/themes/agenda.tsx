import type { CSSProperties } from 'react'
import type { CalendarEvent, PixelSize } from '@cookieframe/shared'
import { Layer, PhotoImg, font, rectStyle, unit, weatherText } from '../common'
import { clockText, formatDate } from '../format'
import type { Rect, Theme, ThemeProps } from '../types'

const PAPER = '#f4f2ec'
const INK = '#141414'
const MUTED = '#8b8880'
const RULE = '#cfcbc1'
const RED = '#e2231a'

function split(size: PixelSize): { photo: Rect; panel: Rect } {
  if (size.width >= size.height) {
    const pw = Math.round(size.width * 0.64)
    return { photo: { x: 0, y: 0, w: pw, h: size.height }, panel: { x: pw, y: 0, w: size.width - pw, h: size.height } }
  }
  const ph = Math.round(size.height * 0.6)
  return { photo: { x: 0, y: 0, w: size.width, h: ph }, panel: { x: 0, y: ph, w: size.width, h: size.height - ph } }
}

const MAX_EVENTS = 5

type When = 'past' | 'now' | 'next' | 'later'

/** Where each event stands against the clock; the first one still to start is `next`. */
function timetable(events: CalendarEvent[], now: Date): { event: CalendarEvent; when: When }[] {
  const sorted = [...events].sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime())
  const next = sorted.find((e) => !e.allDay && e.start > now)
  return sorted.map((event) => ({
    event,
    when: event.allDay ? 'later' : event.end <= now ? 'past' : event.start <= now ? 'now' : event === next ? 'next' : 'later',
  }))
}

/** A timetable: a column of times and a column of what happens then, ruled apart. */
function Events(props: { p: ThemeProps; u: number }) {
  const { p, u } = props
  if (!p.options.show.calendar) return null
  const rows = timetable(p.events, p.now)
  const shown = rows.slice(0, MAX_EVENTS)
  const rest = rows.length - shown.length
  const small = Math.round(24 * u)
  const line: CSSProperties = { height: Math.max(1, Math.round(u)), backgroundColor: RULE }
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', paddingBottom: 14 * u, fontSize: small, fontWeight: 700, letterSpacing: 3 * u }}>
        <div>今日行程</div>
        <div style={{ color: MUTED, fontWeight: 500, letterSpacing: 0 }}>{rows.length > 0 ? `${rows.length} 項` : ''}</div>
      </div>
      <div style={{ height: Math.max(2, Math.round(3 * u)), backgroundColor: INK }} />
      {shown.length === 0 ? <div style={{ paddingTop: 18 * u, fontSize: Math.round(30 * u), color: MUTED }}>今天沒有行程</div> : null}
      {shown.map(({ event: e, when }, i) => {
        const ink = when === 'past' ? MUTED : INK
        return (
          <div key={i} style={{ display: 'flex', flexDirection: 'column' }}>
            {i > 0 ? <div style={line} /> : null}
            <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-start', gap: 18 * u, padding: `${16 * u}px 0` }}>
              <div style={{ display: 'flex', flexDirection: 'column', width: Math.round(96 * u), flexShrink: 0, gap: 2 * u }}>
                <div style={{ fontSize: Math.round(30 * u), fontWeight: 700, lineHeight: 1.3, color: when === 'now' || when === 'next' ? RED : ink }}>
                  {e.allDay ? '整天' : formatDate(e.start, p.timeZone, 'HH:mm')}
                </div>
                {e.allDay ? null : <div style={{ fontSize: Math.round(22 * u), color: MUTED }}>{formatDate(e.end, p.timeZone, 'HH:mm')}</div>}
              </div>
              <div style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, fontSize: Math.round(30 * u), fontWeight: 500, lineHeight: 1.3, color: ink, lineClamp: 2 } as CSSProperties}>{e.title}</div>
            </div>
          </div>
        )
      })}
      {rest > 0 ? (
        <>
          <div style={line} />
          <div style={{ paddingTop: 14 * u, fontSize: small, color: MUTED }}>{`還有 ${rest} 項`}</div>
        </>
      ) : null}
    </div>
  )
}

/**
 * Photo beside a timetable in the Swiss manner: black grotesque on paper, one red, rules for structure.
 * What is past goes grey, and the time of what is on now or comes next is red.
 */
export const agenda: Theme = {
  id: 'agenda',
  needsMatte: false,
  clockAnchors: [],
  pairsPortraits: true,
  photoFit: 'cover',
  photoRect: (size) => split(size).photo,
  background: (p) => {
    const { panel } = split(p.size)
    return (
      <Layer size={p.size} style={{ backgroundColor: PAPER }}>
        {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : null}
        <div style={{ ...rectStyle(panel), backgroundColor: PAPER }} />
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
    const small = Math.round(28 * u)
    return (
      <Layer size={p.size}>
        <div
          style={{
            ...rectStyle(panel),
            display: 'flex',
            flexDirection: landscape ? 'column' : 'row',
            padding: pad,
            gap: landscape ? 52 * u : 56 * u,
            ...font(p.options),
            color: INK,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0, maxWidth: landscape ? undefined : panel.w * 0.42 }}>
            <div style={{ width: Math.round(64 * u), height: Math.round(10 * u), backgroundColor: RED, marginBottom: 26 * u }} />
            {p.options.show.clock ? (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 * u }}>
                <div style={{ fontSize: Math.round(150 * u), fontWeight: 800, lineHeight: 0.95, letterSpacing: -6 * u }}>{time}</div>
                {period ? <div style={{ fontSize: Math.round(34 * u), fontWeight: 700, flexShrink: 0 }}>{period}</div> : null}
              </div>
            ) : null}
            {date ? <div style={{ fontSize: Math.round(38 * u), fontWeight: 700, marginTop: 14 * u }}>{date}</div> : null}
            {weather ? <div style={{ fontSize: small, color: MUTED, marginTop: 6 * u }}>{p.weather?.location ? `${p.weather.location}　${weather}` : weather}</div> : null}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
            <Events p={p} u={u} />
          </div>
        </div>
      </Layer>
    )
  },
  notification: (p) => {
    const { panel } = split(p.size)
    const gap = Math.round(32 * unit(p.size, p.options))
    return { x: gap, w: (panel.x > 0 ? panel.x : p.size.width) - 2 * gap, edge: 'top', offset: gap }
  },
}
