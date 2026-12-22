import type { CSSProperties } from 'react'
import {
  BottomNotification,
  EmptyBackground,
  Layer,
  PhotoImg,
  Scrim,
  font,
  fullRect,
  marginPx,
  shadow,
  textColor,
  unit,
  weatherText,
} from '../common'
import { clockText, formatDate, photoCaption } from '../format'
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
  const dateTop = m + Math.round(8 * u)
  const clockTop = dateTop + Math.round(dateSize * 1.35) - Math.round(clockSize * 0.08)
  const align: CSSProperties =
    p.clockAnchor === 'top-left'
      ? { left: m, alignItems: 'flex-start' }
      : p.clockAnchor === 'top-right'
        ? { right: m, alignItems: 'flex-end' }
        : { left: 0, width: p.size.width, alignItems: 'center' }
  return { u, m, dateSize, clockSize, dateTop, clockTop, align }
}

/** Clear glass needs a photo behind it to be seen at all. */
function isGlass(p: ThemeProps): boolean {
  return p.options.clockStyle === 'glass' && p.options.show.clock && p.photo !== null
}

function Clock({ p, textShadow }: { p: ThemeProps; textShadow?: string }) {
  const g = geometry(p)
  return (
    <div style={{ position: 'absolute', top: g.clockTop, display: 'flex', flexDirection: 'column', ...g.align }}>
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
  usesClockAnchor: true,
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
    return (
      <Layer size={p.size}>
        <Scrim
          rect={{ x: 0, y: 0, w: p.size.width, h: g.clockTop + Math.round(g.clockSize * 1.25) }}
          emphasis={emphasis}
          from="top"
        />
        {isGlass(p) ? null : <Clock p={p} textShadow={shadow(p.emphasis.behind, 2 * g.u)} />}
      </Layer>
    )
  },
  glassClock: (p) => {
    if (!isGlass(p)) return null
    const g = geometry(p)
    const digitWidth = Math.round(g.clockSize * 0.5)
    const top = g.dateTop + Math.round(g.dateSize * 1.65)
    return {
      text: clockText(p.now, p.timeZone, p.options.hour12).time,
      rect: { x: g.m, y: top, w: p.size.width - 2 * g.m, h: p.size.height - top },
      align: p.clockAnchor === 'top-left' ? 'left' : p.clockAnchor === 'top-right' ? 'right' : 'center',
      digitWidth,
      height: { min: Math.round(digitWidth * 1.6), max: Math.round(Math.min(digitWidth * 4.6, p.size.height * 0.5)) },
      color: textColor(p.options),
    }
  },
  front: (p) => {
    const g = geometry(p)
    const { period } = clockText(p.now, p.timeZone, p.options.hour12)
    const top = [
      p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null,
      period,
      weatherText(p),
    ]
      .filter(Boolean)
      .join('  ')
    const caption = p.options.show.location ? photoCaption(p.meta, p.timeZone) : ''
    const fg = textColor(p.options)
    return (
      <Layer size={p.size}>
        {top ? (
          <div style={{ position: 'absolute', top: g.dateTop, display: 'flex', flexDirection: 'column', ...g.align }}>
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
        {caption ? (
          <div
            style={{
              position: 'absolute',
              left: g.m,
              bottom: g.m,
              ...font(p.options),
              fontSize: Math.round(28 * g.u),
              fontWeight: 500,
              color: fg,
              textShadow: shadow(p.emphasis.front, 1.5 * g.u),
            }}
          >
            {caption}
          </div>
        ) : null}
        <BottomNotification p={p} bottom={g.m + Math.round(70 * g.u)} />
      </Layer>
    )
  },
}
