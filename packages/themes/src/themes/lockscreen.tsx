import type { CSSProperties } from 'react'
import {
  EmptyBackground,
  Layer,
  PhotoImg,
  Scrim,
  WeatherWords,
  estimateEm,
  font,
  fullRect,
  marginPx,
  shadow,
  textColor,
  unit,
  weatherCorner,
  weatherText,
} from '../common'
import { clockText, formatDate, photoCaption } from '../format'
import { notificationAt } from '../notification'
import type { Emphasis, Theme, ThemeProps } from '../types'

function maxEmphasis(a: Emphasis, b: Emphasis): Emphasis {
  const order: Emphasis[] = ['none', 'soft', 'strong']
  return order[Math.max(order.indexOf(a), order.indexOf(b))] ?? 'none'
}

function geometry(p: ThemeProps) {
  const u = unit(p.size, p.options)
  const m = marginPx(p.size, p.options)
  const landscape = p.size.width >= p.size.height
  const dateSize = Math.round(46 * u)
  const clockSize = Math.round((landscape ? 300 : 310) * u)
  /** Distances from `edge`: date first, then the clock. Caption and notification take the other edge. */
  const dateInset = m + Math.round(8 * u)
  const clockInset = dateInset + Math.round(dateSize * 1.35) - Math.round(clockSize * 0.08)
  const [edge, side] = p.clockAnchor.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right']
  const align: CSSProperties =
    side === 'left'
      ? { left: m, alignItems: 'flex-start' }
      : side === 'right'
        ? { right: m, alignItems: 'flex-end' }
        : { left: 0, width: p.size.width, alignItems: 'center' }
  const farEdge: 'top' | 'bottom' = edge === 'top' ? 'bottom' : 'top'
  return { u, m, dateSize, clockSize, dateInset, clockInset, edge, farEdge, side, align }
}

/** Captions of the photos, and the weather across from the clock when it has a symbol. */
function farCorners(p: ThemeProps) {
  const g = geometry(p)
  const captions = p.options.show.location ? [p.meta, p.pairedMeta].map((meta) => photoCaption(meta, p.timeZone)) : []
  return { captions, weather: weatherCorner(p, g.farEdge, { left: estimateEm(captions[0] ?? '') * 28 * g.u, below: !!captions[1] }) }
}

/** Clear glass needs a photo behind it to be seen at all. */
function isGlass(p: ThemeProps): boolean {
  return p.options.clockStyle === 'glass' && p.options.show.clock && p.photo !== null
}

function Clock({ p, textShadow }: { p: ThemeProps; textShadow?: string }) {
  const g = geometry(p)
  return (
    <div style={{ position: 'absolute', [g.edge]: g.clockInset, display: 'flex', flexDirection: 'column', ...g.align }}>
      <div
        style={{
          ...font(p.options),
          fontSize: g.clockSize,
          fontWeight: 600,
          lineHeight: 1,
          letterSpacing: -0.02 * g.clockSize,
          color: textColor(p.options),
          textShadow,
        }}
      >
        {clockText(p.now, p.timeZone, p.options.hour12).time}
      </div>
    </div>
  )
}

export const lockscreen: Theme = {
  id: 'lockscreen',
  needsMatte: true,
  clockAnchors: ['top-center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
  pairsPortraits: true,
  photoFit: 'cover',
  photoRect: (size) => fullRect(size),
  background: (p) => (
    <Layer size={p.size}>
      {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : <EmptyBackground size={p.size} />}
    </Layer>
  ),
  behind: (p) => {
    if (!p.options.show.clock) return null
    const g = geometry(p)
    const emphasis = maxEmphasis(p.emphasis.behind, p.emphasis.front)
    const scrim = g.clockInset + Math.round(g.clockSize * 1.25)
    return (
      <Layer size={p.size}>
        <Scrim
          rect={{ x: 0, y: g.edge === 'top' ? 0 : p.size.height - scrim, w: p.size.width, h: scrim }}
          emphasis={emphasis}
          from={g.edge}
        />
        {isGlass(p) ? null : <Clock p={p} textShadow={shadow(p.emphasis.behind, 2 * g.u)} />}
      </Layer>
    )
  },
  glassClock: (p) => {
    if (!isGlass(p)) return null
    const g = geometry(p)
    const digitWidth = Math.round(g.clockSize * 0.5)
    const inset = g.dateInset + Math.round(g.dateSize * 1.65)
    return {
      text: clockText(p.now, p.timeZone, p.options.hour12).time,
      rect: { x: g.m, y: g.edge === 'top' ? inset : 0, w: p.size.width - 2 * g.m, h: p.size.height - inset },
      align: g.side,
      edge: g.edge,
      digitWidth,
      height: { min: Math.round(digitWidth * 1.6), max: Math.round(Math.min(digitWidth * 4.6, p.size.height * 0.5)) },
      color: textColor(p.options),
    }
  },
  weatherIcon: (p) => farCorners(p).weather?.icon ?? null,
  front: (p) => {
    const g = geometry(p)
    const { captions, weather } = farCorners(p)
    const { period } = clockText(p.now, p.timeZone, p.options.hour12)
    const top = [
      p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null,
      period,
      weather ? null : weatherText(p),
    ]
      .filter(Boolean)
      .join('  ')
    const fg = textColor(p.options)
    return (
      <Layer size={p.size}>
        {top ? (
          <div style={{ position: 'absolute', [g.edge]: g.dateInset, display: 'flex', flexDirection: 'column', ...g.align }}>
            <div
              style={{
                ...font(p.options),
                fontSize: g.dateSize,
                fontWeight: 500,
                lineHeight: 1.2,
                color: fg,
                textShadow: shadow(p.emphasis.front, 1.5 * g.u),
              }}
            >
              {top}
            </div>
          </div>
        ) : null}
        {captions.map((caption, i) =>
          caption ? (
            <div
              key={i}
              style={{
                position: 'absolute',
                [i === 0 ? 'left' : 'right']: g.m,
                [g.farEdge]: g.m,
                ...font(p.options),
                fontSize: Math.round(28 * g.u),
                fontWeight: 500,
                color: fg,
                textShadow: shadow(p.emphasis.front, 1.5 * g.u),
              }}
            >
              {caption}
            </div>
          ) : null,
        )}
        {weather ? <WeatherWords p={p} corner={weather} edge={g.farEdge} style={{ ...font(p.options), color: fg, textShadow: shadow(p.emphasis.front, 1.5 * g.u) }} /> : null}
      </Layer>
    )
  },
  notification: (p) => {
    const g = geometry(p)
    const reach = farCorners(p).weather?.reach ?? 0
    return notificationAt(p, g.farEdge, Math.max(g.m + Math.round(70 * g.u), reach + Math.round(16 * g.u)))
  },
}
