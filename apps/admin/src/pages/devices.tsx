import { Link } from '@tanstack/react-router'
import { ChevronRightIcon } from 'lucide-react'
import { ApproveButton } from '@/components/device-actions'
import { deviceName, useDevices, type DeviceDto } from '@/components/device-select'
import { DeviceFrame, frameRatio, StatusDot, statusText } from '@/components/frame'
import { fmtAgo, LoadError, Page, PageHeader, Section } from '@/components/page'
import { PhotoInterval } from '@/components/photo-interval'
import { SetupGuide } from '@/components/setup-guide'
import { useOverview } from '@/components/layout'
import { Skeleton } from '@/components/ui/skeleton'
import { THEME_NAMES } from '@/lib/api'
import { Code } from '@/pages/overview'

export function DevicesPage() {
  const q = useDevices()
  const accounts = useOverview().data?.accounts.length ?? 0
  const all = q.data?.devices ?? []
  const waiting = all.filter((d) => !d.archived && !d.approved)
  const active = all.filter((d) => !d.archived && d.approved)
  const archived = all.filter((d) => d.archived)
  return (
    <Page>
      <PageHeader title="相框" description="每台相框都有自己的主題、時鐘、夜間時段和螢幕設定。" />
      {q.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : !q.data ? (
        <LoadError error={q.error} onRetry={() => void q.refetch()} />
      ) : all.length === 0 ? (
        <SetupGuide hasAccount={accounts > 0} />
      ) : (
        <div>
          {waiting.length > 0 && (
            <section className="mb-10 rounded-xl bg-attention-surface p-4 sm:p-6">
              <h2 className="font-semibold">等待確認</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">核對相框畫面上的代碼，允許後才會播放照片。</p>
              <ul className="mt-4 flex flex-col gap-3">
                {waiting.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <Code code={d.code} className="text-2xl" />
                    <Link to="/devices/$id" params={{ id: d.id }} className="min-w-0 flex-1 truncate rounded-sm text-sm underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
                      {deviceName(d)}
                      {!d.online && `，最後連線：${fmtAgo(d.lastSeenAt)}`}
                    </Link>
                    <ApproveButton id={d.id} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {active.length > 0 && <DeviceList devices={active} />}
          <div className="mt-10">
            <Section title="播放" description="所有相框共用。">
              <PhotoInterval />
            </Section>
          </div>
          {archived.length > 0 && (
            <details className="group border-t pt-6">
              <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                <ChevronRightIcon className="size-4 transition-transform duration-150 group-open:rotate-90" />
                已封存（{archived.length}）
              </summary>
              <p className="mt-2 mb-4 text-sm text-muted-foreground">離線滿 7 天的相框會收在這裡。設定會保留，重新連線就會自動恢復。</p>
              <DeviceList devices={archived} />
            </details>
          )}
        </div>
      )}
    </Page>
  )
}

function DeviceList({ devices }: { devices: DeviceDto[] }) {
  return (
    <ul className="divide-y border-y">
      {devices.map((d) => (
        <li key={d.id}>
          <Link
            to="/devices/$id"
            params={{ id: d.id }}
            className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-4 rounded-md py-4 outline-none transition-colors duration-150 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:grid-cols-[8.5rem_minmax(0,1.2fr)_minmax(0,1fr)_auto] sm:gap-6 sm:px-3"
          >
            <div className="flex h-15 items-center justify-center sm:h-22">
              <DeviceFrame device={d} className="w-auto" style={{ width: `min(100%, calc(var(--spacing) * ${(22 * frameRatio(d)).toFixed(1)}))` }} />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="truncate font-semibold">{deviceName(d)}</span>
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <StatusDot device={d} />
                <span className="truncate">
                  {statusText(d)}
                  {!d.online && `，最後連線：${fmtAgo(d.lastSeenAt)}`}
                </span>
              </span>
            </div>
            <div className="hidden min-w-0 flex-col gap-1 text-sm text-muted-foreground sm:flex">
              <span className="truncate">
                {d.settings.nightEnabled ? `白天：${THEME_NAMES[d.settings.theme]}，夜間：${THEME_NAMES[d.settings.nightTheme]}` : `主題：${THEME_NAMES[d.settings.theme]}`}
              </span>
              <span className="tabular-nums">{d.renderSize ? `${d.renderSize.width} × ${d.renderSize.height}` : '尚未回報解析度'}</span>
            </div>
            <ChevronRightIcon className="size-5 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  )
}
