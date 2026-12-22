import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CopyIcon, KeyRoundIcon, SendIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { z } from 'zod'
import { useDevices } from '@/components/device-select'
import { errText, PageHeader } from '@/components/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { client, ok } from '@/lib/api'

const TestForm = z.object({
  title: z.string().min(1, '請輸入標題').max(40, '最多 40 字'),
  message: z.string().max(120, '最多 120 字'),
  durationSec: z.number().min(5, '至少 5 秒').max(600, '最多 600 秒'),
  priority: z.enum(['normal', 'high']),
  device: z.string(),
})
type TestForm = z.infer<typeof TestForm>

export function NotifyPage() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['notify'], queryFn: () => ok(client.api.Admin.Notify.$get()), refetchInterval: 5000 })
  const { data: devices } = useDevices()
  const [hosts, setHosts] = useState('')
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
  const dismiss = useMutation({ mutationFn: (tag: string) => ok(client.api.Admin.Notify.Active[':tag'].$delete({ param: { tag } })), onSuccess: refresh })

  const form = useForm<TestForm>({ resolver: zodResolver(TestForm), defaultValues: { title: '測試通知', message: '這是一則來自後台的測試通知', durationSec: 20, priority: 'normal', device: 'all' } })
  const send = useMutation({
    mutationFn: (f: TestForm) =>
      ok(client.api.Admin.Notify.Test.$post({ json: { title: f.title, message: f.message || undefined, durationSec: f.durationSec, priority: f.priority, devices: f.device === 'all' ? [] : [f.device] } })),
    onSuccess: () => (toast.success('已送出，相框會立即顯示'), refresh()),
    onError: (e) => toast.error(errText(e)),
  })
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success('已複製'))
  const token = q.data?.token ?? 'YOUR_NOTIFY_TOKEN'
  const snippet = `rest_command:
  cookieframe_notify:
    url: "${location.origin}/api/Notify"
    method: POST
    headers:
      Authorization: "Bearer ${token}"
    content_type: "application/json"
    payload: >
      {{ {"title": title, "message": message, "tag": tag,
          "durationSec": duration | default(30)} | tojson }}`

  if (!q.data) return <Skeleton className="h-64 w-full" />
  const { errors } = form.formState
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="通知" description="Home Assistant 或其他系統可呼叫 POST /api/Notify，在相框上顯示通知卡" />

      <Card>
        <CardHeader>
          <CardTitle>通知權杖</CardTitle>
          <CardDescription>未設定權杖時，通知端點停用。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {q.data.tokenSet ? (
            <div className="flex gap-2">
              <Input readOnly value={q.data.token ?? ''} className="font-mono" />
              <Button variant="outline" size="icon" aria-label="複製權杖" onClick={() => copy(q.data!.token ?? '')}>
                <CopyIcon />
              </Button>
            </div>
          ) : (
            <Badge variant="secondary" className="w-fit">已停用</Badge>
          )}
        </CardContent>
        <CardFooter className="gap-2">
          <Button onClick={() => genToken.mutate()} disabled={genToken.isPending}>
            <KeyRoundIcon data-icon="inline-start" />
            {q.data.tokenSet ? '重新產生' : '產生權杖'}
          </Button>
          {q.data.tokenSet && (
            <Button variant="outline" onClick={() => delToken.mutate()}>
              停用
            </Button>
          )}
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>圖片主機白名單</CardTitle>
          <CardDescription>通知的 imageUrl 只允許這些主機（每行一個，可含連接埠），由伺服器代為下載。</CardDescription>
        </CardHeader>
        <CardContent>
          <Textarea rows={4} value={hosts} onChange={(e) => setHosts(e.target.value)} placeholder={'homeassistant.local:8123\ncamera.lan'} className="font-mono" />
        </CardContent>
        <CardFooter>
          <Button onClick={() => saveHosts.mutate()} disabled={saveHosts.isPending}>
            儲存
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <form onSubmit={form.handleSubmit((f) => send.mutate(f))}>
          <CardHeader>
            <CardTitle>測試通知</CardTitle>
            <CardDescription>直接在相框上顯示，不需要權杖。</CardDescription>
          </CardHeader>
          <CardContent className="py-4">
            <FieldGroup>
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
              <div className="grid gap-4 sm:grid-cols-3">
                <Field data-invalid={!!errors.durationSec}>
                  <FieldLabel htmlFor="d">顯示秒數</FieldLabel>
                  <Input id="d" type="number" aria-invalid={!!errors.durationSec} {...form.register('durationSec', { valueAsNumber: true })} />
                  <FieldError errors={[errors.durationSec]} />
                </Field>
                <Field>
                  <FieldLabel>優先度</FieldLabel>
                  <Controller control={form.control} name="priority" render={({ field }) => (
                    <ToggleGroup type="single" variant="outline" value={field.value} onValueChange={(v) => v && field.onChange(v)}>
                      <ToggleGroupItem value="normal">一般</ToggleGroupItem>
                      <ToggleGroupItem value="high">高</ToggleGroupItem>
                    </ToggleGroup>
                  )} />
                  <FieldDescription>高優先度可在夜間顯示。</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel>相框</FieldLabel>
                  <Controller control={form.control} name="device" render={({ field }) => (
                    <ToggleGroup type="single" variant="outline" value={field.value} onValueChange={(v) => v && field.onChange(v)} className="flex-wrap">
                      <ToggleGroupItem value="all">全部</ToggleGroupItem>
                      {(devices?.devices ?? []).filter((d) => !d.archived).map((d) => (
                        <ToggleGroupItem key={d.id} value={d.id}>
                          {d.name || d.clientIdentifier}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  )} />
                </Field>
              </div>
            </FieldGroup>
          </CardContent>
          <CardFooter>
            <Button type="submit" disabled={send.isPending}>
              {send.isPending ? <Spinner data-icon="inline-start" /> : <SendIcon data-icon="inline-start" />}
              送出測試通知
            </Button>
          </CardFooter>
        </form>
      </Card>

      {q.data.active.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>顯示中的通知</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {q.data.active.map((n) => (
              <div key={n.id} className="flex items-center gap-2 rounded-md border p-2 text-sm">
                <span className="font-medium">{n.title}</span>
                <span className="truncate text-muted-foreground">{n.message}</span>
                {n.priority === 'high' && <Badge>高</Badge>}
                {n.tag && (
                  <Button variant="ghost" size="icon" className="ml-auto" aria-label="收起通知" onClick={() => dismiss.mutate(n.tag!)}>
                    <Trash2Icon />
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Home Assistant 範例</CardTitle>
          <CardDescription>貼到 configuration.yaml。</CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{snippet}</pre>
        </CardContent>
        <CardFooter>
          <Button variant="outline" onClick={() => copy(snippet)}>
            <CopyIcon data-icon="inline-start" />
            複製
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
