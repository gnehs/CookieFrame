import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { EyeIcon, EyeOffIcon, RefreshCwIcon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { DeviceSelect, useDevices } from '@/components/device-select'
import { MatteCompare } from '@/components/matte-compare'
import { errText, LoadError } from '@/components/page'
import { REASON_LABEL } from '@/components/photo-grid'
import { SwitchRow } from '@/components/switch-row'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { client, ok, THEME_NAMES } from '@/lib/api'

/** One photo: its matte, whether it may play, and whether the subject covers the clock. */
export function PhotoDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  return (
    <Dialog open={!!id} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-4xl">{id && <Detail id={id} />}</DialogContent>
    </Dialog>
  )
}

const usePhoto = (id: string) => useQuery({ queryKey: ['photo', id], queryFn: () => ok(client.api.Admin.Photos[':id'].$get({ param: { id } })) })
type Photo = NonNullable<ReturnType<typeof usePhoto>['data']>

function Detail({ id }: { id: string }) {
  const q = usePhoto(id)
  const p = q.data
  const facts = p ? [p.width && p.height ? `${p.width} × ${p.height}` : null, p.city, p.takenAt?.slice(0, 10).replaceAll('-', '/'), p.isEdited ? '已在 Immich 編輯' : null].filter(Boolean) : []
  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-all">{p?.name || '照片'}</DialogTitle>
        <DialogDescription>{facts.join('，')}</DialogDescription>
      </DialogHeader>
      {p ? <PhotoBody p={p} /> : q.isError ? <LoadError error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton className="h-80 w-full" />}
    </>
  )
}

function PhotoBody({ p }: { p: Photo }) {
  const id = p.assetId
  const qc = useQueryClient()
  const refresh = () => Promise.all(['photo', 'photos-recent', 'photos-filtered', 'inspect'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  const patch = useMutation({
    mutationFn: (json: { manual?: 'allow' | 'hide' | null; depthDisabled?: boolean }) => ok(client.api.Admin.Photos[':id'].$put({ param: { id }, json })),
    onSuccess: refresh,
    onError: (e) => toast.error(errText(e)),
  })
  const recompute = useMutation({
    mutationFn: () => ok(client.api.Admin.Photos[':id'].Recompute.$post({ param: { id }, json: { matte: true } })),
    onSuccess: () => {
      toast.success('正在重新去背，完成後會更新')
      setTimeout(refresh, 4000)
    },
    onError: (e) => toast.error(errText(e)),
  })
  const a = p.analysis
  const hidden = a?.manual === 'hide'
  const released = a?.manual === 'allow'
  const ready = p.matte?.status === 'ready'
  const verdict = hidden ? '你隱藏了這張照片' : released ? '你放行了這張照片' : a?.reason ? `因為${REASON_LABEL[a.reason] ?? a.reason}而不播放` : '會播放'

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        <MatteCompare id={id} matteVersion={ready ? p.matte!.updatedAt : null} ratio={p.width && p.height ? p.width / p.height : 1.5} />
        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>{ready ? '左右拖曳比較照片和遮罩。' : p.matte ? `去背失敗：${p.matte.error ?? '原因不明'}` : '這張照片還沒有去背。'}</span>
          <Button variant="ghost" size="sm" disabled={recompute.isPending} onClick={() => recompute.mutate()}>
            {recompute.isPending ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
            {ready ? '重新去背' : '去背'}
          </Button>
        </div>
      </div>

      <div className="flex min-w-0 flex-col divide-y [&>*]:py-5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
        <section className="flex flex-col items-start gap-3">
          <div>
            <h3 className="text-sm font-semibold">播放</h3>
            <p className="text-sm text-muted-foreground">
              {verdict}
              {a?.naturalReason === 'blurry' && a.blurScore != null && `（清晰度 ${a.blurScore.toFixed(1)}，門檻 ${p.thresholds.blurVariance}）`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {hidden || released ? (
              <Button variant="outline" size="sm" disabled={patch.isPending} onClick={() => patch.mutate({ manual: null })}>
                {hidden ? '取消隱藏' : '取消放行'}
              </Button>
            ) : (
              <>
                {a?.reason && (
                  <Button size="sm" disabled={patch.isPending} onClick={() => patch.mutate({ manual: 'allow' })}>
                    <EyeIcon data-icon="inline-start" />
                    放行這張照片
                  </Button>
                )}
                <Button variant="outline" size="sm" disabled={patch.isPending} onClick={() => patch.mutate({ manual: 'hide' })}>
                  <EyeOffIcon data-icon="inline-start" />
                  隱藏這張照片
                </Button>
              </>
            )}
          </div>
        </section>
        <SwitchRow label="景深" description="讓人物遮住部分時鐘。" checked={!a?.depthDisabled} disabled={patch.isPending} onChange={(v) => patch.mutate({ depthDisabled: !v })} />
        <ClockCheck id={id} matteVersion={p.matte?.updatedAt ?? null} />
      </div>
    </div>
  )
}

const STATS: Record<string, string> = { subject: '人物佔畫面', overall: '時鐘被遮住', worstGlyph: '遮最多的數字', worstTopHalf: '數字上半部被遮', semi: '半透明邊緣' }

function ClockCheck({ id, matteVersion }: { id: string; matteVersion: string | null }) {
  const { data } = useDevices()
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const [theme, setTheme] = useState<'lockscreen' | 'cover'>('lockscreen')
  const device = deviceId ?? data?.devices.find((d) => !d.archived)?.id ?? null
  const q = useQuery({
    queryKey: ['inspect', id, device, theme, matteVersion],
    enabled: !!data,
    retry: false,
    queryFn: () => ok(client.api.Admin.Photos[':id'].Inspect.$post({ param: { id }, json: { deviceId: device ?? undefined, theme } })),
  })
  const r = q.data
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">時鐘會被遮住嗎？</h3>
      <div className="flex flex-wrap gap-2">
        <DeviceSelect value={device} onChange={setDeviceId} />
        <ToggleGroup type="single" variant="outline" aria-label="主題" value={theme} onValueChange={(v) => v && setTheme(v as typeof theme)}>
          <ToggleGroupItem value="lockscreen">{THEME_NAMES.lockscreen}</ToggleGroupItem>
          <ToggleGroupItem value="cover">{THEME_NAMES.cover}</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div aria-live="polite" className="min-h-36 text-sm">
        {q.isError ? (
          <p className="text-destructive">無法檢查：{errText(q.error)}</p>
        ) : !r ? (
          <Spinner />
        ) : (
          <div className="flex flex-col gap-3">
            <p>
              <span className="font-medium">{r.occluded ? '會，人物遮住部分時鐘。' : '不會，時鐘在最上層。'}</span>
              {r.reason && <span className="text-muted-foreground">{r.reason}。</span>}
            </p>
            {r.stats && (
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-muted-foreground">
                {Object.entries(STATS).map(([k, label]) =>
                  r.stats![k] === undefined ? null : (
                    <div key={k} className="contents">
                      <dt>{label}</dt>
                      <dd className="text-right tabular-nums">{Math.round(r.stats![k]! * 100)}%</dd>
                    </div>
                  ),
                )}
              </dl>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
