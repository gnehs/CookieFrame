import type { PixelSize, ThemeOptions } from '@cookieframe/shared'
import { festival, lunarDay, solarTerm } from '../almanac'
import { EmptyBackground, Layer, PhotoImg, Scrim, estimateEm, font, rectStyle, shadow, unit } from '../common'
import { clockText, photoCaption, zonedParts } from '../format'
import { notificationAt } from '../notification'
import type { Rect, Theme, ThemeProps } from '../types'

const PAPER = '#f7f1e3'
const INK = '#2a2622'
const MUTED = '#7b7166'
const RED = '#c5281c'
const GREEN = '#1f7a4d'
const NAVY = '#233a66'

const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER']
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

/** Text on the page has a fixed place to fit in, so it may shrink but not grow. */
const pageUnit = (size: PixelSize, options: ThemeOptions) => unit(size, { ...options, fontScale: Math.min(options.fontScale, 1) })

function split(size: PixelSize): { photo: Rect; board: Rect } {
  const { width: w, height: h } = size
  if (w >= h) {
    const bw = Math.round(Math.max(h * 0.52, Math.min(w * 0.38, h * 0.66)))
    return { photo: { x: 0, y: 0, w: w - bw, h }, board: { x: w - bw, y: 0, w: bw, h } }
  }
  const bh = Math.round(Math.min(h * 0.44, w * 0.8))
  return { photo: { x: 0, y: 0, w, h: h - bh }, board: { x: 0, y: h - bh, w, h: bh } }
}

/** What is left of the pages torn off so far. */
function tornEdge(w: number, h: number): string {
  const steps = 46
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const y = h * (0.35 + 0.3 * Math.sin(i * 2.4) + 0.2 * Math.sin(i * 5.3 + 1))
    return `L${((i / steps) * w).toFixed(1)} ${Math.max(h * 0.08, y).toFixed(1)}`
  })
  return `M0 0 ${points.join(' ')} L${w} 0 Z`
}

/** Takumi has no vertical writing, so each character gets a line of its own. */
function Column(props: { text: string; size: number; color: string; weight?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: Math.round(props.size * 1.2), fontSize: props.size, fontWeight: props.weight ?? 500, color: props.color, lineHeight: 1.22 }}>
      {[...props.text].map((c, i) => (
        <div key={i}>{c}</div>
      ))}
    </div>
  )
}

const COUNT = ['', '一', '兩', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四', '十五', '十六']

function occasion(p: ThemeProps) {
  const today = zonedParts(p.now, p.timeZone)
  const name = festival(today)
  const term = solarTerm(today)
  if (name) return { text: name, special: true }
  if (term.inDays === 0) return { text: term.name, special: true }
  return { text: term.inDays === 1 ? `明日${term.name}` : `${COUNT[term.inDays]}天後${term.name}`, special: false }
}

function Page({ p, rect }: { p: ThemeProps; rect: Rect }) {
  const u = pageUnit(p.size, p.options)
  const now = zonedParts(p.now, p.timeZone)
  const lunar = lunarDay(now)
  const day = now.weekday === 0 ? RED : now.weekday === 6 ? GREEN : NAVY
  const note = occasion(p)
  const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
  const weather = p.options.show.weather ? p.weather : null
  const bind = Math.round(rect.h * 0.045)
  const pad = Math.round(34 * u)
  const side = Math.round(46 * u)
  const digits = String(now.day)
  const footer = p.options.show.clock || weather !== null
  // On a tall page the number has the whole width, and the columns beside it become a line below.
  const tall = rect.h > rect.w * 1.25
  const room = rect.w - 2 * pad - (tall ? 0 : 2 * side + 24 * u)
  // Inter's figures are about 0.67em wide and 0.73em tall at this weight.
  const number = Math.round(Math.min(room / 1.32, rect.h * (footer ? 0.47 : 0.6)))
  // The word for the weather gives way when the clock leaves it no room to be read.
  const besideClock = rect.w - 2 * pad - (p.options.show.clock ? (period ? 330 : 270) * u : 0)
  const wordSize = weather?.description ? Math.round(Math.min(28 * u, besideClock / estimateEm(weather.description))) : 0
  return (
    <div
      style={{
        ...rectStyle(rect),
        display: 'flex',
        flexDirection: 'column',
        padding: `${bind + Math.round(22 * u)}px ${pad}px ${Math.round(24 * u)}px`,
        backgroundColor: PAPER,
        color: INK,
        ...font(p.options),
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: day }}>
        <div style={{ fontSize: Math.round(40 * u), fontWeight: 700, lineHeight: 1.1 }}>{now.year}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 * u }}>
          <div style={{ fontSize: Math.round(20 * u), fontWeight: 600, letterSpacing: 3 * u }}>{MONTHS[now.month - 1]}</div>
          <div style={{ fontSize: Math.round(48 * u), fontWeight: 800, lineHeight: 1.1 }}>{`${now.month}月`}</div>
        </div>
      </div>
      <div style={{ display: 'flex', flexGrow: 1, alignItems: 'center', justifyContent: tall ? 'center' : 'space-between' }}>
        {tall ? null : <Column text={`${lunar.month}${lunar.day}`} size={Math.round(38 * u)} color={INK} weight={600} />}
        <div style={{ fontSize: number, fontWeight: 900, lineHeight: 0.8, letterSpacing: -0.015 * number, color: day }}>{digits}</div>
        {tall ? null : <Column text={note.text} size={Math.round(38 * u)} color={note.special ? RED : MUTED} weight={note.special ? 700 : 500} />}
      </div>
      {tall ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 20 * u, lineHeight: 1.2 }}>
          <div style={{ fontSize: Math.round(40 * u), fontWeight: 600 }}>{`${lunar.month}${lunar.day}`}</div>
          <div style={{ fontSize: Math.round(40 * u), fontWeight: note.special ? 700 : 500, color: note.special ? RED : MUTED }}>{note.text}</div>
        </div>
      ) : null}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', height: Math.round(66 * u), padding: `0 ${Math.round(22 * u)}px`, backgroundColor: day, color: PAPER }}>
        <div style={{ fontSize: Math.round(38 * u), fontWeight: 700, letterSpacing: 8 * u }}>{`星期${WEEKDAYS[now.weekday]}`}</div>
        <div style={{ fontSize: Math.round(28 * u), fontWeight: 500 }}>{`${lunar.year}年・肖${lunar.zodiac}`}</div>
      </div>
      {footer ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 20 * u }}>
          {p.options.show.clock ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 * u }}>
              {period ? <div style={{ fontSize: Math.round(28 * u), fontWeight: 500 }}>{period}</div> : null}
              <div style={{ fontSize: Math.round(96 * u), fontWeight: 300, lineHeight: 1, letterSpacing: -2 * u }}>{time}</div>
            </div>
          ) : (
            <div />
          )}
          {weather ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 * u, marginBottom: 10 * u, color: MUTED, lineHeight: 1.2 }}>
              <div style={{ fontSize: Math.round(38 * u), fontWeight: 600 }}>{`${Math.round(weather.temperature)}${weather.unit}`}</div>
              {wordSize >= 14 * u ? <div style={{ fontSize: wordSize }}>{weather.description}</div> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** The page over the ones still to come, held by a bar at the top. */
function Pad({ p }: { p: ThemeProps }) {
  const u = pageUnit(p.size, p.options)
  const { board } = split(p.size)
  const inset = Math.round(Math.min(board.w, board.h) * 0.05)
  const stack = Math.max(3, Math.round(5 * u))
  const page: Rect = { x: board.x + inset, y: board.y + inset, w: board.w - 2 * inset, h: board.h - 2 * inset - 3 * stack }
  const bind = Math.round(page.h * 0.045)
  const rivet = Math.round(bind * 0.4)
  return (
    <>
      {['#cbbfa4', '#dcd1b9', '#e9e0cc'].map((color, i) => (
        <div key={color} style={{ ...rectStyle({ ...page, x: page.x + 3 - i, y: page.y + (3 - i) * stack }), backgroundColor: color, boxShadow: '0 2px 6px rgba(0,0,0,0.35)' }} />
      ))}
      <Page p={p} rect={page} />
      <svg width={page.w} height={bind} viewBox={`0 0 ${page.w} ${bind}`} style={{ position: 'absolute', left: page.x, top: page.y + Math.round(bind * 0.62) }}>
        <path d={tornEdge(page.w, bind)} fill="#d9cdb2" />
      </svg>
      <div style={{ ...rectStyle({ ...page, h: Math.round(bind * 0.8) }), display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `0 ${Math.round(page.w * 0.2)}px`, backgroundColor: '#3b3733' }}>
        <div style={{ width: rivet, height: rivet, borderRadius: rivet, backgroundColor: '#c9c2b6' }} />
        <div style={{ width: rivet, height: rivet, borderRadius: rivet, backgroundColor: '#c9c2b6' }} />
      </div>
    </>
  )
}

/** A tear-off wall calendar under its picture: today's date, lunar date and solar term on one page. */
export const calendar: Theme = {
  id: 'calendar',
  needsMatte: false,
  clockAnchors: [],
  pairsPortraits: true,
  photoFit: 'cover',
  photoRect: (size) => split(size).photo,
  background: (p) => (
    <Layer size={p.size}>
      {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : <EmptyBackground size={p.size} />}
      <div style={{ ...rectStyle(split(p.size).board), backgroundImage: 'linear-gradient(160deg, #96281f 0%, #6d1a16 100%)', boxShadow: '0 0 40px rgba(0,0,0,0.45)' }} />
      <Pad p={p} />
    </Layer>
  ),
  behind: () => null,
  // The page is part of the background, so what is measured here is only the text over the photo.
  front: (p) => {
    const u = pageUnit(p.size, p.options)
    const { photo } = split(p.size)
    const captions = p.options.show.location ? [p.meta, p.pairedMeta].map((meta) => photoCaption(meta, p.timeZone)) : []
    const m = Math.round(28 * u)
    const under = p.size.height - photo.y - photo.h
    const band = Math.round(110 * u)
    return (
      <Layer size={p.size}>
        {captions.some(Boolean) ? <Scrim rect={{ x: 0, y: photo.y + photo.h - band, w: photo.w, h: band }} emphasis={p.emphasis.front} from="bottom" /> : null}
        {captions.map((caption, i) =>
          caption ? (
            <div key={i} style={{ position: 'absolute', ...(i === 0 ? { left: m } : { right: p.size.width - photo.w + m }), bottom: under + m, ...font(p.options), fontSize: m, fontWeight: 500, color: '#ffffff', textShadow: shadow(p.emphasis.front, 1.5 * u) }}>
              {caption}
            </div>
          ) : null,
        )}
      </Layer>
    )
  },
  notification: (p) => {
    const u = pageUnit(p.size, p.options)
    const { photo } = split(p.size)
    return notificationAt(p, 'bottom', p.size.height - photo.y - photo.h + Math.round(28 * u) + Math.round(60 * u), photo)
  },
}
