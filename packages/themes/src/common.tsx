import type { CSSProperties, ReactNode } from 'react'
import type { ActiveNotification, PixelSize, ThemeOptions } from '@cookieframe/shared'
import type { Emphasis, Rect, RgbaImage, ThemeProps, WeatherIcon, WeatherKind } from './types'

/** Type unit: 1/1000 of the canvas short side, times the user's font scale. */
export function unit(size: PixelSize, options: ThemeOptions): number {
  return (Math.min(size.width, size.height) / 1000) * options.fontScale
}

export function marginPx(size: PixelSize, options: ThemeOptions): number {
  return Math.round(options.margin * Math.min(size.width, size.height))
}

export function fullRect(size: PixelSize): Rect {
  return { x: 0, y: 0, w: size.width, h: size.height }
}

export function rectStyle(r: Rect): CSSProperties {
  return { position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h }
}

export function textColor(options: ThemeOptions, auto = '#ffffff'): string {
  return options.color.startsWith('#') ? options.color : auto
}

/** Whether a `#rrggbb` colour needs something light behind it. */
export function isDark(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
  return r * 0.299 + g * 0.587 + b * 0.114 < 110
}

/** Inter for Latin and digits; `fontFamily` picks the Chinese face behind it. */
export function font(options: ThemeOptions): CSSProperties {
  return { fontFamily: `Inter, ${options.fontFamily}, Noto Sans TC` }
}

const SHADOWS: Record<Emphasis, (u: number) => string> = {
  none: (u) => `0 ${u}px ${3 * u}px rgba(0,0,0,0.30)`,
  soft: (u) => `0 ${u}px ${8 * u}px rgba(0,0,0,0.50)`,
  strong: (u) => `0 0 ${2 * u}px rgba(0,0,0,0.45), 0 ${u}px ${12 * u}px rgba(0,0,0,0.75)`,
}

/** Text shadow that grows with emphasis; `u` is roughly the blur unit in px. */
export function shadow(emphasis: Emphasis, u: number): string {
  return SHADOWS[emphasis](Math.max(1, Math.round(u)))
}

const SCRIM_ALPHA: Record<Emphasis, number> = { none: 0, soft: 0.3, strong: 0.6 }

/** Gradient band that darkens the photo behind text when contrast is short. */
export function Scrim(props: { rect: Rect; emphasis: Emphasis; from: 'top' | 'bottom' | 'left' | 'right' }) {
  const a = SCRIM_ALPHA[props.emphasis]
  if (a === 0) return null
  const dir = { top: 'to bottom', bottom: 'to top', left: 'to right', right: 'to left' }[props.from]
  return (
    <div
      style={{
        ...rectStyle(props.rect),
        backgroundImage: `linear-gradient(${dir}, rgba(0,0,0,${a}) 0%, rgba(0,0,0,${a * 0.6}) 45%, rgba(0,0,0,0) 100%)`,
      }}
    />
  )
}

/** Transparent full-canvas container for one layer. */
export function Layer(props: { size: PixelSize; children?: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        display: 'flex',
        position: 'relative',
        width: props.size.width,
        height: props.size.height,
        ...props.style,
      }}
    >
      {props.children}
    </div>
  )
}

/** Photo centred inside `rect` (it is already scaled; smaller than rect in contain mode). */
export function PhotoImg(props: { photo: RgbaImage; rect: Rect; style?: CSSProperties }) {
  const { photo, rect } = props
  const x = rect.x + Math.round((rect.w - photo.width) / 2)
  const y = rect.y + Math.round((rect.h - photo.height) / 2)
  return (
    <img
      src={photo as unknown as string}
      width={photo.width}
      height={photo.height}
      style={{ position: 'absolute', left: x, top: y, width: photo.width, height: photo.height, ...props.style }}
    />
  )
}

export function photoBox(photo: RgbaImage, rect: Rect): Rect {
  return {
    x: rect.x + Math.round((rect.w - photo.width) / 2),
    y: rect.y + Math.round((rect.h - photo.height) / 2),
    w: photo.width,
    h: photo.height,
  }
}

/** Fallback when there is no photo: a quiet dark gradient. */
export function EmptyBackground(props: { size: PixelSize }) {
  return (
    <div
      style={{
        ...rectStyle(fullRect(props.size)),
        backgroundImage: 'linear-gradient(160deg, #1d2433 0%, #0d1016 100%)',
      }}
    />
  )
}

/** Estimated advance width in em: CJK and full-width forms are 1em, the rest about 0.6em. */
export function estimateEm(text: string): number {
  let em = 0
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0
    em += c >= 0x2e80 || (c >= 0xff00 && c <= 0xffef) ? 1 : 0.6
  }
  return em
}

/**
 * Smoked glass: the photo shows through blurred. It is darkened enough for white text over snow, and
 * lifted by a little white so the card still stands out from a night photo.
 */
function glassCard(u: number): CSSProperties {
  return {
    backdropFilter: `blur(${18 * u}px) saturate(1.6) brightness(0.48)`,
    backgroundColor: 'rgba(24,26,32,0.34)',
    backgroundImage: 'linear-gradient(160deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.05) 100%)',
    boxShadow: `inset 0 ${1.5 * u}px ${1.5 * u}px rgba(255,255,255,0.35), inset 0 ${-1.5 * u}px ${1.5 * u}px rgba(255,255,255,0.16), 0 ${8 * u}px ${32 * u}px rgba(0,0,0,0.22)`,
  }
}

/** Lock-screen style card, in glass unless `dim`. Width and position are the caller's. */
export function NotificationCard(props: {
  n: ActiveNotification
  u: number
  options: ThemeOptions
  style: CSSProperties
  dim?: boolean
}) {
  const { n, u, options } = props
  const high = n.priority === 'high'
  const fg = props.dim ? '#8f7a63' : '#ffffff'
  const sub = props.dim ? '#6b5a49' : '#f1f2f5'
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 22 * u,
        padding: `${24 * u}px ${30 * u}px`,
        borderRadius: 42 * u,
        ...(props.dim ? { backgroundColor: 'rgba(20,16,12,0.92)' } : glassCard(u)),
        border: high ? `${Math.max(2, 3 * u)}px solid #ff6b5a` : `${Math.max(1, u)}px solid rgba(255,255,255,${props.dim ? 0.14 : 0.2})`,
        ...font(options),
        ...props.style,
      }}
    >
      {n.icon ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 76 * u,
            height: 76 * u,
            borderRadius: 18 * u,
            backgroundColor: high ? '#ff6b5a' : props.dim ? '#3a3f4a' : 'rgba(255,255,255,0.2)',
            color: '#ffffff',
            fontSize: 34 * u,
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          {[...n.icon].slice(0, 2).join('')}
        </div>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 6 * u }}>
        <div style={{ fontSize: 36 * u, fontWeight: 700, color: fg, lineHeight: 1.3 }}>{n.title}</div>
        {n.message ? (
          <div style={{ fontSize: 30 * u, fontWeight: 400, color: sub, lineHeight: 1.4, lineClamp: 3 } as CSSProperties}>
            {n.message}
          </div>
        ) : null}
      </div>
      {n.image ? (
        <img
          src={n.image as unknown as string}
          style={{ width: 120 * u, height: 120 * u, borderRadius: 16 * u, objectFit: 'cover', flexShrink: 0 }}
        />
      ) : null}
    </div>
  )
}

/**
 * Centred notification at a distance from the bottom or top edge, shared by the photo themes. `within`
 * keeps it over one part of the canvas; the distance is still from the canvas edge.
 */
export function EdgeNotification(props: { p: ThemeProps; dim?: boolean; within?: Rect } & ({ bottom: number } | { top: number })) {
  const { p } = props
  if (!p.notification) return null
  const u = unit(p.size, p.options)
  const landscape = p.size.width >= p.size.height
  const area = props.within ?? fullRect(p.size)
  const width = landscape ? Math.min(area.w * (props.within ? 0.88 : 0.46), 1100 * u) : area.w * 0.88
  return (
    <div
      style={{
        position: 'absolute',
        left: Math.round(area.x + (area.w - width) / 2),
        ...('top' in props ? { top: props.top } : { bottom: props.bottom }),
        width,
        display: 'flex',
      }}
    >
      <NotificationCard n={p.notification} u={u} options={p.options} style={{ width }} dim={props.dim} />
    </div>
  )
}

/** OpenWeatherMap icon ids, without their day or night letter. */
const KINDS: Record<string, [day: WeatherKind, night: WeatherKind]> = {
  '01': ['clear-day', 'clear-night'],
  '02': ['fair-day', 'fair-night'],
  '03': ['partly-day', 'partly-night'],
  '04': ['overcast', 'overcast'],
  '09': ['drizzle', 'drizzle'],
  '10': ['rain', 'rain'],
  '11': ['thunder', 'thunder'],
  '13': ['snow', 'snow'],
  '50': ['fog', 'fog'],
}

/** OpenWeatherMap joins the ids of several conditions with commas, the main one first. */
export function weatherKind(icon: string): WeatherKind | null {
  return KINDS[icon.slice(0, 2)]?.[icon[2] === 'n' ? 1 : 0] ?? null
}

const WEATHER = { icon: 132, gap: 20, first: 44, second: 28, lead: 1.2, between: 8 } as const

export interface WeatherCorner {
  icon: WeatherIcon
  /** How far the block reaches from the edge of the canvas. */
  reach: number
  /** Distance of the words from that edge. */
  inset: number
}

/**
 * The weather in the right-hand corner at `edge`: a symbol with the temperature and a word beside it.
 * `left` is about how wide the text in the other corner is; the weather moves clear of it, and of a
 * caption `below` it. Null when there is none to show or no symbol for it; the weather is then `weatherText`.
 */
export function weatherCorner(p: ThemeProps, edge: 'top' | 'bottom', o: { left: number; below: boolean }): WeatherCorner | null {
  const kind = p.options.show.weather && p.weather ? weatherKind(p.weather.icon) : null
  if (!kind) return null
  const u = unit(p.size, p.options)
  const m = marginPx(p.size, p.options)
  const W = WEATHER
  const words = (W.first * W.lead + W.between + W.second * W.lead) * u
  const width = (W.icon + W.gap + Math.max(estimateEm(degrees(p)) * W.first, estimateEm(p.weather!.description) * W.second)) * u
  const crowded = o.left + width + W.second * u > p.size.width - 2 * m
  const inset = m + Math.round(crowded ? words + 40 * u : o.below ? 72 * u : 0)
  const side = Math.round(W.icon * u)
  const near = Math.round(inset + (words - side) / 2)
  return {
    icon: { kind, glass: p.options.weatherStyle === 'glass' && p.photo !== null, rect: { x: p.size.width - m - side, y: edge === 'top' ? near : p.size.height - near - side, w: side, h: side } },
    inset,
    reach: near + side,
  }
}

const degrees = (p: ThemeProps) => `${Math.round(p.weather!.temperature)}${p.weather!.unit}`

/** The words of `weatherCorner`; the pipeline draws its symbol. */
export function WeatherWords({ p, corner, edge, style }: { p: ThemeProps; corner: WeatherCorner; edge: 'top' | 'bottom'; style: CSSProperties }) {
  const u = unit(p.size, p.options)
  const W = WEATHER
  const { description } = p.weather!
  return (
    <div
      style={{
        position: 'absolute',
        right: p.size.width - corner.icon.rect.x + Math.round(W.gap * u),
        [edge]: corner.inset,
        height: Math.round((W.first * W.lead + W.between + W.second * W.lead) * u),
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'flex-end',
        gap: W.between * u,
        ...style,
        lineHeight: W.lead,
      }}
    >
      <div style={{ fontSize: Math.round(W.first * u), fontWeight: 600 }}>{degrees(p)}</div>
      {description ? <div style={{ fontSize: Math.round(W.second * u), fontWeight: 500 }}>{description}</div> : null}
    </div>
  )
}

export function weatherText(p: ThemeProps): string | null {
  if (!p.options.show.weather || !p.weather) return null
  return [degrees(p), p.weather.description].filter(Boolean).join(' ')
}
