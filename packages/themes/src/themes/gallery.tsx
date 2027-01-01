import type { PixelSize, ThemeOptions } from '@cookieframe/shared'
import { Layer, MING, PhotoImg, font, photoBox, rectStyle, unit, weatherText } from '../common'
import { clockText, formatDate } from '../format'
import { notificationAt } from '../notification'
import type { Rect, Theme, ThemeProps } from '../types'

const WALL = 'linear-gradient(180deg, #eeeae1 0%, #e2ddd2 100%)'
const MOULDING = '#1d1a17'
const MAT = '#f9f7f1'
const BEVEL = '#d6d0c3'
const CARD = '#fdfcf9'
const INK = '#2b2925'
const MUTED = '#77726a'
const RULE = '#dcd7cd'

/** The label is a card of a fixed size, so its text may shrink but grows only a little. */
const labelUnit = (size: PixelSize, options: ThemeOptions) => unit(size, { ...options, fontScale: Math.min(options.fontScale, 1.15) })

interface Hanging {
  /** Room for the photo, inside the mat. */
  photo: Rect
  /** Mat and moulding together, on each side of the photo. */
  border: number
  mat: number
  gap: number
  /** The label's width beside the work on a landscape wall, its height under it on a portrait one. */
  label: number
  landscape: boolean
}

function hanging(size: PixelSize, options: ThemeOptions): Hanging {
  const { width: w, height: h } = size
  const s = Math.min(w, h)
  const pad = Math.round(s * Math.max(0.06, options.margin * 1.2))
  const mat = Math.round(s * 0.045)
  const border = mat + Math.round(s * 0.012)
  const gap = Math.round(s * 0.04)
  const landscape = w >= h
  const label = Math.round(landscape ? Math.min(w * 0.21, s * 0.4) : s * 0.21)
  const inset = pad + border
  const photo = landscape
    ? { x: inset, y: inset, w: w - 2 * inset - gap - label, h: h - 2 * inset }
    : { x: inset, y: inset, w: w - 2 * inset, h: h - 2 * inset - gap - label }
  return { photo, border, mat, gap, label, landscape }
}

const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by })

/** The window in the mat: the photo's own shape, or all the room when there is none. */
const windowOf = (p: ThemeProps, hang: Hanging) => (p.photo && p.photoRect ? photoBox(p.photo, p.photoRect) : hang.photo)

/** What a museum label says of a work: its title, then where and when, then what it is made of. */
function tombstone(p: ThemeProps) {
  const place = p.options.show.location ? p.meta?.city || p.meta?.country || '' : ''
  const year = p.meta?.takenAt ? formatDate(p.meta.takenAt, p.timeZone, 'yyyy') : ''
  const title = p.meta?.description || place || '無題'
  const origin = p.meta?.description ? [place, year].filter(Boolean).join('，') : place && p.meta?.takenAt ? formatDate(p.meta.takenAt, p.timeZone, 'yyyy年M月d日') : year
  return { title, origin, medium: p.photo ? '數位攝影' : '' }
}

/**
 * The label in two parts laid out alike: its card belongs to the wall, under the text, so that the
 * text's contrast is measured against it.
 */
function label(p: ThemeProps, part: 'card' | 'text') {
  const hang = hanging(p.size, p.options)
  const u = labelUnit(p.size, p.options)
  const frame = grow(windowOf(p, hang), hang.border)
  const { title, origin, medium } = tombstone(p)
  const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
  const date = p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null
  const weather = weatherText(p)
  const today = p.options.show.clock || date || weather
  const small = Math.round(23 * u)
  const work = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 * u, flexShrink: 1, minWidth: 0, ...MING }}>
      <div style={{ fontSize: Math.round(31 * u), fontWeight: 700, color: INK, lineHeight: 1.3, lineClamp: 3 }}>{title}</div>
      {origin && origin !== title ? <div style={{ fontSize: small, color: INK }}>{origin}</div> : null}
      {medium ? <div style={{ fontSize: small, color: MUTED }}>{medium}</div> : null}
    </div>
  )
  const clock = today ? (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: hang.landscape ? 'flex-start' : 'flex-end', gap: 6 * u, flexShrink: 0 }}>
      {p.options.show.clock ? (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 * u, color: INK }}>
          <div style={{ fontSize: Math.round(62 * u), fontWeight: 300, lineHeight: 1, letterSpacing: -1 * u }}>{time}</div>
          {period ? <div style={{ fontSize: small }}>{period}</div> : null}
        </div>
      ) : null}
      {date ? <div style={{ fontSize: small, color: MUTED }}>{date}</div> : null}
      {weather ? <div style={{ fontSize: small, color: MUTED }}>{weather}</div> : null}
    </div>
  ) : null
  const padX = Math.round(28 * u)
  const padY = Math.round(26 * u)
  const card = {
    position: 'absolute' as const,
    display: 'flex',
    padding: `${padY}px ${padX}px`,
    ...font(p.options),
    ...(part === 'card' ? { backgroundColor: CARD, boxShadow: `0 ${2 * u}px ${7 * u}px rgba(40,30,20,0.20)` } : {}),
  }
  const inner = { display: 'flex', flexGrow: 1, opacity: part === 'card' ? 0 : 1 }
  return hang.landscape ? (
    <div style={{ ...card, left: frame.x + frame.w + hang.gap, bottom: p.size.height - frame.y - frame.h, width: hang.label }}>
      <div style={{ ...inner, flexDirection: 'column', gap: 20 * u }}>
        {work}
        {clock ? <div style={{ height: 1, backgroundColor: RULE }} /> : null}
        {clock}
      </div>
    </div>
  ) : (
    <div style={{ ...card, left: frame.x, top: frame.y + frame.h + hang.gap, width: Math.max(frame.w, Math.round(p.size.width * 0.6)) }}>
      <div style={{ ...inner, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 28 * u }}>
        {work}
        {clock}
      </div>
    </div>
  )
}

/** A gallery wall: the whole photo matted and framed, with a museum label that also tells the time. */
export const gallery: Theme = {
  id: 'gallery',
  needsMatte: false,
  clockAnchors: [],
  pairsPortraits: false,
  photoFit: 'contain',
  photoRect: (size, options) => hanging(size, options).photo,
  background: (p) => {
    const hang = hanging(p.size, p.options)
    const u = unit(p.size, { ...p.options, fontScale: 1 })
    const box = windowOf(p, hang)
    return (
      <Layer size={p.size} style={{ backgroundImage: WALL }}>
        <div style={{ ...rectStyle(grow(box, hang.border)), backgroundColor: MOULDING, boxShadow: `0 ${12 * u}px ${34 * u}px rgba(40,30,20,0.30)` }} />
        <div style={{ ...rectStyle(grow(box, hang.mat)), backgroundColor: MAT }} />
        <div style={{ ...rectStyle(grow(box, Math.max(1, Math.round(3 * u)))), backgroundColor: BEVEL }} />
        {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : <div style={{ ...rectStyle(box), backgroundColor: '#ebe7de' }} />}
        {label(p, 'card')}
      </Layer>
    )
  },
  behind: () => null,
  front: (p) => <Layer size={p.size}>{label(p, 'text')}</Layer>,
  notification: (p) => notificationAt(p, 'top', Math.round(Math.min(p.size.width, p.size.height) * 0.06)),
}
