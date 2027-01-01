import { lunarDay, moonPhase } from '../almanac'
import { Layer, PhotoImg, fullRect, font, marginPx, textColor, unit, weatherText } from '../common'
import { clockText, formatDate, zonedParts } from '../format'
import { notificationAt } from '../notification'
import type { Theme } from '../types'

/** Warm and dim, nothing near white, so a bedroom panel does not light the room. */
const CLOCK = '#8a6b4c'
const DIM = '#5e4a37'
/** The moon's unlit side: just enough to close the disc. */
const SHADE = '#2b2119'

/**
 * Tonight's moon as the northern hemisphere sees it: lit from the right while it waxes. Half the disc
 * is lit, and an ellipse over the middle either adds to the lit half or takes from it.
 */
function Moon({ phase, size, lit }: { phase: number; size: number; lit: string }) {
  const waxing = phase < 0.5
  const bulge = Math.round(size * Math.abs(Math.cos(2 * Math.PI * phase)))
  const gibbous = phase > 0.25 && phase < 0.75
  return (
    <div style={{ position: 'relative', display: 'flex', width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: SHADE }}>
      <div style={{ position: 'absolute', left: waxing ? size / 2 : 0, top: 0, width: size / 2, height: size, backgroundColor: lit }} />
      <div style={{ position: 'absolute', left: (size - bulge) / 2, top: 0, width: bulge, height: size, borderRadius: '50%', backgroundColor: gibbous ? lit : SHADE }} />
    </div>
  )
}

/** Low-light clock under tonight's moon. Shows the photo only as a faint, darkened backdrop when one is given. */
export const night: Theme = {
  id: 'night',
  needsMatte: false,
  clockAnchors: [],
  pairsPortraits: false,
  photoFit: 'cover',
  photoRect: (size) => fullRect(size),
  background: (p) => (
    <Layer size={p.size} style={{ backgroundColor: '#000000' }}>
      {p.photo && p.photoRect ? (
        <>
          <PhotoImg photo={p.photo} rect={p.photoRect} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: p.size.width, height: p.size.height, backgroundColor: 'rgba(0,0,0,0.9)' }} />
        </>
      ) : null}
    </Layer>
  ),
  behind: () => null,
  front: (p) => {
    const u = unit(p.size, p.options)
    const m = marginPx(p.size, p.options)
    const { time, period } = clockText(p.now, p.timeZone, p.options.hour12)
    const date = p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : null
    const weather = weatherText(p)
    const color = textColor(p.options, CLOCK)
    const lunar = lunarDay(zonedParts(p.now, p.timeZone))
    return (
      <Layer size={p.size}>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: p.size.width,
            height: p.size.height,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 18 * u,
            ...font(p.options),
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 * u, marginBottom: 26 * u }}>
            <Moon phase={moonPhase(p.now)} size={Math.round(120 * u)} lit={DIM} />
            <div style={{ fontSize: Math.round(28 * u), color: DIM, letterSpacing: 6 * u, paddingLeft: 6 * u }}>{`${lunar.month}${lunar.day}`}</div>
          </div>
          {p.options.show.clock ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 * u, color }}>
              {period ? <div style={{ fontSize: Math.round(48 * u), color: DIM }}>{period}</div> : null}
              <div style={{ fontSize: Math.round(260 * u), fontWeight: 200, lineHeight: 1, letterSpacing: -4 * u }}>{time}</div>
            </div>
          ) : null}
          {date || weather ? (
            <div style={{ fontSize: Math.round(40 * u), color: DIM }}>{[date, weather].filter(Boolean).join('  ')}</div>
          ) : null}
        </div>
      </Layer>
    )
  },
  notification: (p) => ({ ...notificationAt(p, 'bottom', marginPx(p.size, p.options)), dim: true }),
}
