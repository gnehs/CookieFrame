import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRightIcon, CircleCheckIcon, CircleMinusIcon, CircleXIcon, DownloadIcon, PauseIcon, PlayIcon, RefreshCwIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Confirm } from '@/components/confirm'
import { errText, fmtBytes, fmtCount, LoadError, Page, PageHeader, Section } from '@/components/page'
import { SaveBar } from '@/components/save-bar'
import { SwitchRow } from '@/components/switch-row'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { WeatherSection } from '@/components/weather-section'
import { client, downloadExport, ok, PERMISSION_NAMES } from '@/lib/api'
import { cn } from '@/lib/utils'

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
    onError: (e) => toast.error(errText(e)),
  })
  const clear = useMutation({
    mutationFn: () => ok(client.api.Admin.Cache.$delete()),
    onSuccess: () => (toast.success('已清除快取'), qc.invalidateQueries({ queryKey: ['system'] })),
    onError: (e) => toast.error(errText(e)),
  })

  const s = sys.data
  if (!s || !cf.data) {
    const failed = [sys, cf].find((q) => q.isError)
    return (
      <Page>
        <PageHeader title="系統" />
        {failed ? <LoadError error={failed.error} onRetry={() => (void sys.refetch(), void cf.refetch())} /> : <Skeleton className="h-64 w-full" />}
      </Page>
    )
  }
  const j = s.jobs
  const m = s.matting
  return (
    <Page className="flex-1">
      <PageHeader
        title="系統"
        description={`CookieFrame ${s.version}，時區 ${s.timeZone}`}
        actions={
          <Button variant="outline" onClick={() => downloadExport().catch((e) => toast.error(errText(e)))}>
            <DownloadIcon data-icon="inline-start" />
            匯出設定
          </Button>
        }
      />

      <Section
        title="Immich"
        description="缺少的權限只會停用對應的功能，不影響播放。"
        actions={
          <Button variant="outline" size="sm" onClick={() => recheck.mutate()} disabled={recheck.isPending}>
            {recheck.isPending ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
            重新檢查
          </Button>
        }
      >
        {immich.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : !immich.data ? (
          <LoadError error={immich.error} onRetry={() => void immich.refetch()} />
        ) : immich.data.accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            還沒有帳號。
            <Link to="/library" className="font-medium text-foreground underline underline-offset-4">
              新增 Immich 帳號
            </Link>
          </p>
        ) : (
          <ul className="flex flex-col gap-6">
            {immich.data.accounts.map((a) => {
              const problem = a.error ?? (a.support?.kind === 'rejected' ? a.support.reason : null)
              return (
                <li key={a.url} className="flex flex-col gap-2 text-sm">
                  <p className="font-medium break-all">{a.url}</p>
                  {problem ? (
                    <Status tone="bad">{problem}</Status>
                  ) : (
                    <Status tone={a.support?.kind === 'unverified' ? 'warn' : 'good'}>
                      {a.version ? `已連上 v${a.version}` : '已連上'}
                      {a.support?.kind === 'unverified' && '，這個版本尚未驗證'}
                    </Status>
                  )}
                  {!problem && a.missing.length === 0 && <Status tone="good">權限完整</Status>}
                  {a.missing.length > 0 && (
                    <>
                      <Status tone="warn">缺少 {a.missing.length} 項權限</Status>
                      <ul className="ml-6 flex flex-col gap-0.5 text-muted-foreground">
                        {a.missing.map((id) => (
                          <li key={id}>
                            <span className="font-medium text-foreground">{id}</span> {PERMISSION_NAMES[id]}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      <WeatherSection />

      <Section
        title="背景處理"
        description="分析照片並去背，讓時鐘能躲到人物後面。"
        actions={
          <Button variant="outline" size="sm" disabled={pause.isPending} onClick={() => pause.mutate(j.paused)}>
            {j.paused ? <PlayIcon data-icon="inline-start" /> : <PauseIcon data-icon="inline-start" />}
            {j.paused ? '繼續處理' : '暫停處理'}
          </Button>
        }
      >
        <div className="flex flex-col gap-5 text-sm">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <Figure label="待處理" value={j.queue.pending + j.queue.waiting + m.queued} />
            <Figure label="已分析" value={j.analyzed} />
            <Figure label="已去背" value={j.mattes.ready} />
            <Figure label="去背失敗" value={j.mattes.failed} />
          </dl>
          <div className="flex flex-col gap-2">
            {j.paused && <Status tone="warn">已暫停</Status>}
            {!m.enabled ? (
              <Status tone="off">去背已停用</Status>
            ) : m.lastError ? (
              <Status tone="bad">去背失敗：{m.lastError}。相框仍會播放，時鐘改放最上層。</Status>
            ) : (
              <Status tone="good">
                去背正常{m.device && `，使用 ${m.device === 'cuda' ? 'GPU' : 'CPU'}`}
                {m.loaded ? '，模型在記憶體中' : '，需要時才載入模型'}
              </Status>
            )}
            {m.cudaError && <Status tone="warn">無法使用 GPU，已改用 CPU：{m.cudaError}</Status>}
          </div>
          {j.failed.length > 0 && (
            <details className="group">
              <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                <ChevronRightIcon className="size-4 transition-transform duration-150 group-open:rotate-90" />
                最近失敗的工作（{j.failed.length}）
              </summary>
              <ul className="mt-2 flex flex-col gap-1.5 pl-5 text-muted-foreground">
                {j.failed.map((f) => (
                  <li key={f.kind + f.key} className="break-words">
                    {f.kind === 'matte' ? '去背' : '分析'} {f.key}：{f.error}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="text-muted-foreground">模型：{m.modelVersion}</p>
        </div>
      </Section>

      <Section
        title="快取"
        description="超過上限時，會先刪除最久沒用到的檔案。"
        actions={
          <Confirm title="要清除快取嗎？" description="照片和去背遮罩會重新下載與計算，這段時間換照片會比較慢。設定不受影響。" action="清除快取" onConfirm={() => clear.mutate()}>
            <Button variant="outline" size="sm" disabled={clear.isPending}>
              {clear.isPending ? <Spinner data-icon="inline-start" /> : <Trash2Icon data-icon="inline-start" />}
              清除快取
            </Button>
          </Confirm>
        }
      >
        <div className="flex flex-col gap-2.5">
          <p className="text-sm text-muted-foreground">
            <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">{fmtBytes(s.cache.usedBytes)}</span> / {fmtBytes(s.cache.maxBytes)}，{fmtCount(s.cache.fileCount)} 個檔案
          </p>
          <Progress aria-label="快取用量" value={Math.min(100, (s.cache.usedBytes / s.cache.maxBytes) * 100)} />
        </div>
      </Section>

      <SettingsForm key={JSON.stringify(cf.data)} cf={cf.data} />
    </Page>
  )
}

const TONES = { good: [CircleCheckIcon, 'text-live'], warn: [TriangleAlertIcon, 'text-attention'], bad: [CircleXIcon, 'text-destructive'], off: [CircleMinusIcon, 'text-muted-foreground'] } as const

function Status({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  const [Icon, color] = TONES[tone]
  return (
    <p className="flex gap-2">
      <Icon className={cn('mt-0.5 size-4 shrink-0', color)} />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  )
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tracking-tight tabular-nums">{fmtCount(value)}</dd>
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
  const { errors, isDirty } = form.formState
  const submit = form.handleSubmit((f) => save.mutate(f))
  return (
    <>
      <Section title="去背與快取設定">
        <form onSubmit={submit} noValidate className="flex max-w-xl flex-col gap-5">
          <div className="-mt-3 divide-y">
            <SwitchRow label="去背" description="停用後，時鐘一律在最上層。" checked={form.watch('enabled')} onChange={(v) => form.setValue('enabled', v, { shouldDirty: true })} />
            <SwitchRow label="提前準備下一張" description="換照片時不必等去背。" checked={form.watch('prefetch')} onChange={(v) => form.setValue('prefetch', v, { shouldDirty: true })} />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field data-invalid={!!errors.idle}>
              <FieldLabel htmlFor="mi">閒置幾秒後釋放模型</FieldLabel>
              <Input id="mi" type="number" min={1} aria-invalid={!!errors.idle} {...form.register('idle', { valueAsNumber: true })} />
              <FieldError errors={[errors.idle]} />
            </Field>
            <Field data-invalid={!!errors.maxGB}>
              <FieldLabel htmlFor="mg">快取上限（GB）</FieldLabel>
              <Input id="mg" type="number" min={0} step="any" aria-invalid={!!errors.maxGB} {...form.register('maxGB', { valueAsNumber: true })} />
              <FieldError errors={[errors.maxGB]} />
            </Field>
          </div>
        </form>
      </Section>
      <SaveBar dirty={isDirty} saving={save.isPending} onSave={() => void submit()} onDiscard={() => form.reset()} />
    </>
  )
}
