import type { PixelSize, ThemeOptions } from '@cookieframe/shared'
import { currentTerm, doubleHour, festival, lunarDay, solarTerm } from '../almanac'
import { Column, Layer, PhotoImg, font, rectStyle, unit, weatherText } from '../common'
import { clockText, formatDate, photoCaption, zonedParts } from '../format'
import type { Rect, Theme, ThemeProps } from '../types'

const PAPER = 'linear-gradient(170deg, #f5f0e4 0%, #ece5d5 100%)'
const SHEET = '#f3eee2'
const INK = '#26221d'
const MUTED = '#857b6c'
const RULE = '#cdc4b2'
const SEAL = '#b3261e'

const COUNT = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四', '十五', '十六']

/** The columns have a fixed height to fit in, so the text may shrink but grows only a little. */
const pageUnit = (size: PixelSize, options: ThemeOptions) => unit(size, { ...options, fontScale: Math.min(options.fontScale, 1.1) })

function split(size: PixelSize, options: ThemeOptions): { photo: Rect; page: Rect } {
  const { width: w, height: h } = size
  const pad = Math.round(Math.min(w, h) * Math.max(0.055, options.margin))
  if (w >= h) {
    const pw = Math.round(w * 0.6) - pad
    return { photo: { x: pad, y: pad, w: pw, h: h - 2 * pad }, page: { x: 2 * pad + pw, y: pad, w: w - pw - 3 * pad, h: h - 2 * pad } }
  }
  const ph = Math.round(h * 0.54) - pad
  return { photo: { x: pad, y: pad, w: w - 2 * pad, h: ph }, page: { x: pad, y: 2 * pad + ph, w: w - 2 * pad, h: h - ph - 3 * pad } }
}

/** What the day is called, and how far off the next turn of the year is. */
function reading(p: ThemeProps) {
  const today = zonedParts(p.now, p.timeZone)
  const next = solarTerm(today)
  const lunar = lunarDay(today)
  const ahead = next.inDays === 0 ? '' : next.inDays === 1 ? `明日${next.name}` : `距${next.name}${COUNT[next.inDays]}日`
  return { term: currentTerm(today), feast: festival(today), ahead, lunar, hour: doubleHour(today.hour, today.minute) }
}

/** A seal cut in relief: four characters read down, from the right. */
function Seal({ text, size }: { text: string; size: number }) {
  const column = (chars: string) => (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      {[...chars].map((c, i) => (
        <div key={i}>{c}</div>
      ))}
    </div>
  )
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row-reverse',
        alignItems: 'center',
        justifyContent: 'center',
        gap: size * 0.04,
        width: size,
        height: size,
        borderRadius: size * 0.1,
        backgroundColor: SEAL,
        color: SHEET,
        fontSize: Math.round(size * 0.36),
        fontWeight: 900,
        lineHeight: 1.12,
      }}
    >
      {column(text.slice(0, 2))}
      {column(text.slice(2))}
    </div>
  )
}

/**
 * A page of an almanac of the seasons: the solar term, the double-hour and the lunar date written down
 * the page from the right, sealed with the year, beside the photo mounted like a leaf of an album.
 */
export const seasons: Theme = {
  id: 'seasons',
  needsMatte: false,
  clockAnchors: [],
  pairsPortraits: false,
  photoFit: 'cover',
  photoRect: (size, options) => split(size, options).photo,
  background: (p) => {
    const { photo } = split(p.size, p.options)
    const u = unit(p.size, { ...p.options, fontScale: 1 })
    const line = Math.max(1, Math.round(2 * u))
    const mount = Math.round(10 * u)
    return (
      <Layer size={p.size} style={{ backgroundImage: PAPER }}>
        <div style={{ ...rectStyle({ x: photo.x - mount, y: photo.y - mount, w: photo.w + 2 * mount, h: photo.h + 2 * mount }), border: `${line}px solid ${RULE}` }} />
        {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : <div style={{ ...rectStyle(photo), backgroundColor: '#e6dfcf' }} />}
      </Layer>
    )
  },
  behind: () => null,
  front: (p) => {
    const { page } = split(p.size, p.options)
    const u = pageUnit(p.size, p.options)
    const r = reading(p)
    const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
    const date = p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null
    const weather = weatherText(p)
    const caption = p.options.show.location ? photoCaption(p.meta, p.timeZone) : ''
    const small = Math.round(26 * u)
    return (
      <Layer size={p.size}>
        <div style={{ ...rectStyle(page), display: 'flex', flexDirection: 'column', justifyContent: 'space-between', ...font(p.options), color: INK }}>
          <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'flex-start', gap: 30 * u }}>
            <Column text={r.feast ?? r.term} size={Math.round((r.feast && r.feast.length > 2 ? 150 : 200) * u)} color={INK} weight={800} />
            {p.options.show.clock ? <Column text={r.hour} size={Math.round(84 * u)} color={INK} weight={400} /> : null}
            <div style={{ width: Math.max(1, Math.round(2 * u)), alignSelf: 'stretch', backgroundColor: RULE }} />
            <Column text={`${r.lunar.year}年${r.lunar.month}${r.lunar.day}`} size={Math.round(40 * u)} color={INK} weight={500} />
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 * u }}>
              <Column text={r.feast ? r.term : r.ahead || r.term} size={Math.round(34 * u)} color={MUTED} weight={400} />
              <Seal text={`${r.lunar.year}${r.lunar.zodiac}年`} size={Math.round(96 * u)} />
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 * u, borderTop: `${Math.max(1, Math.round(2 * u))}px solid ${RULE}`, paddingTop: 18 * u }}>
            {p.options.show.clock ? (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 * u }}>
                {period ? <div style={{ fontSize: small, flexShrink: 0 }}>{period}</div> : null}
                <div style={{ fontSize: Math.round(76 * u), fontWeight: 300, lineHeight: 1, letterSpacing: -1 * u }}>{time}</div>
              </div>
            ) : null}
            {date || weather ? <div style={{ fontSize: small, color: INK }}>{[date, weather].filter(Boolean).join('　')}</div> : null}
            {caption ? <div style={{ fontSize: Math.round(22 * u), color: MUTED }}>{caption}</div> : null}
          </div>
        </div>
      </Layer>
    )
  },
  notification: (p) => {
    const { photo } = split(p.size, p.options)
    const gap = Math.round(32 * unit(p.size, p.options))
    return { x: photo.x + gap, w: photo.w - 2 * gap, edge: 'top', offset: photo.y + gap }
  },
}
