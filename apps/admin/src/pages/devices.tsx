import { Link } from '@tanstack/react-router'
import { AuthedImage } from '@/components/authed-image'
import { deviceName, useDevices } from '@/components/device-select'
import { fmtAgo, PageHeader } from '@/components/page'
import { PhotoIntervalCard } from '@/components/photo-interval-card'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { THEME_NAMES } from '@/lib/api'

export function DevicesPage() {
  const { data } = useDevices()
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
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.devices.map((d) => (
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
                  {d.online ? '連線中' : '離線'}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                白天：{THEME_NAMES[d.settings.theme]} · 夜間：{THEME_NAMES[d.settings.nightTheme]}
                {!d.online && ` · 最後連線 ${fmtAgo(d.lastSeenAt)}`}
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
