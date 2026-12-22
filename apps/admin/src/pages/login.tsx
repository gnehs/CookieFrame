import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { legacy, setToken, client, ok, ApiError } from '@/lib/api'
import { Bezel } from '@/components/frame'
import { Mark } from '@/components/layout'
import { errText, LoadError, useTitle } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'

export function LoginPage() {
  useTitle('登入')
  const qc = useQueryClient()
  const status = useQuery({ queryKey: ['admin-status'], queryFn: legacy.status, retry: false })
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const state = status.data?.state
  const setup = state === 'setup'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (setup) {
        await legacy.setup(password)
        await qc.invalidateQueries({ queryKey: ['admin-status'] })
      }
      // The token is only kept once the server has accepted it.
      const overview = await ok(client.api.Admin.Overview.$get(undefined, { headers: { authorization: `Bearer ${password}` } }))
      qc.setQueryData(['auth', password], overview)
      setToken(password)
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? '密碼不正確' : errText(err))
      // Typing again replaces the rejected password.
      input.current?.select()
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="wall dark flex min-h-svh flex-col overflow-hidden px-6">
      <div className="mx-auto mt-auto w-full max-w-sm pt-10 sm:max-w-md">
        <Bezel ratio={1.6} className="z-10">
          <ClockFace />
        </Bezel>
        <div className="shelf" />
      </div>
      <div className="mx-auto mb-auto w-full max-w-xs pt-10 pb-10">
        <h1 className="mb-6 flex items-center justify-center gap-2.5 text-xl font-semibold tracking-tight">
          <Mark className="size-9" />
          CookieFrame 餅餅相框
        </h1>
        {status.isError ? (
          <LoadError error="連不上伺服器，請確認它正在執行。" onRetry={() => void status.refetch()} />
        ) : state === 'file' || state === 'disabled' ? (
          <div role="alert" className="text-center text-sm/relaxed text-muted-foreground">
            <p className="font-medium text-foreground">後台已停用</p>
            <p>{state === 'file' ? '設定由設定檔管理，請直接修改設定檔。' : '請用環境變數 IMMICHFRAME_ADMIN_PASSWORD 指定管理密碼。'}</p>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <Field data-invalid={!!error}>
              <FieldLabel htmlFor="password">{setup ? '設定管理密碼' : '管理密碼'}</FieldLabel>
              <Input
                ref={input}
                id="password"
                type="password"
                autoFocus
                autoComplete={setup ? 'new-password' : 'current-password'}
                aria-invalid={!!error}
                aria-describedby={error ? 'password-error' : undefined}
                value={password}
                onChange={(e) => (setPassword(e.target.value), setError(null))}
                className="h-10"
              />
              {error && <FieldError id="password-error">{error}</FieldError>}
              {setup && !error && <p className="text-sm text-muted-foreground">第一次使用，之後用這組密碼登入。</p>}
            </Field>
            <Button type="submit" size="lg" disabled={busy || !password.trim() || !state}>
              {busy && <Spinner data-icon="inline-start" />}
              {setup ? '設定並登入' : '登入'}
            </Button>
          </form>
        )}
      </div>
    </main>
  )
}

const DATE = new Intl.DateTimeFormat('zh-TW', { month: 'long', day: 'numeric', weekday: 'long' })
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

/** The lock-screen look of a frame, drawn here because no photo may be shown before signing in. */
function ClockFace() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setTimeout(() => setNow(new Date()), 60_000 - (Date.now() % 60_000))
    return () => clearTimeout(t)
  }, [now])
  return (
    <div className="@container absolute inset-0 bg-[linear-gradient(oklch(0.42_0.06_250),oklch(0.66_0.08_45)_62%,oklch(0.8_0.09_75))] text-white">
      <div className="relative flex h-full flex-col items-center pt-[9cqw]">
        <span className="text-[4cqw] font-medium">{DATE.format(now)}</span>
        <time className="text-[25cqw] leading-none font-semibold tracking-tight tabular-nums">{TIME.format(now)}</time>
      </div>
      <svg viewBox="0 0 320 200" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full">
        <path d="M0 142 62 104 98 126 158 78 214 122 250 100 320 138V200H0Z" fill="oklch(0.38 0.045 215)" />
        <path d="M0 166 70 138 140 160 216 130 320 164V200H0Z" fill="oklch(0.27 0.035 195)" />
      </svg>
    </div>
  )
}
