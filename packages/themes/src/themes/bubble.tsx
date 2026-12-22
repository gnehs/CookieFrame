import type { CSSProperties } from 'react'
import { EdgeNotification, EmptyBackground, Layer, PhotoImg, Scrim, font, fullRect, marginPx, shadow, unit, weatherText } from '../common'
import { clockText, formatDate, photoCaption } from '../format'
import type { Theme, ThemeProps } from '../types'

function geometry(p: ThemeProps) {
  const u = unit(p.size, p.options)
  const m = marginPx(p.size, p.options)
  const [edge, side] = p.clockAnchor.split('-') as ['top' | 'bottom', 'left' | 'right']
  // The widest time is about 2.7 times as wide as it is tall.
  const height = p.options.show.clock ? Math.round(Math.min(290 * u, (p.size.width - 2 * m) / 2.7, p.size.height * 0.45)) : 0
  const farEdge: 'top' | 'bottom' = edge === 'top' ? 'bottom' : 'top'
  const align: CSSProperties = side === 'right' ? { right: m, alignItems: 'flex-end' } : { left: m, alignItems: 'flex-start' }
  return { u, m, edge, farEdge, side: side === 'right' ? ('right' as const) : ('left' as const), height, align }
}

/** Fat overlapping digits in the photo's own colours, tucked into the corner where they hide least. */
export const bubble: Theme = {
  id: 'bubble',
  needsMatte: true,
  clockAnchors: ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
  pairsPortraits: true,
  photoFit: 'cover',
  photoRect: (size) => fullRect(size),
  background: (p) => (
    <Layer size={p.size}>
      {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : <EmptyBackground size={p.size} />}
    </Layer>
  ),
  behind: () => null,
  bubbleClock: (p) => {
    if (!p.options.show.clock) return null
    const g = geometry(p)
    // Glass needs a photo behind it to be seen at all.
    const glass = p.options.clockStyle === 'glass' && p.photo !== null
    return {
      text: clockText(p.now, p.timeZone, p.options.hour12).time,
      rect: { x: g.m, y: g.m, w: p.size.width - 2 * g.m, h: p.size.height - 2 * g.m },
      align: g.side,
      edge: g.edge,
      height: g.height,
      glass,
      color: p.options.color !== 'auto' ? p.options.color : glass ? '#ffffff' : 'photo',
    }
  },
  front: (p) => {
    const g = geometry(p)
    const { period } = clockText(p.now, p.timeZone, p.options.hour12)
    const line = [p.options.show.clock ? period : null, p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null, weatherText(p)]
      .filter(Boolean)
      .join('  ')
    const captions = p.options.show.location ? [p.meta, p.pairedMeta].map((meta) => photoCaption(meta, p.timeZone)) : []
    const text: CSSProperties = { ...font(p.options), color: '#ffffff', textShadow: shadow(p.emphasis.front, 1.5 * g.u), lineHeight: 1.2 }
    const small: CSSProperties = { fontSize: Math.round(28 * g.u), fontWeight: 500 }
    // All words stand across from the clock, which leaves its corner to the digits. With two photos,
    // each half has its own caption.
    const other = g.side === 'left' ? 'right' : 'left'
    const own = p.pairedMeta && g.side === 'right' ? captions[1] : captions[0]
    const across = p.pairedMeta ? (g.side === 'right' ? captions[0] : captions[1]) : ''
    const band = g.m + Math.round(170 * g.u)
    return (
      <Layer size={p.size}>
        {line || own ? <Scrim rect={{ x: 0, y: g.farEdge === 'top' ? 0 : p.size.height - band, w: p.size.width, h: band }} emphasis={p.emphasis.front} from={g.farEdge} /> : null}
        {line || own ? (
          <div style={{ position: 'absolute', [g.farEdge]: g.m, display: 'flex', flexDirection: 'column', gap: 8 * g.u, ...text, ...g.align }}>
            {line ? <div style={{ fontSize: Math.round(44 * g.u), fontWeight: 600 }}>{line}</div> : null}
            {own ? <div style={small}>{own}</div> : null}
          </div>
        ) : null}
        {across ? <div style={{ position: 'absolute', [other]: g.m, [g.farEdge]: g.m, ...text, ...small }}>{across}</div> : null}
        <EdgeNotification p={p} {...(g.farEdge === 'top' ? { top: g.m + Math.round(120 * g.u) } : { bottom: g.m + Math.round(120 * g.u) })} />
      </Layer>
    )
  },
}
