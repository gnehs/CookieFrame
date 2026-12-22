import { EmptyBackground, Layer, PhotoImg, Scrim, font, fullRect, isDark, marginPx, rectStyle, shadow, textColor, unit, weatherText } from '../common'
import { formatDate, photoCaption, zonedParts } from '../format'
import { notificationAt } from '../notification'
import type { Emphasis, Rect, Theme, ThemeProps } from '../types'

/** Every way of saying the time reads through this from the top left, row by row. */
const GRID = ['現在是凌晨早上中午', '下午晚上一兩三四五', '六七八九十一十二點', '整零二三四五十一二', '三四五六七八九分餅']
const COLS = 9
export const LETTERS = [...GRID.join('')]

const HOURS = ['十二', '一', '兩', '三', '四', '五', '六', '七', '八', '九', '十', '十一']
const DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九']

/** The time as it is said out loud, in the pieces that stand in one place on the grid. */
function spokenTime(hour: number, minute: number): string[] {
  const period = hour < 5 ? '凌晨' : hour < 11 ? '早上' : hour < 13 ? '中午' : hour < 18 ? '下午' : '晚上'
  const [tens, ones] = [Math.floor(minute / 10), minute % 10]
  const minutes = minute === 0 ? ['整'] : [tens === 0 ? '零' : `${tens > 1 ? DIGITS[tens] : ''}十`, DIGITS[ones]!, '分']
  return ['現在是', period, HOURS[hour % 12]!, '點', ...minutes].filter(Boolean)
}

/** Cells of the grid lit at this time. */
export function litCells(hour: number, minute: number): Set<number> {
  const lit = new Set<number>()
  let from = 0
  for (const piece of spokenTime(hour, minute)) {
    // Tens are spelt over a gap: 四…十.
    const parts = piece.length === 2 && piece.endsWith('十') ? [...piece] : [piece]
    for (const part of parts) {
      const at = LETTERS.join('').indexOf(part, from)
      for (let i = 0; i < part.length; i++) lit.add(at + i)
      from = at + part.length
    }
  }
  return lit
}

const PLATE: Record<Emphasis, number> = { none: 0.22, soft: 0.36, strong: 0.5 }

function geometry(p: ThemeProps) {
  const u = unit(p.size, p.options)
  const m = marginPx(p.size, p.options)
  const pad = 30 * u
  const cell = Math.floor(Math.min(74 * u, (p.size.width - 2 * m) / (COLS + 0.9), (p.size.height * 0.62) / 7))
  const inset = Math.round(Math.min(pad, cell * 0.4))
  const info = Math.round(cell * 0.4)
  const footer = p.options.show.date || weatherText(p) !== null
  const grid = p.options.show.clock ? GRID.length * cell : 0
  const w = COLS * cell + 2 * inset
  const h = grid + (footer ? Math.round(info * 1.9) : 0) + 2 * inset
  const [edge, side] = p.clockAnchor.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right']
  const rect: Rect = { x: side === 'right' ? p.size.width - m - w : m, y: edge === 'top' ? m : p.size.height - m - h, w, h }
  return { u, m, cell, inset, info, footer, rect, edge, side }
}

/** The time in words, lit up on a plate of characters that keeps clear of the subject. */
export const words: Theme = {
  id: 'words',
  needsMatte: false,
  besideSubject: true,
  clockAnchors: ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
  pairsPortraits: true,
  photoFit: 'cover',
  photoRect: (size) => fullRect(size),
  background: (p) => (
    <Layer size={p.size}>
      {p.photo && p.photoRect ? <PhotoImg photo={p.photo} rect={p.photoRect} /> : <EmptyBackground size={p.size} />}
    </Layer>
  ),
  behind: (p) => {
    const g = geometry(p)
    if (!p.options.show.clock && !g.footer) return null
    const { hour, minute } = zonedParts(p.now, p.timeZone)
    const lit = litCells(hour, minute)
    const color = textColor(p.options)
    const dark = isDark(color)
    const plate = PLATE[p.emphasis.behind]
    const [tint, faint] = dark ? [`rgba(255,255,255,${plate + 0.2})`, 'rgba(0,0,0,0.2)'] : [`rgba(8,10,14,${plate})`, 'rgba(255,255,255,0.26)']
    const glow = dark ? undefined : shadow(p.emphasis.behind, g.u)
    return (
      <Layer size={p.size}>
        <div style={{ ...rectStyle(g.rect), borderRadius: Math.round(g.cell * 0.36), backgroundColor: tint }} />
        {p.options.show.clock
          ? LETTERS.map((c, i) => (
              <div
                key={i}
                style={{
                  ...rectStyle({ x: g.rect.x + g.inset + (i % COLS) * g.cell, y: g.rect.y + g.inset + Math.floor(i / COLS) * g.cell, w: g.cell, h: g.cell }),
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  ...font(p.options),
                  fontSize: Math.round(g.cell * 0.66),
                  fontWeight: lit.has(i) ? 700 : 400,
                  lineHeight: 1,
                  color: lit.has(i) ? color : faint,
                  textShadow: lit.has(i) ? glow : undefined,
                }}
              >
                {c}
              </div>
            ))
          : null}
        {g.footer ? (
          <div
            style={{
              position: 'absolute',
              left: g.rect.x + g.inset + Math.round(g.cell * 0.17),
              top: g.rect.y + g.rect.h - g.inset - Math.round(g.info * 1.4),
              width: g.rect.w - 2 * g.inset - Math.round(g.cell * 0.34),
              display: 'flex',
              justifyContent: 'space-between',
              ...font(p.options),
              fontSize: g.info,
              fontWeight: 500,
              lineHeight: 1.2,
              color,
              textShadow: glow,
            }}
          >
            <div>{p.options.show.date ? formatDate(p.now, p.timeZone, p.options.dateFormat) : ''}</div>
            <div>{weatherText(p) ?? ''}</div>
          </div>
        ) : null}
      </Layer>
    )
  },
  front: (p) => {
    const g = geometry(p)
    const captions = p.options.show.location ? [p.meta, p.pairedMeta].map((meta) => photoCaption(meta, p.timeZone)) : []
    const farEdge = g.edge === 'top' ? 'bottom' : 'top'
    const band = g.m + Math.round(80 * g.u)
    return (
      <Layer size={p.size}>
        {captions.some(Boolean) ? <Scrim rect={{ x: 0, y: farEdge === 'top' ? 0 : p.size.height - band, w: p.size.width, h: band }} emphasis={p.emphasis.front} from={farEdge} /> : null}
        {captions.map((caption, i) =>
          caption ? (
            <div key={i} style={{ position: 'absolute', [i === 0 ? 'left' : 'right']: g.m, [farEdge]: g.m, ...font(p.options), fontSize: Math.round(28 * g.u), fontWeight: 500, color: '#ffffff', textShadow: shadow(p.emphasis.front, 1.5 * g.u) }}>
              {caption}
            </div>
          ) : null,
        )}
      </Layer>
    )
  },
  notification: (p) => {
    const g = geometry(p)
    return notificationAt(p, g.edge === 'top' ? 'bottom' : 'top', g.m + Math.round(70 * g.u))
  },
}
