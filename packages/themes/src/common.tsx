import type { CSSProperties, ReactNode } from 'react'
import type { ActiveNotification, PixelSize, ThemeOptions } from '@cookieframe/shared'
import type { Emphasis, Rect, RgbaImage, ThemeProps } from './types'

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

export interface NotificationStyle {
  dark: boolean
}

/** Lock-screen style card. Width and position are the caller's. */
export function NotificationCard(props: {
  n: ActiveNotification
  u: number
  options: ThemeOptions
  style: CSSProperties
  dim?: boolean
}) {
  const { n, u, options } = props
  const high = n.priority === 'high'
  const bg = props.dim ? 'rgba(20,16,12,0.92)' : 'rgba(18,20,24,0.78)'
  const fg = props.dim ? '#8f7a63' : '#ffffff'
  const sub = props.dim ? '#6b5a49' : '#d4d7dd'
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 22 * u,
        padding: `${24 * u}px ${30 * u}px`,
        borderRadius: 30 * u,
        backgroundColor: bg,
        border: high ? `${Math.max(2, 3 * u)}px solid #ff6b5a` : `${Math.max(1, u)}px solid rgba(255,255,255,0.14)`,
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
            backgroundColor: high ? '#ff6b5a' : '#3a3f4a',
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

/** Centred notification at a distance from the bottom or top edge, shared by the photo themes. */
export function EdgeNotification(props: { p: ThemeProps; dim?: boolean } & ({ bottom: number } | { top: number })) {
  const { p } = props
  if (!p.notification) return null
  const u = unit(p.size, p.options)
  const landscape = p.size.width >= p.size.height
  const width = landscape ? Math.min(p.size.width * 0.46, 1100 * u) : p.size.width * 0.88
  return (
    <div
      style={{
        position: 'absolute',
        left: Math.round((p.size.width - width) / 2),
        ...('top' in props ? { top: props.top } : { bottom: props.bottom }),
        width,
        display: 'flex',
      }}
    >
      <NotificationCard n={p.notification} u={u} options={p.options} style={{ width }} dim={props.dim} />
    </div>
  )
}

export function weatherText(p: ThemeProps): string | null {
  if (!p.options.show.weather || !p.weather) return null
  const w = p.weather
  return `${Math.round(w.temperature)}${w.unit}${w.description ? ` ${w.description}` : ''}`
}
