import type { CSSProperties } from 'react'
import type { PixelSize, ThemeOptions } from '@cookieframe/shared'
import { Layer, PhotoImg, estimateEm, font, marginPx, photoBox, rectStyle, unit, weatherText } from '../common'
import { clockText, formatDate, zonedParts } from '../format'
import { notificationAt } from '../notification'
import type { Rect, Theme, ThemeProps } from '../types'

const ENVELOPE = '#efe5cf'
const RULE = '#cdbf9f'
const INK = '#3a3a44'
const POSTMARK = '#2c3f6b'
const RED = '#c8402f'
const BLUE = '#2f5597'

interface Desk {
  u: number
  /** Width of the airmail stripes. */
  border: number
  gap: number
  /** Room for the picture printed on the stamp. */
  photo: Rect
  /** White paper around the picture; the bottom one carries the print. */
  paper: number
  print: number
}

function desk(size: PixelSize, options: ThemeOptions): Desk {
  const u = unit(size, { ...options, fontScale: Math.min(options.fontScale, 1.15) })
  const s = Math.min(size.width, size.height)
  const border = Math.round(s * 0.026)
  const gap = Math.round(Math.max(s * 0.045, marginPx(size, options)))
  const paper = Math.round(s * 0.034)
  const print = Math.round(s * 0.082)
  const inset = border + gap
  const landscape = size.width >= size.height
  const w = (landscape ? size.width * 0.72 : size.width) - 2 * inset - 2 * paper
  const h = (landscape ? size.height : size.height * 0.7) - 2 * inset - paper - print
  return { u, border, gap, paper, print, photo: { x: Math.round(size.width - inset - paper - w), y: inset + paper, w: Math.round(w), h: Math.round(h) } }
}

/** The picture hangs in the top right corner, where stamps go, however much of its room it fills. */
function picture(p: ThemeProps, d: Desk): Rect {
  if (!p.photo || !p.photoRect) return d.photo
  const { w, h } = photoBox(p.photo, p.photoRect)
  const landscape = p.size.width >= p.size.height
  return { x: d.photo.x + d.photo.w - w, y: landscape ? d.photo.y + Math.round((d.photo.h - h) / 2) : d.photo.y, w, h }
}

const stampRect = (d: Desk, pic: Rect): Rect => ({ x: pic.x - d.paper, y: pic.y - d.paper, w: pic.w + 2 * d.paper, h: pic.h + d.paper + d.print })

/** Outline with half-round holes punched along every side, corners left whole. */
function perforated(w: number, h: number, pitch: number): string {
  const r = pitch * 0.3
  const side = (length: number, dx: number, dy: number) => {
    const n = Math.round(length / pitch)
    const step = length / n
    const flat = step / 2 - r
    let d = ''
    for (let i = 0; i < n; i++) d += `l${dx * flat} ${dy * flat}a${r} ${r} 0 0 0 ${dx * 2 * r} ${dy * 2 * r}l${dx * flat} ${dy * flat}`
    return d
  }
  return `M0 0${side(w, 1, 0)}${side(h, 0, 1)}${side(w, -1, 0)}${side(h, 0, -1)}Z`
}

const place = (p: ThemeProps) => (p.options.show.location ? p.meta?.city || p.meta?.country || '' : '')

/** Characters set around a circle, above its centre or below. */
function Arc(props: { text: string; centre: number; radius: number; size: number; bottom?: boolean }) {
  const chars = [...props.text]
  const em = chars.map((c) => (c === ' ' ? 0.45 : c === 'I' ? 0.42 : c < '\u3000' ? 0.82 : 1.12))
  const total = em.reduce((a, b) => a + b, 0)
  let at = -total / 2
  return (
    <>
      {chars.map((c, i) => {
        const turn = ((at + em[i]! / 2) * props.size) / props.radius
        at += em[i]!
        const angle = props.bottom ? -turn : turn
        const y = props.bottom ? Math.cos(angle) : -Math.cos(angle)
        const box = props.size * 1.6
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: props.centre + Math.sin(turn) * props.radius - box / 2,
              top: props.centre + y * props.radius - box / 2,
              width: box,
              height: box,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: props.size,
              fontWeight: 700,
              transform: `rotate(${(angle * 180) / Math.PI}deg)`,
            }}
          >
            {c}
          </div>
        )
      })}
    </>
  )
}

/** Today's postmark: the time in the middle, wavy lines running over the stamp. */
function Postmark({ p, x, y, d: size, waves, tilt }: { p: ThemeProps; x: number; y: number; d: number; waves: number; tilt: number }) {
  const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
  const r = size / 2
  const line = size * 0.014
  const small = Math.round(size * 0.075)
  const wave = size * 0.17
  const row = (k: number) => {
    let path = `M0 ${k}`
    for (let i = 0; i * wave < waves; i++) path += `q${wave / 4} ${-size * 0.045} ${wave / 2} 0t${wave / 2} 0`
    return path
  }
  const centre = { position: 'absolute', left: 0, width: size, display: 'flex', justifyContent: 'center' } as const
  return (
    <div style={{ position: 'absolute', left: x - r, top: y - r, width: size, height: size, display: 'flex', transform: `rotate(${tilt}deg)`, color: POSTMARK, ...font(p.options) }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: 'absolute', left: 0, top: 0 }}>
        <circle cx={r} cy={r} r={r - line} fill="none" stroke={POSTMARK} strokeWidth={line * 1.5} />
        <circle cx={r} cy={r} r={r * 0.7} fill="none" stroke={POSTMARK} strokeWidth={line * 0.8} />
      </svg>
      <svg width={waves} height={size * 0.6} viewBox={`0 0 ${waves} ${size * 0.6}`} style={{ position: 'absolute', left: size * 0.985, top: size * 0.2 }}>
        {[0.1, 0.23, 0.36, 0.49].map((k) => (
          <path key={k} d={row(k * size)} fill="none" stroke={POSTMARK} strokeWidth={line} />
        ))}
      </svg>
      <Arc text={place(p) || '餅餅相框'} centre={r} radius={r * 0.835} size={size * 0.085} />
      <Arc text="COOKIE POST" centre={r} radius={r * 0.835} size={size * 0.062} bottom />
      {p.options.show.date ? <div style={{ ...centre, top: size * 0.235, fontSize: small, fontWeight: 600 }}>{formatDate(p.now, p.timeZone, 'yyyy.MM.dd')}</div> : null}
      {p.options.show.clock ? (
        <div style={{ ...centre, top: size * 0.36, height: size * 0.28, alignItems: 'center', fontSize: Math.round(size * 0.235), fontWeight: 800, lineHeight: 1, letterSpacing: -size * 0.006 }}>{time}</div>
      ) : null}
      <div style={{ ...centre, top: size * 0.665, fontSize: small, fontWeight: 600 }}>{p.options.show.clock && period ? period : p.options.show.date ? formatDate(p.now, p.timeZone, 'EEE') : ''}</div>
    </div>
  )
}

const LINE = 66
const LABEL = 88

/** Places the postmark and the address lines on the part of the envelope the stamp leaves free. */
function envelope(p: ThemeProps, d: Desk, s: Rect, lines: number) {
  const { u } = d
  const inset = d.border + d.gap
  const bottom = p.size.height - inset
  const written = lines * LINE * u
  const space = 30 * u
  if (p.size.width >= p.size.height) {
    const w = s.x - inset - space
    const top = inset + LABEL * u
    const mark = Math.round(Math.min(w * 0.98, 520 * u, bottom - written - top - space))
    return { mark, x: inset + w - mark / 2, y: (top + bottom - written) / 2, label: { x: inset, y: inset }, address: { x: inset, w: Math.min(w, 560 * u) } }
  }
  const w = p.size.width - 2 * inset
  const top = s.y + s.h
  // With a low stamp the postmark can be large, with the address below it instead of beside it.
  const roomy = bottom - top - written - 2 * space > w * 0.5
  const mark = Math.round(roomy ? Math.min(w * 0.62, bottom - top - written - 2 * space) : Math.min((bottom - top) * 0.86, w * 0.44))
  const x = inset + mark / 2
  if (roomy) return { mark, x, y: (top + bottom - written) / 2, label: { x: inset, y: bottom - LABEL * u }, address: { x: inset + w * 0.36, w: w * 0.64 } }
  return { mark, x, y: Math.min(top + mark * 0.56, bottom - mark / 2), label: null, address: { x: inset + mark + 50 * u, w: w - mark - 50 * u } }
}

/** The photo as a stamp on an airmail envelope, cancelled this very minute. */
export const stamp: Theme = {
  id: 'stamp',
  needsMatte: false,
  clockAnchors: [],
  pairsPortraits: false,
  photoFit: 'contain',
  photoRect: (size, options) => desk(size, options).photo,
  background: (p) => {
    const d = desk(p.size, p.options)
    const pic = picture(p, d)
    const s = stampRect(d, pic)
    const outline = perforated(s.w, s.h, 27 * (Math.min(p.size.width, p.size.height) / 1000))
    const stripe = d.border * 1.5
    const sheet = { x: d.border, y: d.border, w: p.size.width - 2 * d.border, h: p.size.height - 2 * d.border }
    const drop = Math.max(2, Math.round(d.paper * 0.14))
    return (
      <Layer
        size={p.size}
        style={{ backgroundImage: `repeating-linear-gradient(115deg, ${RED} 0px, ${RED} ${stripe}px, #f7f1e3 ${stripe}px, #f7f1e3 ${2 * stripe}px, ${BLUE} ${2 * stripe}px, ${BLUE} ${3 * stripe}px, #f7f1e3 ${3 * stripe}px, #f7f1e3 ${4 * stripe}px)` }}
      >
        <div style={{ ...rectStyle(sheet), backgroundColor: ENVELOPE, backgroundImage: 'linear-gradient(150deg, #f4ecd9 0%, #e8dcc2 100%)' }} />
        {[3, 2, 1].map((k) => (
          <svg key={k} width={s.w} height={s.h} viewBox={`0 0 ${s.w} ${s.h}`} style={{ position: 'absolute', left: s.x + (k * drop) / 3, top: s.y + k * drop }}>
            <path d={outline} fill="rgba(70,50,20,0.13)" />
          </svg>
        ))}
        <svg width={s.w} height={s.h} viewBox={`0 0 ${s.w} ${s.h}`} style={{ position: 'absolute', left: s.x, top: s.y }}>
          <path d={outline} fill="#fffdf8" />
        </svg>
        {p.photo ? <PhotoImg photo={p.photo} rect={pic} /> : <div style={{ ...rectStyle(pic), backgroundImage: 'linear-gradient(160deg, #7f9bb8 0%, #41597a 100%)' }} />}
      </Layer>
    )
  },
  behind: () => null,
  front: (p) => {
    const d = desk(p.size, p.options)
    const { u } = d
    const pic = picture(p, d)
    const s = stampRect(d, pic)
    const landscape = p.size.width >= p.size.height
    const inset = d.border + d.gap
    const issued = String(zonedParts(p.meta?.takenAt ?? p.now, p.timeZone).year)
    const title = p.meta?.description || place(p) || '餅餅相框'
    const printSize = Math.round(Math.max(d.print * 0.26, Math.min(d.print * 0.36, (pic.w * 0.72) / estimateEm(title))))

    const lines = [p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null, weatherText(p), p.options.show.location && p.meta?.takenAt ? `攝於 ${formatDate(p.meta.takenAt, p.timeZone, 'yyyy年M月d日')}` : null].filter((l) => l !== null)
    const g = envelope(p, d, s, lines.length)
    const lineSize = Math.round(Math.min(34 * u, ...lines.map((l) => g.address.w / estimateEm(l))))
    // The lines cross the edge of the stamp but stop short of whoever is in the picture.
    const faces = p.meta?.faces ?? []
    const clear = faces.length ? Math.max(0.04, Math.min(0.25, ...faces.map(({ box }) => box.x - box.w * 0.45))) : 0.16
    const end = landscape ? pic.x + pic.w * clear : p.size.width - d.border - d.gap
    const waves = Math.min(g.mark * 0.9, end - g.x - g.mark / 2)
    return (
      <Layer size={p.size}>
        <div style={{ position: 'absolute', left: pic.x, top: pic.y + pic.h, width: pic.w, height: d.print, display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: INK, ...font(p.options) }}>
          <div style={{ maxWidth: Math.round(pic.w * 0.76), fontSize: printSize, fontWeight: 600, lineHeight: 1.3, lineClamp: 1 } as CSSProperties}>{title}</div>
          <div style={{ fontSize: Math.round(d.print * 0.52), fontWeight: 800, color: RED, letterSpacing: -u }}>{issued}</div>
        </div>
        {g.label ? (
          <div style={{ position: 'absolute', left: g.label.x, top: g.label.y, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: `${10 * u}px ${20 * u}px`, backgroundColor: BLUE, color: '#ffffff', ...font(p.options) }}>
            <div style={{ fontSize: Math.round(32 * u), fontWeight: 700, letterSpacing: 10 * u, marginRight: -10 * u }}>航空</div>
            <div style={{ fontSize: Math.round(17 * u), fontWeight: 600, letterSpacing: 2 * u }}>PAR AVION</div>
          </div>
        ) : null}
        {p.options.show.clock || p.options.show.date ? <Postmark p={p} x={g.x} y={g.y} d={g.mark} tilt={landscape ? -9 : -16} waves={Math.round(waves)} /> : null}
        <div style={{ position: 'absolute', left: g.address.x, bottom: d.border + d.gap, width: g.address.w, display: 'flex', flexDirection: 'column', color: INK, ...font(p.options) }}>
          {lines.map((l, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'flex-end', height: Math.round(LINE * u), paddingBottom: 10 * u, borderBottom: `${Math.max(1, Math.round(1.5 * u))}px solid ${RULE}`, fontSize: lineSize, fontWeight: 500, lineHeight: 1.2 }}>
              {l}
            </div>
          ))}
        </div>
      </Layer>
    )
  },
  notification: (p) => {
    const d = desk(p.size, p.options)
    const pic = picture(p, d)
    return notificationAt(p, 'bottom', p.size.height - pic.y - pic.h + Math.round(24 * d.u), pic)
  },
}
