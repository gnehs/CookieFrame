import { Link, useParams } from '@tanstack/react-router'
import { ChevronLeftIcon } from 'lucide-react'
import { ApproveButton, DeviceActions } from '@/components/device-actions'
import { DeviceEditor } from '@/components/device-editor'
import { deviceName, useDevices } from '@/components/device-select'
import { fmtAgo, PageHeader } from '@/components/page'
import { ThemeEditor } from '@/components/theme-editor'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

/** Everything about one frame. */
export function DevicePage() {
  const { id } = useParams({ from: '/devices/$id' })
  const { data } = useDevices()
  const device = data?.devices.find((d) => d.id === id)
  return (
    <div>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground">
        <Link to="/devices">
          <ChevronLeftIcon data-icon="inline-start" />
          所有相框
        </Link>
      </Button>
      {!data ? (
        <Skeleton className="h-64 w-full" />
      ) : !device ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>找不到這台相框</EmptyTitle>
            <EmptyDescription>它可能已經被刪除。相框再次連線時會重新出現。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div key={device.id}>
          <PageHeader
            title={deviceName(device)}
            description={[
              device.approved ? null : `等待確認，畫面代碼 ${device.code}`,
              device.online ? '連線中' : `${device.archived ? '已封存' : '離線'}，最後連線 ${fmtAgo(device.lastSeenAt)}`,
              device.renderSize ? `${device.renderSize.width} × ${device.renderSize.height}` : '解析度未回報',
              `識別碼 ${device.clientIdentifier}`,
            ]
              .filter(Boolean)
              .join(' · ')}
            actions={device.approved ? <DeviceActions id={device.id} paused={device.paused} online={device.online} /> : <ApproveButton id={device.id} />}
          />
          <Tabs defaultValue="theme" className="gap-6">
            <TabsList>
              <TabsTrigger value="theme">主題與時鐘</TabsTrigger>
              <TabsTrigger value="screen">名稱與螢幕</TabsTrigger>
            </TabsList>
            {/* Both stay mounted, so switching tabs keeps edits that are not saved yet. */}
            <TabsContent value="theme" forceMount className="data-[state=inactive]:hidden">
              <ThemeEditor device={device} />
            </TabsContent>
            <TabsContent value="screen" forceMount className="data-[state=inactive]:hidden">
              <DeviceEditor device={device} />
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  )
}
