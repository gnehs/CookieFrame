import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DownloadIcon, PauseIcon, PlayIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { errText, fmtBytes, PageHeader } from '@/components/page'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { client, downloadExport, ok } from '@/lib/api'

const PERMISSION: Record<string, string> = {
  'asset.read': '讀取照片',
  'asset.statistics': '照片統計',
  'asset.view': '檢視縮圖',
  'asset.download': '下載原圖（選用）',
  'memory.read': '回憶',
  'face.read': '人臉位置',
  'album.read': '相簿清單',
  'person.read': '人物清單',
  'tag.read': '標籤清單',
}

const MattingForm = z.object({
  enabled: z.boolean(),
  idle: z.number().int().positive('必須是正整數'),
  prefetch: z.boolean(),
  maxGB: z.number().positive('必須大於 0'),
})
type MattingForm = z.infer<typeof MattingForm>

export function SystemPage() {
  const qc = useQueryClient()
  const sys = useQuery({ queryKey: ['system'], queryFn: () => ok(client.api.Admin.System.$get()), refetchInterval: 5000 })
  const immich = useQuery({ queryKey: ['system-immich'], queryFn: () => ok(client.api.Admin.System.Immich.$get()), staleTime: 30_000 })
  const cf = useQuery({ queryKey: ['cf-settings'], queryFn: () => ok(client.api.Admin.System.Settings.$get()) })

  const recheck = useMutation({
    mutationFn: async () => {
      await ok(client.api.Admin.System.Check.$post())
      await Promise.all([immich.refetch(), sys.refetch()])
    },
    onSuccess: () => toast.success('已重新檢查'),
    onError: (e) => toast.error(errText(e)),
  })
  const pause = useMutation({
    mutationFn: (paused: boolean) => ok(paused ? client.api.Admin.Jobs.Resume.$post() : client.api.Admin.Jobs.Pause.$post()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['system'] }),
  })
  const clear = useMutation({
    mutationFn: () => ok(client.api.Admin.Cache.$delete()),
    onSuccess: () => (toast.success('已清除快取'), qc.invalidateQueries({ queryKey: ['system'] })),
    onError: (e) => toast.error(errText(e)),
  })

  const s = sys.data
  if (!s || !cf.data) return <Skeleton className="h-64 w-full" />
  const usedPct = Math.min(100, (s.cache.usedBytes / s.cache.maxBytes) * 100)
  const j = s.jobs
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="系統"
        description={`CookieFrame ${s.version} · 時區 ${s.timeZone} · 設定來源 ${s.settingsSource === 'file' ? '設定檔' : '資料庫'}`}
        actions={
          <>
            <Button variant="outline" onClick={() => recheck.mutate()} disabled={recheck.isPending}>
              {recheck.isPending ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
              重新檢查
            </Button>
            <Button variant="outline" onClick={() => downloadExport().catch((e) => toast.error(errText(e)))}>
              <DownloadIcon data-icon="inline-start" />
              匯出設定
            </Button>
          </>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Immich 版本與權限</CardTitle>
          <CardDescription>缺少選用權限時只停用對應功能，不影響播放。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {immich.isPending ? (
            <Skeleton className="h-16 w-full" />
          ) : (
            immich.data!.accounts.map((a) => (
              <div key={a.url} className="flex flex-col gap-2 rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{a.url}</span>
                  {a.version && <Badge variant="secondary">v{a.version}</Badge>}
                  {a.support?.kind === 'unverified' && <Badge variant="outline">尚未驗證</Badge>}
                  {a.support?.kind === 'rejected' && <Badge variant="destructive">版本過舊</Badge>}
                  {a.support && a.support.kind !== 'rejected' && a.missing.length === 0 && <Badge>權限完整</Badge>}
                </div>
                {a.error && <p className="text-destructive">{a.error}</p>}
                {a.support?.kind === 'rejected' && <p className="text-destructive">{a.support.reason}</p>}
                {a.missing.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-muted-foreground">缺少權限：</span>
                    {a.missing.map((m) => (
                      <Badge key={m} variant="destructive">
                        {m}（{PERMISSION[m] ?? m}）
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
          {immich.data?.accounts.length === 0 && <p className="text-sm text-muted-foreground">尚未設定 Immich 帳號</p>}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>去背</CardTitle>
            <CardDescription>{s.matting.modelVersion}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <div className="flex flex-wrap gap-2">
              {!s.matting.enabled ? <Badge variant="outline">已停用</Badge> : s.matting.lastError ? <Badge variant="destructive">不可用</Badge> : <Badge>正常</Badge>}
              {s.matting.device && <Badge variant="secondary">{s.matting.device === 'cuda' ? 'GPU（CUDA）' : 'CPU'}</Badge>}
              <Badge variant="outline">{s.matting.loaded ? '模型已載入' : '模型未載入，需要時才載入'}</Badge>
            </div>
            {s.matting.enabled && s.matting.lastError && (
              <Alert variant="destructive">
                <AlertTitle>去背失敗</AlertTitle>
                <AlertDescription>{s.matting.lastError}。相框仍會正常運作，時鐘改放最上層。</AlertDescription>
              </Alert>
            )}
            {s.matting.cudaError && <p className="text-muted-foreground">無法使用 GPU，已改用 CPU：{s.matting.cudaError}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>背景佇列</CardTitle>
            <CardDescription>照片過濾分析與去背</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">已分析 {j.analyzed} 張</Badge>
              <Badge variant="secondary">遮罩 {j.mattes.ready}</Badge>
              {j.mattes.failed > 0 && <Badge variant="destructive">去背失敗 {j.mattes.failed}</Badge>}
              <Badge variant="outline">
                佇列 {j.queue.pending + j.queue.waiting}／去背 {s.matting.queued}
              </Badge>
              {j.paused && <Badge>已暫停</Badge>}
            </div>
            {j.failed.map((f) => (
              <p key={f.kind + f.key} className="truncate text-xs text-destructive">
                {f.kind} {f.key}：{f.error}
              </p>
            ))}
          </CardContent>
          <CardFooter>
            <Button variant="outline" size="sm" onClick={() => pause.mutate(j.paused)}>
              {j.paused ? <PlayIcon data-icon="inline-start" /> : <PauseIcon data-icon="inline-start" />}
              {j.paused ? '繼續' : '暫停'}
            </Button>
          </CardFooter>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>快取</CardTitle>
          <CardDescription>
            {fmtBytes(s.cache.usedBytes)} / {fmtBytes(s.cache.maxBytes)} · {s.cache.fileCount} 個檔案。超過上限時刪除最久未用的檔案。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Progress value={usedPct} />
        </CardContent>
        <CardFooter>
          <Button variant="outline" size="sm" onClick={() => clear.mutate()} disabled={clear.isPending}>
            <Trash2Icon data-icon="inline-start" />
            清除快取
          </Button>
        </CardFooter>
      </Card>

      <SettingsForm key={JSON.stringify(cf.data)} cf={cf.data} />
    </div>
  )
}

function SettingsForm({ cf }: { cf: { Matting: { Enabled: boolean; IdleUnloadSeconds: number; Prefetch: boolean }; Cache: { MaxGB: number } } & Record<string, unknown> }) {
  const qc = useQueryClient()
  const form = useForm<MattingForm>({
    resolver: zodResolver(MattingForm),
    defaultValues: { enabled: cf.Matting.Enabled, idle: cf.Matting.IdleUnloadSeconds, prefetch: cf.Matting.Prefetch, maxGB: cf.Cache.MaxGB },
  })
  const save = useMutation({
    mutationFn: (f: MattingForm) => ok(client.api.Admin.System.Settings.$put({ json: { Matting: { Enabled: f.enabled, IdleUnloadSeconds: f.idle, Prefetch: f.prefetch }, Cache: { MaxGB: f.maxGB } } })),
    onSuccess: () => (toast.success('已儲存'), qc.invalidateQueries({ queryKey: ['cf-settings'] }), qc.invalidateQueries({ queryKey: ['system'] })),
    onError: (e) => toast.error(errText(e)),
  })
  const { errors } = form.formState
  return (
    <Card>
      <form onSubmit={form.handleSubmit((f) => save.mutate(f))}>
        <CardHeader>
          <CardTitle>去背與快取設定</CardTitle>
          <CardDescription>停用去背後，時鐘一律放最上層。</CardDescription>
        </CardHeader>
        <CardContent className="py-4">
          <FieldGroup>
            <Field orientation="horizontal">
              <Switch id="me" checked={form.watch('enabled')} onCheckedChange={(v) => form.setValue('enabled', v, { shouldDirty: true })} />
              <FieldLabel htmlFor="me">啟用去背</FieldLabel>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!errors.idle}>
                <FieldLabel htmlFor="mi">閒置多久釋放模型記憶體（秒）</FieldLabel>
                <Input id="mi" type="number" aria-invalid={!!errors.idle} {...form.register('idle', { valueAsNumber: true })} />
                <FieldError errors={[errors.idle]} />
              </Field>
              <Field data-invalid={!!errors.maxGB}>
                <FieldLabel htmlFor="mg">快取上限（GB）</FieldLabel>
                <Input id="mg" type="number" step="any" aria-invalid={!!errors.maxGB} {...form.register('maxGB', { valueAsNumber: true })} />
                <FieldError errors={[errors.maxGB]} />
              </Field>
            </div>
            <Field orientation="horizontal">
              <Switch checked={form.watch('prefetch')} onCheckedChange={(v) => form.setValue('prefetch', v, { shouldDirty: true })} />
              <FieldLabel>提前準備下一張的遮罩</FieldLabel>
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner data-icon="inline-start" />}
            儲存
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}
