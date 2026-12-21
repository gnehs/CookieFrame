import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { legacy, setToken, client, ok } from '@/lib/api'
import { errText } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'

export function LoginPage() {
  const qc = useQueryClient()
  const status = useQuery({ queryKey: ['admin-status'], queryFn: legacy.status, retry: false })
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const state = status.data?.state

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      if (state === 'setup') {
        await legacy.setup(password)
        await qc.invalidateQueries({ queryKey: ['admin-status'] })
      }
      setToken(password)
      await ok(client.api.Admin.Overview.$get())
      void qc.invalidateQueries()
    } catch (err) {
      setToken(null)
      toast.error(state === 'setup' ? errText(err) : '管理密碼不正確')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted p-4">
      <Card className="w-full max-w-sm">
        <form onSubmit={submit}>
          <CardHeader>
            <CardTitle>CookieFrame 餅餅相框</CardTitle>
            <CardDescription>{state === 'setup' ? '首次使用，請設定管理密碼' : '請輸入管理密碼登入後台'}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 py-4">
            {state === 'file' || state === 'disabled' ? (
              <Alert>
                <AlertTitle>後台已停用</AlertTitle>
                <AlertDescription>
                  {state === 'file' ? '設定由設定檔管理（IMMICHFRAME_CONFIG_SOURCE=file），後台不可使用。' : '尚未設定管理密碼，請改用環境變數 IMMICHFRAME_ADMIN_PASSWORD。'}
                </AlertDescription>
              </Alert>
            ) : (
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="password">{state === 'setup' ? '新的管理密碼' : '管理密碼'}</FieldLabel>
                  <Input id="password" type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
              </FieldGroup>
            )}
          </CardContent>
          <CardFooter>
            <Button type="submit" className="w-full" disabled={busy || !password.trim() || state === 'file' || state === 'disabled'}>
              {busy && <Spinner data-icon="inline-start" />}
              {state === 'setup' ? '設定並登入' : '登入'}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}
