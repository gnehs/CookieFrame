import type { PixelSize } from '@cookieframe/shared'
import { Layer } from './common'

/**
 * Device name plus 1px line test patterns: alternating 1px black/white stripes, horizontal and
 * vertical, so any scaling between the JPEG and the panel shows up as moiré or grey mush.
 */
export function IdentifyOverlay(props: { size: PixelSize; name: string }) {
  const { size } = props
  const s = Math.min(size.width, size.height)
  const patch = Math.round(s * 0.18)
  const stripes = (dir: 'h' | 'v') => ({
    width: patch,
    height: patch,
    backgroundImage: `repeating-linear-gradient(${dir === 'h' ? '180deg' : '90deg'}, #000 0px, #000 1px, #fff 1px, #fff 2px)`,
  })
  return (
    <Layer size={size}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: size.width,
          height: size.height,
          border: '1px solid #ff0000',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: Math.round(size.height / 2 - patch / 2 - s * 0.06),
          width: size.width,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: Math.round(s * 0.03),
        }}
      >
        <div
          style={{
            fontFamily: 'Inter, Noto Sans TC',
            fontSize: Math.round(s * 0.08),
            fontWeight: 700,
            color: '#ffffff',
            backgroundColor: '#000000',
            padding: `${Math.round(s * 0.01)}px ${Math.round(s * 0.03)}px`,
            borderRadius: Math.round(s * 0.015),
          }}
        >
          {props.name || '未命名裝置'}
        </div>
        <div style={{ display: 'flex', gap: Math.round(s * 0.02) }}>
          <div style={stripes('h')} />
          <div style={stripes('v')} />
        </div>
        <div
          style={{
            fontFamily: 'Inter, Noto Sans TC',
            fontSize: Math.round(s * 0.03),
            color: '#ffffff',
            backgroundColor: '#000000',
            padding: `0 ${Math.round(s * 0.015)}px`,
          }}
        >
          {`${size.width} × ${size.height}`}
        </div>
      </div>
    </Layer>
  )
}

export function identifyOverlay(size: PixelSize, name: string) {
  return <IdentifyOverlay size={size} name={name} />
}
