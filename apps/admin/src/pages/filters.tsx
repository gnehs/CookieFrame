import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { errText, PageHeader } from '@/components/page'
import { PhotoGrid, REASON_LABEL } from '@/components/photo-grid'
import { PhotoDetail } from '@/pages/depth'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { client, ok } from '@/lib/api'

const FILTERS = [
  ['Screenshots', '截圖'],
  ['Documents', '收據、文件'],
  ['Blurry', '模糊'],
  ['Bursts', '連拍'],
] as const

export function FiltersPage() {
  const qc = useQueryClient()
  const [reason, setReason] = useState<'all' | 'hidden' | 'screenshot' | 'document' | 'blurry' | 'burst' | 'released'>('all')
  const [open, setOpen] = useState<string | null>(null)
  const [limit, setLimit] = useState(60)
  const settings = useQuery({ queryKey: ['cf-settings'], queryFn: () => ok(client.api.Admin.System.Settings.$get()) })
  const list = useQuery({ queryKey: ['photos-filtered', reason, limit], queryFn: () => ok(client.api.Admin.Photos.$get({ query: { reason, limit: String(limit) } })), staleTime: 0 })

  const toggle = useMutation({
    mutationFn: (patch: Record<string, boolean>) => ok(client.api.Admin.System.Settings.$put({ json: { Filters: { ...settings.data!.Filters, ...patch } } })),
    onSuccess: () => {
      toast.success('已更新過濾設定')
      qc.invalidateQueries({ queryKey: ['cf-settings'] })
      qc.invalidateQueries({ queryKey: ['photos-filtered'] })
    },
    onError: (e) => toast.error(errText(e)),
  })
  const release = useMutation({
    mutationFn: ({ id, manual }: { id: string; manual: 'allow' | null }) => ok(client.api.Admin.Photos[':id'].$put({ param: { id }, json: { manual } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['photos-filtered'] }),
    onError: (e) => toast.error(errText(e)),
  })
  const counts = list.data?.counts ?? {}

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="過濾" description="每張照片分析一次，可逐項開關。已選為最愛的照片不過濾。" />
      <Card>
        <CardHeader>
          <CardTitle>過濾項目</CardTitle>
          <CardDescription>已分析 {list.data?.analyzed ?? '…'} 張照片。</CardDescription>
        </CardHeader>
        <CardContent>
          {settings.data ? (
            <FieldGroup className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {FILTERS.map(([k, label]) => (
                <Field key={k} orientation="horizontal">
                  <Switch checked={settings.data.Filters[k]} onCheckedChange={(v) => toggle.mutate({ [k]: v })} />
                  <FieldLabel>{label}</FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          ) : (
            <Skeleton className="h-8 w-full" />
          )}
        </CardContent>
      </Card>

      <Tabs value={reason} onValueChange={(v) => (setReason(v as typeof reason), setLimit(60))}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="all">全部排除</TabsTrigger>
          {(['screenshot', 'document', 'blurry', 'burst', 'hidden', 'released'] as const).map((r) => (
            <TabsTrigger key={r} value={r}>
              {REASON_LABEL[r]}
              {counts[r] ? `（${counts[r]}）` : ''}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {list.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : list.data!.items.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>沒有符合的照片</EmptyTitle>
            <EmptyDescription>相框播放並分析照片後，被排除的會列在這裡。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          <PhotoGrid items={list.data!.items} onOpen={setOpen} />
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            共 {list.data!.total} 張，顯示 {list.data!.items.length} 張
            {list.data!.total > list.data!.items.length && (
              <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + 60)}>
                顯示更多
              </Button>
            )}
            {reason !== 'released' && reason !== 'hidden' && list.data!.items[0] && (
              <span>點照片可放行、隱藏或查看遮罩</span>
            )}
          </div>
        </div>
      )}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl">
          {open && <FilterDetail id={open} onClose={() => setOpen(null)} onRelease={(manual) => release.mutate({ id: open, manual })} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function FilterDetail({ id, onClose, onRelease }: { id: string; onClose: () => void; onRelease: (m: 'allow' | null) => void }) {
  const info = useQuery({ queryKey: ['photo', id], queryFn: () => ok(client.api.Admin.Photos[':id'].$get({ param: { id } })) })
  const a = info.data?.analysis
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {a?.reason && <span>排除原因：{REASON_LABEL[a.reason]}</span>}
        {a?.blurScore != null && <span className="text-muted-foreground">清晰度 {a.blurScore.toFixed(1)}（門檻 {info.data?.thresholds.blurVariance}）</span>}
        <Button size="sm" onClick={() => (onRelease(a?.manual === 'allow' ? null : 'allow'), onClose())}>
          {a?.manual === 'allow' ? '取消放行' : '放行這張照片'}
        </Button>
      </div>
      <PhotoDetail id={id} onClose={onClose} />
    </div>
  )
}
