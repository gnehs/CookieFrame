import { Link } from '@tanstack/react-router'
import { AuthedImage } from '@/components/authed-image'
import { ApproveButton } from '@/components/device-actions'
import { deviceName, useDevices, type DeviceDto } from '@/components/device-select'
import { fmtAgo, PageHeader } from '@/components/page'
import { PhotoIntervalCard } from '@/components/photo-interval-card'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { THEME_NAMES } from '@/lib/api'

export function DevicesPage() {
  const { data } = useDevices()
  const active = data?.devices.filter((d) => !d.archived) ?? []
  const waiting = active.filter((d) => !d.approved)
  const playing = active.filter((d) => d.approved)
  const archived = data?.devices.filter((d) => d.archived) ?? []
  return (
    <div>
      <PageHeader title="相框" description="點選一台相框，設定它的主題、時鐘、夜間時段和螢幕" />
      <PhotoIntervalCard />
      {!data ? (
        <Skeleton className="h-64 w-full" />
      ) : data.devices.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>還沒有相框</EmptyTitle>
            <EmptyDescription>在相框的瀏覽器開啟這台伺服器的網址，它就會出現在這裡。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-6">
          {waiting.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>等待確認</CardTitle>
                <CardDescription>核對相框畫面上的代碼，允許後才會播放照片。</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {waiting.map((d) => (
                  <div key={d.id} className="flex items-center gap-3 rounded-md border py-2 pr-2 pl-3">
                    <span className="font-mono text-lg font-semibold tracking-widest">{d.code}</span>
                    <Link to="/devices/$id" params={{ id: d.id }} className="min-w-0 flex-1 truncate text-sm text-muted-foreground underline-offset-4 hover:underline">
                      {deviceName(d)}
                      {!d.online && ` · 最後連線 ${fmtAgo(d.lastSeenAt)}`}
                    </Link>
                    <ApproveButton id={d.id} />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          <DeviceGrid devices={playing} />
          {archived.length > 0 && (
            <details>
              <summary className="cursor-pointer text-sm text-muted-foreground">已封存（{archived.length}）</summary>
              <p className="mt-2 mb-4 text-sm text-muted-foreground">離線滿 7 天的相框會收在這裡。設定會保留，重新連線就會自動恢復。</p>
              <DeviceGrid devices={archived} />
            </details>
          )}
        </div>
      )}
    </div>
  )
}

function DeviceGrid({ devices }: { devices: DeviceDto[] }) {
  if (devices.length === 0) return null
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {devices.map((d) => (
        <Link
          key={d.id}
          to="/devices/$id"
          params={{ id: d.id }}
          className="flex flex-col gap-3 rounded-xl border bg-card p-4 outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <AuthedImage path={d.frameId ? `/api/Admin/Devices/${d.id}/Frame` : null} cacheKey={d.frameId} alt={`${deviceName(d)}目前的畫面`} className="rounded-md border" />
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{deviceName(d)}</span>
            <Badge variant={d.online ? 'default' : 'outline'} className="ml-auto">
              {d.online ? '連線中' : d.archived ? '已封存' : '離線'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            白天：{THEME_NAMES[d.settings.theme]} · 夜間：{THEME_NAMES[d.settings.nightTheme]}
            {!d.online && ` · 最後連線 ${fmtAgo(d.lastSeenAt)}`}
          </p>
        </Link>
      ))}
    </div>
  )
}
