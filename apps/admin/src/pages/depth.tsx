import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCwIcon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AuthedImage } from '@/components/authed-image'
import { DeviceSelect, useDevices } from '@/components/device-select'
import { errText, PageHeader } from '@/components/page'
import { PhotoGrid } from '@/components/photo-grid'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { client, ok, THEME_NAMES } from '@/lib/api'

export function DepthPage() {
  const recent = useQuery({ queryKey: ['photos-recent'], queryFn: () => ok(client.api.Admin.Photos.Recent.$get({ query: {} })) })
  const [open, setOpen] = useState<string | null>(null)
  return (
    <div>
      <PageHeader title="景深檢查" description="查看最近播放的照片、去背遮罩，以及時鐘是否被人物遮擋與原因" actions={<Button variant="outline" onClick={() => recent.refetch()}>重新整理</Button>} />
      {recent.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : recent.data!.items.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>還沒有播放紀錄</EmptyTitle>
            <EmptyDescription>相框播放過照片後會出現在這裡。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <PhotoGrid items={recent.data!.items} onOpen={setOpen} />
      )}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl">{open && <PhotoDetail id={open} onClose={() => setOpen(null)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

export function PhotoDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient()
  const { data: devices } = useDevices()
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const [theme, setTheme] = useState<'lockscreen' | 'cover'>('lockscreen')
  const [showMatte, setShowMatte] = useState(true)
  const device = deviceId ?? devices?.devices.find((d) => !d.archived)?.id ?? null
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['photo', id] })
    qc.invalidateQueries({ queryKey: ['photos-recent'] })
    qc.invalidateQueries({ queryKey: ['photos-filtered'] })
  }

  const detail = useQuery({ queryKey: ['photo', id], queryFn: () => ok(client.api.Admin.Photos[':id'].$get({ param: { id } })) })
  const inspect = useQuery({
    queryKey: ['inspect', id, device, theme, detail.data?.matte?.updatedAt],
    enabled: !!detail.data,
    retry: false,
    queryFn: () => ok(client.api.Admin.Photos[':id'].Inspect.$post({ param: { id }, json: { deviceId: device ?? undefined, theme } })),
  })
  const patch = useMutation({
    mutationFn: (json: { manual?: 'allow' | 'hide' | null; depthDisabled?: boolean }) => ok(client.api.Admin.Photos[':id'].$put({ param: { id }, json })),
    onSuccess: () => (toast.success('已更新'), refresh(), inspect.refetch()),
    onError: (e) => toast.error(errText(e)),
  })
  const recompute = useMutation({
    mutationFn: () => ok(client.api.Admin.Photos[':id'].Recompute.$post({ param: { id }, json: { matte: true } })),
    onSuccess: () => {
      toast.success('已清除遮罩與版面，正在重新計算')
      setTimeout(refresh, 4000)
    },
    onError: (e) => toast.error(errText(e)),
  })

  const d = detail.data
  return (
    <>
      <DialogHeader>
        <DialogTitle>{d?.name ?? '照片'}</DialogTitle>
        <DialogDescription>
          {d ? `${d.width ?? '?'}×${d.height ?? '?'}${d.city ? ` · ${d.city}` : ''}${d.isEdited ? ' · 已在 Immich 編輯' : ''}` : '載入中'}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="relative overflow-hidden rounded-lg border bg-black">
          <AuthedImage path={`/api/Admin/Photos/${id}/Thumbnail?size=preview`} alt="照片" className="aspect-auto" />
          {showMatte && d?.matte?.status === 'ready' && (
            <div className="absolute inset-0 bg-black">
              <AuthedImage path={`/api/Admin/Photos/${id}/Matte`} cacheKey={d.matte.updatedAt} alt="去背遮罩" className="aspect-auto h-full" />
            </div>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={d?.matte?.status === 'ready' ? 'default' : 'outline'}>{d?.matte ? (d.matte.status === 'ready' ? `遮罩 ${d.matte.modelVersion}` : '去背失敗') : '尚無遮罩'}</Badge>
            {d?.analysis?.depthDisabled && <Badge variant="outline">景深已停用</Badge>}
          </div>
          {d?.matte?.error && <p className="text-sm text-destructive">{d.matte.error}</p>}
          <Field orientation="horizontal">
            <Switch checked={showMatte} onCheckedChange={setShowMatte} />
            <FieldLabel>顯示遮罩（白色為人物）</FieldLabel>
          </Field>

          <div className="flex flex-col gap-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">時鐘遮擋檢查</span>
              <DeviceSelect value={device} onChange={setDeviceId} />
            </div>
            <ToggleGroup type="single" size="sm" variant="outline" value={theme} onValueChange={(v) => v && setTheme(v as typeof theme)}>
              <ToggleGroupItem value="lockscreen">{THEME_NAMES.lockscreen}</ToggleGroupItem>
              <ToggleGroupItem value="cover">{THEME_NAMES.cover}</ToggleGroupItem>
            </ToggleGroup>
            {inspect.isFetching ? (
              <Spinner />
            ) : inspect.isError ? (
              <Alert variant="destructive">
                <AlertTitle>無法檢查</AlertTitle>
                <AlertDescription>{errText(inspect.error)}</AlertDescription>
              </Alert>
            ) : inspect.data ? (
              <div className="flex flex-col gap-1 text-sm">
                <div>
                  <Badge variant={inspect.data.occluded ? 'default' : 'secondary'}>{inspect.data.occluded ? '人物遮住時鐘' : '時鐘在最上層'}</Badge>
                </div>
                {inspect.data.reason && <p className="text-muted-foreground">原因：{inspect.data.reason}</p>}
                {inspect.data.stats && (
                  <dl className="grid grid-cols-2 gap-x-3 text-xs text-muted-foreground">
                    {Object.entries(inspect.data.stats).map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt>{k}</dt>
                        <dd className="tabular-nums">{typeof v === 'number' ? v.toFixed(3) : String(v)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={recompute.isPending} onClick={() => recompute.mutate()}>
              <RefreshCwIcon data-icon="inline-start" />
              重算遮罩
            </Button>
            <Button variant="outline" size="sm" onClick={() => patch.mutate({ depthDisabled: !d?.analysis?.depthDisabled })}>
              {d?.analysis?.depthDisabled ? '啟用景深' : '停用景深'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => (patch.mutate({ manual: d?.analysis?.manual === 'hide' ? null : 'hide' }), onClose())}>
              {d?.analysis?.manual === 'hide' ? '取消隱藏' : '隱藏這張照片'}
            </Button>
          </div>
        </div>
      </div>
    </>
  )
}
