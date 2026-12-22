import type { PhotoExif, PhotoMeta, PixelSize, ThemeOptions } from '@cookieframe/shared'
import { font, Layer, marginPx, unit } from './common'
import { formatDate } from './format'

function exposureLine(e: PhotoExif): string {
  const parts: string[] = []
  if (e.focalLength) parts.push(`${Math.round(e.focalLength)}mm`)
  if (e.fNumber) parts.push(`f/${Number.isInteger(e.fNumber) ? e.fNumber : e.fNumber.toFixed(1)}`)
  if (e.exposureTime) parts.push(`${e.exposureTime}s`)
  if (e.iso) parts.push(`ISO ${e.iso}`)
  return parts.join('  ·  ')
}

/** Lines of the card in display order; empty lines are dropped so a bare photo shows only what it has. */
export function infoLines(meta: PhotoMeta, timeZone: string): { text: string; role: 'title' | 'body' | 'small' }[] {
  const out: { text: string; role: 'title' | 'body' | 'small' }[] = []
  if (meta.takenAt) out.push({ text: formatDate(meta.takenAt, timeZone, 'yyyy年M月d日 EEE HH:mm'), role: 'title' })
  const place = [meta.country, meta.city].filter(Boolean).join(' ')
  if (place) out.push({ text: place, role: 'body' })
  if (meta.description) out.push({ text: meta.description, role: 'body' })
  const e = meta.exif
  if (e) {
    if (e.camera) out.push({ text: e.camera, role: 'small' })
    if (e.lens) out.push({ text: e.lens, role: 'small' })
    const x = exposureLine(e)
    if (x) out.push({ text: x, role: 'small' })
  }
  return out
}

interface InfoCardProps {
  size: PixelSize
  options: ThemeOptions
  timeZone: string
  meta: PhotoMeta
  /** Where the clock is; the card takes the other edge. */
  clockEdge: 'top' | 'bottom'
}

export function InfoCard(props: InfoCardProps) {
  const { size, options } = props
  const u = unit(size, options)
  const m = marginPx(size, options)
  const lines = infoLines(props.meta, props.timeZone)
  if (lines.length === 0) return null
  const px = { title: 34 * u, body: 28 * u, small: 22 * u }
  return (
    <Layer size={size}>
      <div
        style={{
          ...font(options),
          position: 'absolute',
          left: m,
          [props.clockEdge === 'bottom' ? 'top' : 'bottom']: m + Math.round(64 * u),
          maxWidth: Math.round(size.width * 0.7),
          display: 'flex',
          flexDirection: 'column',
          gap: Math.round(8 * u),
          padding: `${Math.round(22 * u)}px ${Math.round(28 * u)}px`,
          borderRadius: Math.round(18 * u),
          backgroundColor: 'rgba(14,14,16,0.78)',
          border: `${Math.max(1, Math.round(u))}px solid rgba(255,255,255,0.18)`,
          color: '#ffffff',
        }}
      >
        {lines.map((l, i) => (
          <div
            key={i}
            style={{
              fontSize: Math.round(px[l.role]),
              fontWeight: l.role === 'title' ? 700 : 400,
              color: l.role === 'small' ? '#c9c9ce' : '#ffffff',
              lineHeight: 1.25,
            }}
          >
            {l.text}
          </div>
        ))}
      </div>
    </Layer>
  )
}

export function infoOverlay(props: InfoCardProps) {
  return <InfoCard {...props} />
}
