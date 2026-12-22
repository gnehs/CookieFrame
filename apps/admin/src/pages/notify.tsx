import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellIcon, CopyIcon, EyeIcon, EyeOffIcon, KeyRoundIcon, SendIcon, XIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { z } from 'zod'
import { Confirm } from '@/components/confirm'
import { deviceName, useDevices } from '@/components/device-select'
import { errText, LoadError, Page, PageHeader, Section } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { client, ok } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { cn } from '@/lib/utils'

const TestForm = z.object({
  title: z.string().min(1, '請輸入標題').max(40, '最多 40 字'),
  message: z.string().max(120, '最多 120 字'),
  durationSec: z.number().min(5, '至少 5 秒').max(600, '最多 600 秒'),
  priority: z.enum(['normal', 'high']),
  device: z.string(),
})
type TestForm = z.infer<typeof TestForm>

const TOKEN_PLACEHOLDER = '你的權杖'
const snippet = (token: string) => `rest_command:
  cookieframe_notify:
    url: "${location.origin}/api/Notify"
    method: POST
    headers:
      Authorization: "Bearer ${token}"
    content_type: "application/json"
    payload: >
      {{ {"title": title, "message": message, "tag": tag,
          "durationSec": duration | default(30)} | tojson }}`

export function NotifyPage() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['notify'], queryFn: () => ok(client.api.Admin.Notify.$get()), refetchInterval: 5000 })
  const { data: devices } = useDevices()
  const [hosts, setHosts] = useState('')
  const [reveal, setReveal] = useState(false)
  useEffect(() => {
    if (q.data) setHosts(q.data.imageHosts.join('\n'))
  }, [q.data?.imageHosts.join('\n')])

  const refresh = () => qc.invalidateQueries({ queryKey: ['notify'] })
  const genToken = useMutation({ mutationFn: () => ok(client.api.Admin.Notify.Token.$post()), onSuccess: () => (toast.success('已產生新的權杖，舊權杖立即失效'), refresh()), onError: (e) => toast.error(errText(e)) })
  const delToken = useMutation({ mutationFn: () => ok(client.api.Admin.Notify.Token.$delete()), onSuccess: () => (toast.success('已停用通知端點'), refresh()), onError: (e) => toast.error(errText(e)) })
  const saveHosts = useMutation({
    mutationFn: () => ok(client.api.Admin.Notify.ImageHosts.$put({ json: { hosts: hosts.split('\n') } })),
    onSuccess: () => (toast.success('已儲存圖片主機白名單'), refresh()),
    onError: (e) => toast.error(errText(e)),
  })
  const dismiss = useMutation({ mutationFn: (tag: string) => ok(client.api.Admin.Notify.Active[':tag'].$delete({ param: { tag } })), onSuccess: refresh, onError: (e) => toast.error(errText(e)) })

  const form = useForm<TestForm>({ resolver: zodResolver(TestForm), defaultValues: { title: '測試通知', message: '這是一則來自後台的測試通知', durationSec: 20, priority: 'normal', device: 'all' } })
  const send = useMutation({
    mutationFn: (f: TestForm) =>
      ok(client.api.Admin.Notify.Test.$post({ json: { title: f.title, message: f.message || undefined, durationSec: f.durationSec, priority: f.priority, devices: f.device === 'all' ? [] : [f.device] } })),
    onSuccess: () => (toast.success('已送出，相框會立即顯示'), refresh()),
    onError: (e) => toast.error(errText(e)),
  })
  if (!q.data)
    return (
      <Page>
        <PageHeader title="通知" />
        {q.isError ? <LoadError error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton className="h-64 w-full" />}
      </Page>
    )
  const { errors } = form.formState
  const { token: savedToken, tokenSet, active, imageHosts } = q.data
  const targets = (devices?.devices ?? []).filter((d) => !d.archived)
  return (
    <Page>
      <PageHeader title="通知" description="讓 Home Assistant 或其他系統在相框上顯示通知卡，例如門鈴、洗衣機或快遞。" />

      <Section title="傳送測試" description="直接顯示在相框上，不需要權杖。">
        <form onSubmit={form.handleSubmit((f) => send.mutate(f))} noValidate className="flex max-w-xl flex-col gap-5">
          <Field data-invalid={!!errors.title}>
            <FieldLabel htmlFor="t">標題</FieldLabel>
            <Input id="t" aria-invalid={!!errors.title} {...form.register('title')} />
            <FieldError errors={[errors.title]} />
          </Field>
          <Field data-invalid={!!errors.message}>
            <FieldLabel htmlFor="m">內容</FieldLabel>
            <Input id="m" aria-invalid={!!errors.message} {...form.register('message')} />
            <FieldError errors={[errors.message]} />
          </Field>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="target">相框</FieldLabel>
              <Controller
                control={form.control}
                name="device"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="target">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="all">全部相框</SelectItem>
                        {targets.map((d) => (
                          <SelectItem key={d.id} value={d.id}>
                            {deviceName(d)}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field>
              <FieldLabel id="priority">優先度</FieldLabel>
              <Controller
                control={form.control}
                name="priority"
                render={({ field }) => (
                  <ToggleGroup type="single" variant="outline" aria-labelledby="priority" value={field.value} onValueChange={(v) => v && field.onChange(v)} className="w-full">
                    <ToggleGroupItem value="normal" className="flex-1">
                      一般
                    </ToggleGroupItem>
                    <ToggleGroupItem value="high" className="flex-1">
                      高
                    </ToggleGroupItem>
                  </ToggleGroup>
                )}
              />
            </Field>
            <Field data-invalid={!!errors.durationSec}>
              <FieldLabel htmlFor="d">顯示秒數</FieldLabel>
              <Input id="d" type="number" min={5} max={600} aria-invalid={!!errors.durationSec} {...form.register('durationSec', { valueAsNumber: true })} />
              <FieldError errors={[errors.durationSec]} />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" disabled={send.isPending}>
              {send.isPending ? <Spinner data-icon="inline-start" /> : <SendIcon data-icon="inline-start" />}
              傳送
            </Button>
            <p className="text-sm text-muted-foreground">高優先度在夜間時段也會顯示。</p>
          </div>
        </form>
        {active.length > 0 && (
          <div className="mt-8 max-w-xl">
            <h3 className="mb-2 text-sm font-semibold">正在顯示</h3>
            <ul className="divide-y border-y">
              {active.map((n) => (
                <li key={n.id} className="flex min-h-13 items-center gap-3 py-2 text-sm">
                  <BellIcon className={cn('size-4 shrink-0', n.priority === 'high' ? 'text-attention' : 'text-muted-foreground')} />
                  <p className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{n.title}</span>
                    {n.priority === 'high' && <span className="text-attention">（高優先度）</span>}
                    <span className="ml-2 text-muted-foreground">{n.message}</span>
                  </p>
                  {n.tag && (
                    <Button variant="ghost" size="icon" title="收起" aria-label={`收起通知「${n.title}」`} onClick={() => dismiss.mutate(n.tag!)}>
                      <XIcon />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <Section title="權杖" description={tokenSet ? '其他系統用它來傳送通知。請當成密碼保管。' : '產生權杖後，其他系統才能傳送通知。'}>
        <div className="flex max-w-xl flex-col gap-3">
          {tokenSet && (
            <div className="flex gap-2">
              <Input readOnly aria-label="通知權杖" type={reveal ? 'text' : 'password'} autoComplete="off" value={savedToken ?? ''} onFocus={(e) => e.target.select()} />
              <Button variant="outline" size="icon" title={reveal ? '隱藏' : '顯示'} aria-label={reveal ? '隱藏權杖' : '顯示權杖'} onClick={() => setReveal(!reveal)}>
                {reveal ? <EyeOffIcon /> : <EyeIcon />}
              </Button>
              <Button variant="outline" size="icon" title="複製" aria-label="複製權杖" onClick={() => copyText(savedToken ?? '')}>
                <CopyIcon />
              </Button>
            </div>
          )}
          <div className="flex gap-2">
            {tokenSet ? (
              <>
                <Confirm title="要產生新的權杖嗎？" description="現在的權杖會立即失效。使用它的系統要換成新的，才能繼續傳送通知。" action="產生新的權杖" onConfirm={() => genToken.mutate()}>
                  <Button variant="outline" size="sm" disabled={genToken.isPending}>
                    <KeyRoundIcon data-icon="inline-start" />
                    重新產生
                  </Button>
                </Confirm>
                <Confirm title="要停用外部通知嗎？" description="權杖會被刪除，其他系統無法再傳送通知。之後可以產生新的權杖。" action="停用" onConfirm={() => delToken.mutate()}>
                  <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={delToken.isPending}>
                    停用
                  </Button>
                </Confirm>
              </>
            ) : (
              <Button onClick={() => genToken.mutate()} disabled={genToken.isPending}>
                <KeyRoundIcon data-icon="inline-start" />
                產生權杖
              </Button>
            )}
          </div>
        </div>
      </Section>

      <Section
        title="Home Assistant"
        description="貼到 configuration.yaml，再重新啟動 Home Assistant。"
        actions={
          <Button variant="outline" size="sm" onClick={() => copyText(snippet(savedToken ?? TOKEN_PLACEHOLDER))}>
            <CopyIcon data-icon="inline-start" />
            複製設定
          </Button>
        }
      >
        <pre tabIndex={0} aria-label="Home Assistant 設定" className="overflow-x-auto rounded-xl bg-muted p-4 font-mono text-[0.8125rem]/relaxed outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {snippet(savedToken && !reveal ? '••••••••' : (savedToken ?? TOKEN_PLACEHOLDER))}
        </pre>
      </Section>

      <Section title="圖片來源" description="通知的附圖只能來自這些主機。每行一個，可以加上連接埠。">
        <div className="flex max-w-xl flex-col items-start gap-3">
          <Textarea aria-label="允許的圖片主機" rows={3} spellCheck={false} value={hosts} onChange={(e) => setHosts(e.target.value)} placeholder={'homeassistant.local:8123\ncamera.lan'} />
          <Button variant="outline" size="sm" onClick={() => saveHosts.mutate()} disabled={saveHosts.isPending || hosts === imageHosts.join('\n')}>
            儲存主機清單
          </Button>
        </div>
      </Section>
    </Page>
  )
}
