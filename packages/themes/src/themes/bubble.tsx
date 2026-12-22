import type { CSSProperties } from 'react'
import { EmptyBackground, Layer, PhotoImg, Scrim, WeatherWords, estimateEm, font, fullRect, marginPx, shadow, unit, weatherCorner, weatherText } from '../common'
import { clockText, formatDate, photoCaption } from '../format'
import { notificationAt } from '../notification'
import type { Theme, ThemeProps } from '../types'

function geometry(p: ThemeProps) {
  const u = unit(p.size, p.options)
  const m = marginPx(p.size, p.options)
  const [edge, side] = p.clockAnchor.split('-') as ['top' | 'bottom', 'left' | 'right']
  // The widest time is about 2.7 times as wide as it is tall.
  const height = p.options.show.clock ? Math.round(Math.min(290 * u, (p.size.width - 2 * m) / 2.7, p.size.height * 0.45)) : 0
  const farEdge: 'top' | 'bottom' = edge === 'top' ? 'bottom' : 'top'
  return { u, m, edge, farEdge, side: side === 'right' ? ('right' as const) : ('left' as const), height }
}

/** What the words say. With a weather symbol, the date is on the left and the weather on the right. */
function words(p: ThemeProps) {
  const g = geometry(p)
  const { period } = clockText(p.now, p.timeZone, p.options.hour12)
  const date = [p.options.show.clock ? period : null, p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null]
  const [first = '', second = ''] = p.options.show.location ? [p.meta, p.pairedMeta].map((meta) => photoCaption(meta, p.timeZone)) : []
  const line = date.filter(Boolean).join('  ')
  const left = Math.max(estimateEm(line) * 44, estimateEm(first) * 28) * g.u
  const weather = weatherCorner(p, g.farEdge, { left, below: second !== '' })
  return { first, second, weather, line: weather ? line : [line, weatherText(p)].filter(Boolean).join('  ') }
}

/** How far the words reach from the edge they stand at. */
function reachOf(p: ThemeProps): number {
  const { u, m } = geometry(p)
  return Math.max(m + Math.round(120 * u), (words(p).weather?.reach ?? 0) + Math.round(16 * u))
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
  weatherIcon: (p) => words(p).weather?.icon ?? null,
  front: (p) => {
    const g = geometry(p)
    const { first, second, weather, line } = words(p)
    const text: CSSProperties = { ...font(p.options), color: '#ffffff', textShadow: shadow(p.emphasis.front, 1.5 * g.u), lineHeight: 1.2 }
    const small: CSSProperties = { fontSize: Math.round(28 * g.u), fontWeight: 500 }
    // All words stand across from the clock, which leaves its corner to the digits. With two photos,
    // each half has its own caption.
    const side = weather ? 'left' : g.side
    const align: CSSProperties = side === 'right' ? { right: g.m, alignItems: 'flex-end' } : { left: g.m, alignItems: 'flex-start' }
    const other = side === 'left' ? 'right' : 'left'
    const own = p.pairedMeta && side === 'right' ? second : first
    const across = p.pairedMeta ? (side === 'right' ? first : second) : ''
    const band = reachOf(p) + Math.round(50 * g.u)
    return (
      <Layer size={p.size}>
        {line || own || weather ? <Scrim rect={{ x: 0, y: g.farEdge === 'top' ? 0 : p.size.height - band, w: p.size.width, h: band }} emphasis={p.emphasis.front} from={g.farEdge} /> : null}
        {line || own ? (
          <div style={{ position: 'absolute', [g.farEdge]: g.m, display: 'flex', flexDirection: 'column', gap: 8 * g.u, ...text, ...align }}>
            {line ? <div style={{ fontSize: Math.round(44 * g.u), fontWeight: 600 }}>{line}</div> : null}
            {own ? <div style={small}>{own}</div> : null}
          </div>
        ) : null}
        {across ? <div style={{ position: 'absolute', [other]: g.m, [g.farEdge]: g.m, ...text, ...small }}>{across}</div> : null}
        {weather ? <WeatherWords p={p} corner={weather} edge={g.farEdge} style={text} /> : null}
      </Layer>
    )
  },
  notification: (p) => notificationAt(p, geometry(p).farEdge, reachOf(p)),
}
