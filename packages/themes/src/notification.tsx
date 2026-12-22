import type { CSSProperties } from 'react'
import { Layer, font, fullRect, unit } from './common'
import { clarityOf } from './glass'
import type { NotificationPlace, Rect, ThemeNode, ThemeProps } from './types'

const RADIUS = 42

/** Text colours; the pipeline darkens the glass until the message reads on it. */
export const NOTIFICATION_TEXT = { title: '#ffffff', message: '#f1f2f5' } as const

export const notificationRadius = (p: ThemeProps) => RADIUS * unit(p.size, p.options)

/**
 * Centred at a distance from the bottom or top edge of the canvas, as in most themes. `within` keeps
 * the card over one part of the canvas; the distance is still from the canvas edge.
 */
export function notificationAt(p: ThemeProps, edge: 'top' | 'bottom', offset: number, within?: Rect): NotificationPlace {
  const landscape = p.size.width >= p.size.height
  const area = within ?? fullRect(p.size)
  const w = landscape ? Math.min(area.w * (within ? 0.88 : 0.46), 1100 * unit(p.size, p.options)) : area.w * 0.88
  return { x: Math.round(area.x + (area.w - w) / 2), w: Math.round(w), edge, offset }
}

/** The card on an empty canvas. Unless `dim` it has no face: the pipeline puts glass behind it. */
export function notificationCard(p: ThemeProps, place: NotificationPlace): ThemeNode {
  const n = p.notification
  if (!n) return null
  const u = unit(p.size, p.options)
  const high = n.priority === 'high'
  const { clear } = clarityOf(p.options)
  const title = place.dim ? '#8f7a63' : NOTIFICATION_TEXT.title
  const message = place.dim ? '#6b5a49' : NOTIFICATION_TEXT.message
  const face: CSSProperties = place.dim
    ? { backgroundColor: 'rgba(20,16,12,0.92)', border: `${Math.max(1, u)}px solid rgba(255,255,255,0.14)` }
    : // Without the blur, details of the photo run right up to the letters.
      { textShadow: `0 ${u}px ${5 * u}px rgba(0,0,0,${0.15 + 0.35 * clear})` }
  return (
    <Layer size={p.size}>
      <div
        style={{
          position: 'absolute',
          left: place.x,
          [place.edge]: place.offset,
          width: place.w,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 22 * u,
          padding: `${24 * u}px ${30 * u}px`,
          borderRadius: notificationRadius(p),
          ...face,
          ...(high ? { border: `${Math.max(2, 3 * u)}px solid #ff6b5a` } : {}),
          ...font(p.options),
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
              backgroundColor: high ? '#ff6b5a' : place.dim ? '#3a3f4a' : 'rgba(255,255,255,0.2)',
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
          <div style={{ fontSize: 36 * u, fontWeight: 700, color: title, lineHeight: 1.3 }}>{n.title}</div>
          {n.message ? (
            <div style={{ fontSize: 30 * u, fontWeight: 400, color: message, lineHeight: 1.4, lineClamp: 3 } as CSSProperties}>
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
    </Layer>
  )
}
