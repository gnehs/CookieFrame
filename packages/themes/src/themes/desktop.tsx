import type { CSSProperties, ReactNode } from 'react'
import type { PixelSize, ThemeOptions } from '@cookieframe/shared'
import { Layer, PhotoImg, estimateEm, font, isDark, rectStyle, textColor, unit, weatherKind, weatherText } from '../common'
import { clockText, formatDate, formatEventTime, zonedParts } from '../format'
import type { Rect, Theme, ThemeProps } from '../types'

const WALLPAPER = '#0b7f7f'
const FACE = '#c3c3c3'
const LIGHT = '#ffffff'
const SHADE = '#808080'
const EDGE = '#1c1c1c'
const INK = '#141414'
const TITLE = 'linear-gradient(90deg, #0a1a7d 0%, #1c86cf 100%)'
const LED = '#ff4a36'

/** Windows have fixed places, so text may not grow as far as elsewhere. */
const windowUnit = (size: PixelSize, options: ThemeOptions) => unit(size, { ...options, fontScale: Math.min(options.fontScale, 1.1) })

const inset = (r: Rect, left: number, top = left, right = left, bottom = top): Rect => ({ x: r.x + left, y: r.y + top, w: r.w - left - right, h: r.h - top - bottom })

/** Heights of a window's parts. */
const chrome = (u: number) => ({ edge: Math.max(2, Math.round(3 * u)), title: Math.round(44 * u), menu: Math.round(42 * u), status: Math.round(40 * u) })

/** What a window holds, under its title. */
const inside = (win: Rect, u: number) => {
  const c = chrome(u)
  return inset(win, 2 * c.edge, 2 * c.edge + c.title, 2 * c.edge, 2 * c.edge)
}

interface Desktop {
  u: number
  bar: Rect
  photo: Rect
  picture: Rect
  clock: Rect | null
  weather: Rect | null
  notes: Rect
}

function arrange(size: PixelSize, options: ThemeOptions, has: { weather: boolean; events: boolean }): Desktop {
  const u = windowUnit(size, options)
  const s = Math.min(size.width, size.height)
  const gap = Math.round(Math.max(14 * u, Math.min(options.margin * 0.6, 0.06) * s))
  const barH = Math.round(60 * u)
  const bar: Rect = { x: 0, y: size.height - barH, w: size.width, h: barH }
  const landscape = size.width >= size.height
  const hasClock = options.show.clock || options.show.date
  const clockH = Math.round((options.show.clock ? 236 : 116) * u)
  const weatherH = Math.round(206 * u)

  const side: Rect = landscape
    ? { x: size.width - gap - Math.round(430 * u), y: gap, w: Math.round(430 * u), h: bar.y - 2 * gap }
    : { x: gap, y: bar.y - gap - Math.round(236 * u) - gap - weatherH, w: size.width - 2 * gap, h: Math.round(236 * u) + gap + weatherH }
  const photo: Rect = landscape ? { x: gap, y: gap, w: side.x - 2 * gap, h: side.h } : { x: gap, y: gap, w: side.w, h: side.y - 2 * gap }
  const c = chrome(u)
  const picture = inset(inside(photo, u), c.edge, c.menu + c.edge, c.edge, c.status + c.edge)

  const column: Rect = landscape ? side : { ...side, w: Math.round((side.w - gap) / 2) }
  const clock = hasClock ? { ...column, h: clockH } : null
  const under = clock ? clock.y + clock.h + gap : column.y
  const weather = has.weather ? { ...column, y: under, h: landscape ? weatherH : column.y + column.h - under } : null
  const top = weather ? weather.y + weather.h + gap : under
  const rest = column.y + column.h - top
  const notes: Rect = landscape ? { ...column, y: top, h: has.events ? rest : Math.min(rest, Math.round(480 * u)) } : { ...column, x: column.x + column.w + gap, w: side.w - column.w - gap }
  return { u, bar, photo, picture, clock, weather, notes }
}

const kindOf = (p: ThemeProps) => (p.options.show.weather && p.weather ? weatherKind(p.weather.icon) : null)
const hasEvents = (p: ThemeProps) => p.options.show.calendar && p.events.length > 0
const layoutOf = (p: ThemeProps) => arrange(p.size, p.options, { weather: p.options.show.weather && p.weather !== null, events: hasEvents(p) })

const raised = (edge: number): CSSProperties => ({
  borderStyle: 'solid',
  borderWidth: edge,
  borderTopColor: LIGHT,
  borderLeftColor: LIGHT,
  borderRightColor: EDGE,
  borderBottomColor: EDGE,
  backgroundColor: FACE,
})
const sunken = (edge: number, backgroundColor: string): CSSProperties => ({
  borderStyle: 'solid',
  borderWidth: edge,
  borderTopColor: SHADE,
  borderLeftColor: SHADE,
  borderRightColor: LIGHT,
  borderBottomColor: LIGHT,
  backgroundColor,
})

function TitleButton({ u, sign }: { u: number; sign: 'min' | 'max' | 'close' }) {
  const side = Math.round(30 * u)
  const path = { min: 'M6 18H15', max: 'M5 6H19V18H5ZM5 8H19', close: 'M6 6L18 18M18 6L6 18' }[sign]
  return (
    <div style={{ display: 'flex', width: side, height: side, alignItems: 'center', justifyContent: 'center', ...raised(Math.max(1, Math.round(2 * u))) }}>
      <svg width={Math.round(20 * u)} height={Math.round(20 * u)} viewBox="0 0 24 24">
        <path d={path} fill="none" stroke={INK} strokeWidth="3" />
      </svg>
    </div>
  )
}

/** An empty window; what it holds is placed over `inside`. */
function Window({ p, rect, title, u, buttons = false }: { p: ThemeProps; rect: Rect; title: string; u: number; buttons?: boolean }) {
  const c = chrome(u)
  return (
    <div style={{ ...rectStyle(rect), display: 'flex', flexDirection: 'column', ...raised(c.edge), padding: c.edge, boxShadow: `${6 * u}px ${8 * u}px 0 rgba(0,30,30,0.28)` }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: c.title, padding: `0 ${Math.round(7 * u)}px 0 ${Math.round(14 * u)}px`, backgroundImage: TITLE, color: '#ffffff', ...font(p.options) }}>
        <div style={{ fontSize: Math.round(25 * u), fontWeight: 700, lineHeight: 1.2, lineClamp: 1, flexShrink: 1, minWidth: 0 } as CSSProperties}>{title}</div>
        <div style={{ display: 'flex', gap: 4 * u, flexShrink: 0 }}>
          {buttons ? <TitleButton u={u} sign="min" /> : null}
          {buttons ? <TitleButton u={u} sign="max" /> : null}
          <TitleButton u={u} sign="close" />
        </div>
      </div>
    </div>
  )
}

/** Segments a to g of a digit, as bits. */
const SEGMENTS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f]
const SEGMENT_PATHS = ['M10 4H50L42 12H18Z', 'M54 7V46L50 50L46 44V15Z', 'M54 93V54L50 50L46 56V85Z', 'M10 96H50L42 88H18Z', 'M6 93V54L10 50L14 56V85Z', 'M6 7V46L10 50L14 44V15Z', 'M11 50L17 46H43L49 50L43 54H17Z']

function Led({ text, height, color, off }: { text: string; height: number; color: string; off: string }) {
  let x = 0
  const parts: ReactNode[] = []
  ;[...text].forEach((ch, i) => {
    if (ch === ':') {
      parts.push(<rect key={i} x={x + 7} y={28} width={9} height={9} fill={color} />, <rect key={`${i}b`} x={x + 5} y={63} width={9} height={9} fill={color} />)
      x += 24
      return
    }
    SEGMENT_PATHS.forEach((d, k) => {
      const on = SEGMENTS[Number(ch)]! & (1 << k)
      parts.push(<path key={`${i}-${k}`} d={d} transform={`translate(${x} 0)`} fill={on ? color : off} />)
    })
    x += 66
  })
  const width = Math.round((height * x) / 100)
  return (
    <svg width={width} height={height} viewBox={`0 0 ${x} 100`} style={{ transform: 'skewX(-5deg)' }}>
      {parts}
    </svg>
  )
}

function Clock({ p, rect, u }: { p: ThemeProps; rect: Rect; u: number }) {
  const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
  const date = p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : ''
  const r = inset(inside(rect, u), Math.round(12 * u))
  const color = textColor(p.options, LED)
  // Dark digits read like an LCD instead.
  const [panel, off] = isDark(color) ? ['#b7c2a3', '#a6b192'] : ['#170d0c', '#33201d']
  return (
    <div style={{ ...rectStyle(r), display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', color: INK, ...font(p.options) }}>
      {p.options.show.clock ? (
        <div style={{ display: 'flex', width: r.w, height: Math.round((p.options.show.date ? 108 : 150) * u), alignItems: 'center', justifyContent: 'center', gap: 14 * u, ...sunken(chrome(u).edge, panel) }}>
          {period ? <div style={{ fontSize: Math.round(26 * u), fontWeight: 600, color }}>{period}</div> : null}
          <Led text={time} height={Math.round(78 * u)} color={color} off={off} />
        </div>
      ) : null}
      {date ? <div style={{ fontSize: Math.round(Math.min(29 * u, r.w / estimateEm(date))), fontWeight: 600, lineHeight: 1.2 }}>{date}</div> : null}
    </div>
  )
}

const weatherIconRect = (win: Rect, u: number): Rect => {
  const r = inside(win, u)
  const side = Math.round(Math.min(124 * u, r.h * 0.9))
  return { x: r.x + Math.round(22 * u), y: r.y + Math.round((r.h - side) / 2), w: side, h: side }
}

function Weather({ p, rect, u }: { p: ThemeProps; rect: Rect; u: number }) {
  const r = inside(rect, u)
  const left = kindOf(p) ? weatherIconRect(rect, u) : null
  const x = left ? left.x + left.w + Math.round(24 * u) : r.x + Math.round(24 * u)
  const w = p.weather!
  return (
    <div style={{ ...rectStyle({ ...r, x, w: r.x + r.w - x - Math.round(12 * u) }), display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6 * u, color: INK, ...font(p.options) }}>
      <div style={{ fontSize: Math.round(56 * u), fontWeight: 700, lineHeight: 1 }}>{`${Math.round(w.temperature)}${w.unit}`}</div>
      <div style={{ fontSize: Math.round(26 * u), fontWeight: 500, lineHeight: 1.3, lineClamp: 1 } as CSSProperties}>{w.description}</div>
    </div>
  )
}

function Notes({ p, rect, u }: { p: ThemeProps; rect: Rect; u: number }) {
  const c = chrome(u)
  const r = inset(inside(rect, u), c.edge)
  const pad = Math.round(14 * u)
  const row = Math.round(74 * u)
  const events = [...p.events].sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime())
  const fits = Math.max(1, Math.floor((r.h - 2 * pad) / row))
  const shown = events.slice(0, events.length > fits ? fits - 1 : fits)
  const rest = events.length - shown.length
  return (
    <div style={{ ...rectStyle(r), display: 'flex', flexDirection: 'column', padding: pad, overflow: 'hidden', ...sunken(c.edge, '#ffffff'), color: INK, ...font(p.options) }}>
      {shown.map((e, i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', height: row, flexShrink: 0 }}>
          <div style={{ fontSize: Math.round(21 * u), color: '#5a5a5a', lineHeight: 1.3 }}>{formatEventTime(e.start, e.end, e.allDay, p.timeZone)}</div>
          <div style={{ fontSize: Math.round(26 * u), fontWeight: 500, lineHeight: 1.35, lineClamp: 1 } as CSSProperties}>{e.title}</div>
        </div>
      ))}
      {rest > 0 ? <div style={{ fontSize: Math.round(24 * u), color: '#5a5a5a' }}>{`還有 ${rest} 項`}</div> : null}
    </div>
  )
}

function Month({ p, rect, u }: { p: ThemeProps; rect: Rect; u: number }) {
  const now = zonedParts(p.now, p.timeZone)
  const c = chrome(u)
  const r = inset(inside(rect, u), c.edge)
  const first = new Date(Date.UTC(now.year, now.month - 1, 1)).getUTCDay()
  const days = new Date(Date.UTC(now.year, now.month, 0)).getUTCDate()
  const rows = Math.ceil((first + days) / 7) + 1
  const [w, h] = [(r.w - 2 * c.edge) / 7, Math.min((r.h - 2 * c.edge) / rows, 62 * u)]
  const size = Math.round(Math.min(24 * u, h * 0.62))
  const cell = (key: string, col: number, line: number, text: string, style: CSSProperties) => (
    <div key={key} style={{ position: 'absolute', left: col * w, top: line * h, width: w, height: h, display: 'flex', alignItems: 'center', justifyContent: 'center', ...style }}>
      {text}
    </div>
  )
  return (
    <div style={{ ...rectStyle(r), display: 'flex', ...sunken(c.edge, '#ffffff'), color: INK, fontSize: size, ...font(p.options) }}>
      <div style={{ position: 'relative', display: 'flex', width: 7 * w, height: rows * h }}>
        {[...'日一二三四五六'].map((d, i) => cell(d, i, 0, d, { backgroundColor: SHADE, color: '#ffffff', fontWeight: 600 }))}
        {Array.from({ length: days }, (_, i) => {
          const at = first + i
          const today = i + 1 === now.day
          return cell(String(i), at % 7, 1 + Math.floor(at / 7), String(i + 1), today ? { backgroundColor: '#0a1a7d', color: '#ffffff', fontWeight: 700 } : { color: at % 7 === 0 ? '#c01818' : INK })
        })}
      </div>
    </div>
  )
}

/** A message box in the middle of the picture window. */
function Message({ p, d }: { p: ThemeProps; d: Desktop }) {
  const n = p.notification!
  const { u } = d
  const w = Math.round(Math.min(d.photo.w * 0.86, 820 * u))
  const c = chrome(u)
  const high = n.priority === 'high'
  return (
    <div style={{ ...rectStyle(d.photo), display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: Math.round(80 * u) }}>
      <div style={{ display: 'flex', flexDirection: 'column', width: w, ...raised(c.edge), padding: c.edge, boxShadow: `${8 * u}px ${10 * u}px 0 rgba(0,0,0,0.35)`, color: INK, ...font(p.options) }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: c.title, padding: `0 ${Math.round(7 * u)}px 0 ${Math.round(14 * u)}px`, backgroundImage: high ? 'linear-gradient(90deg, #8f1010 0%, #dc5a35 100%)' : TITLE, color: '#ffffff', fontSize: Math.round(25 * u), fontWeight: 700 }}>
          <div>{high ? '重要訊息' : '訊息'}</div>
          <TitleButton u={u} sign="close" />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 26 * u, padding: `${28 * u}px ${28 * u}px ${18 * u}px` }}>
          <div style={{ display: 'flex', width: 76 * u, height: 76 * u, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 38 * u, backgroundColor: high ? '#d02a1e' : '#1c5fc0', color: '#ffffff', fontSize: 40 * u, fontWeight: 800 }}>
            {n.icon ? [...n.icon][0] : high ? '!' : 'i'}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 4 * u }}>
            <div style={{ fontSize: Math.round(34 * u), fontWeight: 700, lineHeight: 1.3 }}>{n.title}</div>
            {n.message ? <div style={{ fontSize: Math.round(28 * u), lineHeight: 1.4, lineClamp: 3 } as CSSProperties}>{n.message}</div> : null}
          </div>
          {n.image ? <img src={n.image as unknown as string} style={{ width: 120 * u, height: 120 * u, objectFit: 'cover', flexShrink: 0 }} /> : null}
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 20 * u }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 170 * u, height: 52 * u, ...raised(c.edge), fontSize: Math.round(26 * u), fontWeight: 500 }}>確定</div>
        </div>
      </div>
    </div>
  )
}

const fileName = (p: ThemeProps) =>
  [p.meta, ...(p.pairedMeta ? [p.pairedMeta] : [])].map((m) => `${(p.options.show.location && (m?.city || m?.country)) || '我的照片'}.jpg`).join('、')

function Taskbar({ p, d }: { p: ThemeProps; d: Desktop }) {
  const { u } = d
  const c = chrome(u)
  const h = d.bar.h - Math.round(14 * u)
  const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
  const label: CSSProperties = { fontSize: Math.round(25 * u), lineHeight: 1.2 }
  return (
    <div style={{ ...rectStyle(d.bar), display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `0 ${8 * u}px`, backgroundColor: FACE, borderTop: `${c.edge}px solid ${LIGHT}`, color: INK, ...font(p.options) }}>
      <div style={{ display: 'flex', gap: 12 * u }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 * u, height: h, padding: `0 ${14 * u}px`, ...raised(c.edge) }}>
          <svg width={Math.round(30 * u)} height={Math.round(30 * u)} viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="11" fill="#c98b45" />
            <circle cx="8" cy="8" r="2.2" fill="#5a3418" />
            <circle cx="15.5" cy="9.5" r="1.9" fill="#5a3418" />
            <circle cx="9" cy="15.5" r="1.9" fill="#5a3418" />
            <circle cx="16" cy="16" r="2.1" fill="#5a3418" />
          </svg>
          <div style={{ ...label, fontWeight: 800 }}>開始</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', width: 300 * u, height: h, padding: `0 ${14 * u}px`, ...sunken(c.edge, '#dedede') }}>
          <div style={{ ...label, fontWeight: 600, lineClamp: 1 } as CSSProperties}>{fileName(p)}</div>
        </div>
      </div>
      {p.options.show.clock ? <div style={{ display: 'flex', alignItems: 'center', height: h, padding: `0 ${18 * u}px`, ...sunken(c.edge, FACE), ...label, fontWeight: 500 }}>{[period, time].filter(Boolean).join(' ')}</div> : null}
    </div>
  )
}

/** The desktop of a nineties computer: the photo open in a window, small windows for the rest. */
export const desktop: Theme = {
  id: 'desktop',
  needsMatte: false,
  clockAnchors: [],
  pairsPortraits: true,
  photoFit: 'cover',
  photoRect: (size, options) => arrange(size, options, { weather: false, events: false }).picture,
  background: (p) => {
    const d = layoutOf(p)
    const { u } = d
    const c = chrome(u)
    const r = inside(d.photo, u)
    const now = zonedParts(p.now, p.timeZone)
    const text: CSSProperties = { fontSize: Math.round(23 * u), lineHeight: 1.2, color: INK }
    const taken = p.meta?.takenAt ? formatDate(p.meta.takenAt, p.timeZone, 'yyyy/M/d') : ''
    return (
      <Layer size={p.size} style={{ backgroundColor: WALLPAPER }}>
        <Window p={p} rect={d.photo} title={`${fileName(p)} - 看圖`} u={u} buttons />
        <div style={{ ...rectStyle({ ...r, h: c.menu }), display: 'flex', alignItems: 'center', gap: 30 * u, padding: `0 ${14 * u}px`, ...font(p.options), ...text }}>
          {['檔案', '編輯', '檢視', '說明'].map((m) => (
            <div key={m}>{m}</div>
          ))}
        </div>
        <div style={{ ...rectStyle(inset(d.picture, -c.edge)), ...sunken(c.edge, '#000000') }} />
        {p.photo ? <PhotoImg photo={p.photo} rect={d.picture} /> : null}
        <div style={{ ...rectStyle({ ...r, y: r.y + r.h - c.status, h: c.status }), display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24 * u, padding: `0 ${10 * u}px`, ...font(p.options), ...text }}>
          <div style={{ flexShrink: 1, minWidth: 0, lineClamp: 1 } as CSSProperties}>{p.meta?.description || '就緒'}</div>
          <div style={{ flexShrink: 0 }}>{taken}</div>
        </div>
        {d.clock ? <Window p={p} rect={d.clock} title="時鐘" u={u} /> : null}
        {d.weather ? <Window p={p} rect={d.weather} title={['天氣', p.weather?.location].filter(Boolean).join(' - ')} u={u} /> : null}
        <Window p={p} rect={d.notes} title={hasEvents(p) ? '今日行程.txt' : `${now.year}年${now.month}月`} u={u} />
      </Layer>
    )
  },
  behind: () => null,
  weatherIcon: (p) => {
    const kind = kindOf(p)
    const d = layoutOf(p)
    return kind && d.weather ? { kind, glass: false, rect: weatherIconRect(d.weather, d.u) } : null
  },
  front: (p) => {
    const d = layoutOf(p)
    return (
      <Layer size={p.size}>
        {d.clock ? <Clock p={p} rect={d.clock} u={d.u} /> : null}
        {d.weather ? <Weather p={p} rect={d.weather} u={d.u} /> : null}
        {hasEvents(p) ? <Notes p={p} rect={d.notes} u={d.u} /> : <Month p={p} rect={d.notes} u={d.u} />}
        <Taskbar p={p} d={d} />
        {p.notification ? <Message p={p} d={d} /> : null}
      </Layer>
    )
  },
}
