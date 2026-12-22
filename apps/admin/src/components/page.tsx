import { AlertCircleIcon } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · CookieFrame`
  }, [title])
}

/** Padding shared by every page that is not a wall. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mx-auto w-full max-w-6xl px-4 pt-6 pb-10 sm:px-8 sm:pt-10', className)}>{children}</div>
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  useTitle(title)
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="flex max-w-2xl flex-col gap-1.5">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm/relaxed text-pretty text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  )
}

/** A settings section: what it is on the left, its controls on the right. Sections are separated by a rule, not boxed. */
export function Section({ title, description, actions, children }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-5 border-t py-8 first-of-type:border-t-0 first-of-type:pt-0 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="flex flex-col items-start gap-1.5">
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="text-sm/relaxed text-pretty text-muted-foreground">{description}</p>}
        {actions && <div className="mt-2 flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-14 text-center">
      <AlertCircleIcon className="size-6 text-destructive" />
      <div className="flex flex-col gap-1">
        <p className="font-medium">讀取失敗</p>
        <p className="max-w-md text-sm break-words text-muted-foreground">{errText(error)}</p>
      </div>
      <Button variant="outline" size="sm" onClick={onRetry}>
        再試一次
      </Button>
    </div>
  )
}

/** What Chrome, Safari and Firefox call a request nothing answered. A proxy in front of the server says 502 to 504. */
const NO_ANSWER = /^(Failed to fetch|Load failed|NetworkError)/
const unreachable = (e: unknown) => (e instanceof TypeError && NO_ANSWER.test(e.message)) || (e instanceof ApiError && e.status >= 502 && e.status <= 504)

export function errText(e: unknown): string {
  if (unreachable(e)) return '連不上伺服器，請確認它正在執行。'
  return e instanceof Error ? e.message : String(e)
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  const u = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < u.length - 1) (v /= 1024), i++
  return `${v.toFixed(v < 10 ? 1 : 0)} ${u[i]}`
}

export function fmtAgo(iso: string | null): string {
  if (!iso) return '從未'
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return '剛剛'
  if (s < 3600) return `${Math.round(s / 60)} 分鐘前`
  if (s < 86400) return `${Math.round(s / 3600)} 小時前`
  return `${Math.round(s / 86400)} 天前`
}

export const fmtCount = (n: number) => n.toLocaleString('zh-TW')
