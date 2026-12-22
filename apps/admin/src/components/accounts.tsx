import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronRightIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { errText, Section } from '@/components/page'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { client, legacy, ok, PERMISSION_NAMES, type AccountDto } from '@/lib/api'

const ALL_PERMISSIONS = Object.keys(PERMISSION_NAMES)

/** Applies `edit` to the stored accounts, read again first so that other changes are not overwritten. */
function useSaveAccounts(done: string, after: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (edit: (accounts: Partial<AccountDto>[]) => Partial<AccountDto>[]) => {
      const all = await legacy.getSettings()
      return legacy.putSettings({ ...all, Accounts: edit(all.Accounts) as AccountDto[] })
    },
    onSuccess: async (r) => {
      toast.success(done)
      r.warnings.forEach((w) => toast.warning(w))
      after()
      await qc.invalidateQueries()
    },
    onError: (e) => toast.error(errText(e)),
  })
}

export function Accounts({ accounts, onRemoved }: { accounts: AccountDto[]; onRemoved: () => void }) {
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const remove = useSaveAccounts('已移除帳號', onRemoved)
  const first = accounts.length === 0
  return (
    <Section
      title="Immich 帳號"
      description={first ? '新增帳號後，就能挑選要播放的照片。' : '可以加入多個帳號，照片會混合播放。'}
      actions={
        <Button size="sm" variant={first ? 'default' : 'outline'} onClick={() => setEditing('new')}>
          <PlusIcon data-icon="inline-start" />
          新增帳號
        </Button>
      }
    >
      {first ? (
        <p className="rounded-xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">還沒有帳號</p>
      ) : (
        <ul className="divide-y border-y">
          {accounts.map((a, i) => (
            <li key={i} className="flex items-center gap-1 py-2">
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.immichServerUrl}</span>
              <Button size="icon" variant="ghost" title="編輯" aria-label={`編輯 ${a.immichServerUrl}`} onClick={() => setEditing(i)}>
                <PencilIcon />
              </Button>
              <Confirm
                title="移除這個帳號？"
                description={`${a.immichServerUrl} 的照片會停止播放，選好的相簿、人物和標籤也會一併移除。Immich 裡的照片不受影響。`}
                action="移除"
                onConfirm={() => remove.mutate((all) => all.filter((_, k) => k !== i))}
              >
                <Button size="icon" variant="ghost" title="移除" aria-label={`移除 ${a.immichServerUrl}`} disabled={remove.isPending}>
                  <Trash2Icon />
                </Button>
              </Confirm>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          {editing !== null && <AccountForm index={editing === 'new' ? null : editing} account={editing === 'new' ? null : accounts[editing]!} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </Section>
  )
}

function AccountForm({ index, account, onDone }: { index: number | null; account: AccountDto | null; onDone: () => void }) {
  const schema = z.object({
    url: z.url({ protocol: /^https?$/, error: '請輸入完整網址，例如 http://192.168.1.10:2283' }),
    apiKey: account ? z.string() : z.string().trim().min(1, '請填入 API 金鑰'),
  })
  type Form = z.infer<typeof schema>
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { url: account?.immichServerUrl ?? '', apiKey: '' } })
  const test = useMutation({
    mutationFn: (f: Form) => ok(client.api.Admin.System.Immich.Test.$post({ json: { ...f, index } })),
    onError: (e) => toast.error(errText(e)),
  })
  const save = useSaveAccounts(account ? '已更新帳號' : '已新增帳號', onDone)
  const submit = handleSubmit((f) => {
    const key = f.apiKey.trim()
    save.mutate((all) => {
      const next = { immichServerUrl: f.url.trim(), ...(key ? { apiKey: key, apiKeyFile: null } : {}) }
      return index === null ? [...all, next] : all.map((a, i) => (i === index ? { ...a, ...next } : a))
    })
  })
  const err = formState.errors
  return (
    <form onSubmit={submit} onChange={() => test.reset()} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{account ? '編輯 Immich 帳號' : '新增 Immich 帳號'}</DialogTitle>
        <DialogDescription>API 金鑰在 Immich 的「帳號設定 → API 金鑰」建立。</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={!!err.url}>
          <FieldLabel htmlFor="immich-url">Immich 網址</FieldLabel>
          <Input id="immich-url" inputMode="url" autoComplete="off" placeholder="http://192.168.1.10:2283" aria-invalid={!!err.url} {...register('url')} />
          <FieldError errors={[err.url]} />
        </Field>
        <Field data-invalid={!!err.apiKey}>
          <FieldLabel htmlFor="immich-key">API 金鑰</FieldLabel>
          <Input id="immich-key" type="password" autoComplete="new-password" placeholder={account ? '留空表示不變更' : undefined} aria-invalid={!!err.apiKey} {...register('apiKey')} />
          <FieldError errors={[err.apiKey]} />
          <details className="group text-sm text-muted-foreground">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
              <ChevronRightIcon className="size-4 transition-transform duration-150 group-open:rotate-90" />
              金鑰需要哪些權限
            </summary>
            <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 pl-5">
              {Object.entries(PERMISSION_NAMES).map(([id, name]) => (
                <li key={id}>
                  <span className="font-medium text-foreground">{id}</span>
                  <br />
                  {name}
                </li>
              ))}
            </ul>
          </details>
        </Field>
      </FieldGroup>
      {test.data && <TestResult result={test.data} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={test.isPending} onClick={handleSubmit((f) => test.mutate(f))}>
          {test.isPending && <Spinner data-icon="inline-start" />}
          測試連線
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Spinner data-icon="inline-start" />}
          儲存
        </Button>
      </DialogFooter>
    </form>
  )
}

function TestResult({ result }: { result: { version: string | null; missing: string[]; error: string | null } }) {
  if (result.error)
    return (
      <Alert variant="destructive">
        <AlertTitle>無法連線</AlertTitle>
        <AlertDescription className="break-all">{result.error}</AlertDescription>
      </Alert>
    )
  if (ALL_PERMISSIONS.every((p) => result.missing.includes(p)))
    return (
      <Alert variant="destructive">
        <AlertTitle>金鑰無效</AlertTitle>
        <AlertDescription>已連上 Immich v{result.version}，但這組 API 金鑰無法使用，或沒有任何權限。</AlertDescription>
      </Alert>
    )
  return (
    <Alert>
      <AlertTitle>已連上 Immich v{result.version}</AlertTitle>
      <AlertDescription>{result.missing.length === 0 ? '權限完整。' : `缺少權限：${result.missing.map((m) => `${m}（${PERMISSION_NAMES[m] ?? m}）`).join('、')}。對應的功能會停用。`}</AlertDescription>
    </Alert>
  )
}
