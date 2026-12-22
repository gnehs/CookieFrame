import type { PixelSize } from '@cookieframe/shared'
import { EmptyBackground, Layer } from './common'

/** What a new frame shows until an admin lets it play photos. */
export function approvalScreen(size: PixelSize, frame: { code: string; name: string }) {
  const s = Math.min(size.width, size.height)
  const px = (share: number) => Math.round(s * share)
  return (
    <Layer size={size}>
      <EmptyBackground size={size} />
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: size.width,
          height: size.height,
          padding: `0 ${px(0.08)}px`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          fontFamily: 'Inter, Noto Sans TC',
          color: '#ffffff',
        }}
      >
        <div style={{ fontSize: px(0.07), fontWeight: 700, lineHeight: 1.3 }}>等待確認</div>
        <div style={{ marginTop: px(0.02), fontSize: px(0.038), lineHeight: 1.5, color: '#c3c9d4' }}>請到後台的「相框」頁，允許這台相框播放照片</div>
        <div
          style={{
            marginTop: px(0.06),
            padding: `${px(0.025)}px ${px(0.06)}px`,
            borderRadius: px(0.035),
            backgroundColor: '#2a3346',
            fontSize: px(0.16),
            fontWeight: 600,
            lineHeight: 1.1,
            letterSpacing: px(0.02),
          }}
        >
          {frame.code}
        </div>
        <div style={{ marginTop: px(0.05), fontSize: px(0.028), color: '#8d95a5' }}>{frame.name}</div>
      </div>
    </Layer>
  )
}
