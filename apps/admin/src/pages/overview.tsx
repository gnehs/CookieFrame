import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { TriangleAlertIcon } from 'lucide-react'
import { AuthedImage } from '@/components/authed-image'
import { ApproveButton, DeviceActions } from '@/components/device-actions'
import { deviceName } from '@/components/device-select'
import { fmtAgo, fmtBytes, PageHeader } from '@/components/page'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { client, ok } from '@/lib/api'

const WARNING: Record<string, string> = {
  'no-accounts': '尚未設定 Immich 帳號，請到「照片來源」或匯入設定檔。',
  'immich-error': 'Immich 連線失敗',
  'immich-rejected': 'Immich 版本過舊（需 3.3.0 以上）',
  'immich-unverified': 'Immich 版本較新，尚未驗證',
  'matting-down': '去背失敗，時鐘改放最上層',
  'matting-on-cpu': '去背無法使用 GPU，已改用 CPU',
  'device-offline': '相框離線',
  'device-waiting': '有新相框等待確認',
}

export function OverviewPage() {
  const q = useQuery({ queryKey: ['overview'], queryFn: () => ok(client.api.Admin.Overview.$get()), refetchInterval: 5000 })
  const o = q.data
  return (
    <div>
      <PageHeader title="總覽" description="相框狀態、目前畫面與需要處理的問題" />
      {!o ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="flex flex-col gap-6">
          {o.warnings.length > 0 && (
            <div className="flex flex-col gap-2">
              {o.warnings.map((w, i) => (
                <Alert key={i} variant={['device-offline', 'device-waiting', 'immich-unverified', 'matting-on-cpu'].includes(w.code) ? 'default' : 'destructive'}>
                  <TriangleAlertIcon />
                  <AlertTitle>{WARNING[w.code]}</AlertTitle>
                  {w.detail && <AlertDescription>{w.detail}</AlertDescription>}
                </Alert>
              ))}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat title="Immich" value={o.accounts.map((a) => a.version ?? '?').join(' / ') || '未設定'} hint={`${o.accounts.length} 個帳號`} />
            <Stat title="去背" value={!o.matting.enabled ? '已停用' : o.matting.lastError ? '不可用' : '正常'} hint={o.matting.device ? `在 ${o.matting.device === 'cuda' ? 'GPU' : 'CPU'} 執行` : '尚未處理過照片'} />
            <Stat title="背景佇列" value={`${o.jobs.queue.pending + o.jobs.queue.waiting + o.matting.queued}`} hint={o.jobs.paused ? '已暫停' : `已分析 ${o.jobs.analyzed} 張`} />
            <Card>
              <CardHeader>
                <CardDescription>快取</CardDescription>
                <CardTitle className="text-xl">{fmtBytes(o.cache.usedBytes)}</CardTitle>
              </CardHeader>
              <CardContent>
                <Progress value={Math.min(100, (o.cache.usedBytes / o.cache.maxBytes) * 100)} />
              </CardContent>
            </Card>
          </div>

          {o.devices.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>還沒有相框連線</EmptyTitle>
                <EmptyDescription>在相框的網頁瀏覽器開啟伺服器首頁，它會自動出現在這裡。</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {o.devices.map((d) => (
                <Card key={d.id}>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Link to="/devices/$id" params={{ id: d.id }} className="underline-offset-4 hover:underline">
                        {deviceName(d)}
                      </Link>
                      <Badge variant={d.online ? 'default' : 'secondary'}>{d.online ? '連線中' : '離線'}</Badge>
                      {!d.approved && <Badge variant="outline">等待確認</Badge>}
                      {d.paused && <Badge variant="outline">已暫停</Badge>}
                    </CardTitle>
                    <CardDescription>
                      {d.renderSize ? `${d.renderSize.width} × ${d.renderSize.height}` : '解析度未回報'} · 最後連線 {fmtAgo(d.lastSeenAt)}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    <AuthedImage path={d.frameId ? `/api/Admin/Devices/${d.id}/Frame` : null} cacheKey={d.frameId} alt={`${d.name} 目前畫面`} className="rounded-md border" />
                    {d.approved ? <DeviceActions id={d.id} paused={d.paused} online={d.online} /> : <ApproveButton id={d.id} />}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Stat({ title, value, hint }: { title: string; value: string; hint: string }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{title}</CardDescription>
        <CardTitle className="text-xl">{value}</CardTitle>
      </CardHeader>
      <CardContent className="truncate text-xs text-muted-foreground">{hint}</CardContent>
    </Card>
  )
}
