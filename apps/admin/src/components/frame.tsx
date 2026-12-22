import type { CSSProperties, ReactNode } from 'react'
import { useBlobUrl } from '@/components/authed-image'
import { deviceName, type DeviceDto } from '@/components/device-select'
import { fmtAgo } from '@/components/page'
import { cn } from '@/lib/utils'

export const frameRatio = (d: Pick<DeviceDto, 'renderSize'>) => (d.renderSize ? d.renderSize.width / d.renderSize.height : 16 / 10)
export const framePath = (d: Pick<DeviceDto, 'id' | 'frameId'>) => (d.frameId ? `/api/Admin/Devices/${d.id}/Frame` : null)
/** Lets the browser morph one frame into itself when moving between pages. */
export const frameTransition = (id: string): CSSProperties => ({ viewTransitionName: `frame-${id}` })

/** A physical frame around whatever is on its screen. Its width comes from the caller, its height from `ratio`. */
export function Bezel({ ratio, glow, className, style, children }: { ratio: number; glow?: ReactNode; className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <div className={cn('relative w-full', className)} style={style}>
      {glow && (
        <div aria-hidden className="pointer-events-none absolute inset-0 hidden scale-105 opacity-45 blur-2xl in-[.wall]:block *:size-full">
          {glow}
        </div>
      )}
      <div className="frame-bezel relative rounded-[0.4rem] p-[clamp(0.3rem,1.6%,0.6rem)]">
        <div className="relative overflow-hidden rounded-[0.15rem] bg-black" style={{ aspectRatio: ratio }}>
          {children}
        </div>
      </div>
    </div>
  )
}

/** What a device shows right now, in its frame. */
export function DeviceFrame({ device, className, style }: { device: DeviceDto; className?: string; style?: CSSProperties }) {
  const { data: url } = useBlobUrl(framePath(device), device.frameId)
  return (
    <Bezel ratio={frameRatio(device)} glow={url && <img src={url} alt="" />} className={className} style={{ ...frameTransition(device.id), ...style }}>
      {url ? (
        <img key={url} src={url} alt={`${deviceName(device)}目前的畫面`} className="screen-in absolute inset-0 size-full object-cover" />
      ) : (
        <div className="absolute inset-0 grid place-content-center gap-1 bg-[linear-gradient(115deg,oklch(0.2_0.01_180)_0_38%,oklch(0.235_0.012_180)_38%_58%,oklch(0.2_0.01_180)_58%)] p-3 text-center text-[oklch(0.75_0.015_175)]">
          <span className="text-sm font-medium">{device.online ? '準備畫面中' : '離線'}</span>
          {!device.online && <span className="text-xs">最後連線：{fmtAgo(device.lastSeenAt)}</span>}
        </div>
      )}
    </Bezel>
  )
}

export function StatusDot({ device }: { device: Pick<DeviceDto, 'online' | 'approved' | 'paused'> }) {
  const tone = !device.online ? 'border-2 border-muted-foreground' : !device.approved || device.paused ? 'bg-attention' : 'bg-live'
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', tone)} />
}

export function statusText(d: Pick<DeviceDto, 'online' | 'approved' | 'paused' | 'archived'>): string {
  if (d.archived) return '已封存'
  if (!d.approved) return '等待確認'
  if (!d.online) return '離線'
  return d.paused ? '已暫停' : '播放中'
}
