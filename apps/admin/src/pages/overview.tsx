import { Link, type LinkProps } from '@tanstack/react-router'
import { ArrowRightIcon, TriangleAlertIcon } from 'lucide-react'
import type { CSSProperties } from 'react'
import { ApproveButton, DeviceActions } from '@/components/device-actions'
import { deviceName, type DeviceDto } from '@/components/device-select'
import { DeviceFrame, frameRatio, StatusDot, statusText } from '@/components/frame'
import { useOverview } from '@/components/layout'
import { fmtBytes, fmtCount, LoadError, useTitle } from '@/components/page'
import { SetupGuide } from '@/components/setup-guide'
import { Skeleton } from '@/components/ui/skeleton'
import { THEME_NAMES } from '@/lib/api'
import { cn } from '@/lib/utils'

type Overview = NonNullable<ReturnType<typeof useOverview>['data']>
type WarningCode = Overview['warnings'][number]['code']

/** Problems the wall cannot show. Frames that are offline or waiting stand on the shelf and say so themselves. */
const PROBLEMS: Partial<Record<WarningCode, { title: string; severe: boolean; to: LinkProps['to']; action: string }>> = {
  'immich-error': { title: 'Immich 連線失敗', severe: true, to: '/library', action: '檢查帳號' },
  'immich-rejected': { title: 'Immich 版本過舊，需要 3.3.0 以上', severe: true, to: '/system', action: '查看版本' },
  'immich-unverified': { title: 'Immich 版本較新，尚未驗證', severe: false, to: '/system', action: '查看版本' },
  'matting-down': { title: '去背失敗，時鐘改放最上層', severe: true, to: '/system', action: '查看去背' },
  'matting-on-cpu': { title: '去背無法使用 GPU，已改用 CPU', severe: false, to: '/system', action: '查看去背' },
}

function headline(devices: DeviceDto[]): string {
  const waiting = devices.filter((d) => !d.approved).length
  const playing = devices.filter((d) => d.approved && d.online && !d.paused).length
  if (waiting) return `${waiting} 台新相框等待確認`
  if (playing) return `${playing} 台相框播放中`
  return devices.some((d) => d.online) ? '相框已暫停' : '相框都離線了'
}

function summary(devices: DeviceDto[]): string {
  const count = (label: string, f: (d: DeviceDto) => boolean) => {
    const n = devices.filter(f).length
    return n ? `${n} 台${label}` : null
  }
  if (devices.some((d) => !d.approved)) return '核對相框畫面上的代碼，允許後才會播放照片。'
  return [count('暫停', (d) => d.online && d.paused), count('離線', (d) => !d.online)].filter(Boolean).join('，') || '一切正常。'
}

export function OverviewPage() {
  useTitle('總覽')
  const q = useOverview()
  const o = q.data
  if (!o && q.isError)
    return (
      <div className="p-4 sm:p-8">
        <LoadError error={q.error} onRetry={() => void q.refetch()} />
      </div>
    )
  const problems = o?.warnings.flatMap((w) => (PROBLEMS[w.code] ? [{ ...PROBLEMS[w.code]!, detail: w.detail }] : [])) ?? []
  const empty = o && o.devices.length === 0
  return (
    <>
      <div className="wall dark flex min-h-[70svh] flex-col overflow-hidden px-4 pt-6 pb-8 sm:px-8 sm:pt-10">
        <header className="flex min-h-16 flex-col gap-1.5">
          {o && (
            <>
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{empty ? '架上還沒有相框' : headline(o.devices)}</h1>
              <p className="text-sm text-muted-foreground">{empty ? '完成這三步，照片就會開始播放。' : summary(o.devices)}</p>
            </>
          )}
        </header>
        {!o ? (
          <div className="flex flex-1 items-end justify-center pt-10 pb-24">
            <Skeleton className="aspect-[16/10] w-full max-w-lg" />
          </div>
        ) : empty ? (
          <div className="grid flex-1 place-items-center pt-12">
            <SetupGuide hasAccount={o.accounts.length > 0} />
          </div>
        ) : (
          <Shelf devices={o.devices} />
        )}
      </div>

      {o && (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-8">
          {o.accounts.length === 0 && !empty && <Problem title="尚未連接 Immich" detail="相框沒有照片可以播放。" severe to="/library" action="新增帳號" />}
          {problems.map((p, i) => (
            <Problem key={i} {...p} />
          ))}
          <Vitals o={o} />
        </div>
      )}
    </>
  )
}

/** Every frame gets the same screen area, so portrait and landscape ones carry equal weight. */
const SPAN = { 1: 38, 2: 27 } as Record<number, number>

function Shelf({ devices }: { devices: DeviceDto[] }) {
  const span = SPAN[devices.length] ?? 21
  const ordered = [...devices].sort((a, b) => Number(a.approved) - Number(b.approved) || Number(b.online) - Number(a.online))
  return (
    <ul className="mt-auto flex flex-wrap items-end justify-center gap-x-10 gap-y-14 pt-12 xl:gap-x-14">
      {ordered.map((d) => (
        <li key={d.id} className="flex max-w-full flex-col" style={{ width: `${(span * Math.sqrt(frameRatio(d) / 1.6)).toFixed(2)}rem` } as CSSProperties}>
          <Link to="/devices/$id" params={{ id: d.id }} aria-label={`設定${deviceName(d)}`} className="group relative z-10 block rounded-md px-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring">
            <DeviceFrame device={d} className="transition-transform duration-250 ease-out motion-safe:[@media(hover:hover)]:group-hover:-translate-y-1" />
          </Link>
          <div className="shelf" />
          <Placard device={d} />
        </li>
      ))}
    </ul>
  )
}

function Placard({ device: d }: { device: DeviceDto }) {
  return (
    <div className="relative flex min-h-28 flex-wrap content-start items-start justify-between gap-x-3 gap-y-1 px-2 pt-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-semibold">{deviceName(d)}</span>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <StatusDot device={d} />
          {statusText(d)}
          {d.approved && ` · ${THEME_NAMES[d.settings.theme]}`}
        </span>
      </div>
      {d.approved ? (
        d.online && (
          <div className="-ml-2">
            <DeviceActions id={d.id} name={deviceName(d)} paused={d.paused} online={d.online} />
          </div>
        )
      ) : (
        <div className="flex items-center gap-3">
          <Code code={d.code} />
          <ApproveButton id={d.id} />
        </div>
      )}
    </div>
  )
}

/** The code a new frame shows, for comparing by eye. */
export function Code({ code, className }: { code: string; className?: string }) {
  return (
    <span aria-label={`代碼 ${[...code].join(' ')}`} className={cn('text-xl font-bold tracking-[0.18em] text-attention tabular-nums', className)}>
      {code}
    </span>
  )
}

function Problem({ title, detail, severe, to, action }: { title: string; detail: string; severe: boolean; to: LinkProps['to']; action: string }) {
  return (
    <div role="alert" className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-4 py-3', severe ? 'bg-attention-surface' : 'bg-muted')}>
      <TriangleAlertIcon className={cn('size-5 shrink-0', severe ? 'text-attention' : 'text-muted-foreground')} />
      <div className="min-w-0 flex-1 basis-52 text-sm">
        <p className="font-medium">{title}</p>
        {detail && <p className="break-words text-muted-foreground">{detail}</p>}
      </div>
      <Link to={to} className="flex items-center gap-1 rounded-sm text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
        {action}
        <ArrowRightIcon className="size-4" />
      </Link>
    </div>
  )
}

function Vitals({ o }: { o: Overview }) {
  const queued = o.jobs.queue.pending + o.jobs.queue.waiting + o.matting.queued
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-6 lg:grid-cols-4">
      <Vital label="Immich" value={o.accounts.map((a) => (a.version ? `v${a.version}` : '連不上')).join('、') || '未連接'} hint={`${o.accounts.length} 個帳號`} />
      <Vital label="人物去背" value={!o.matting.enabled ? '已停用' : o.matting.lastError ? '無法使用' : '正常'} hint={o.matting.device ? `使用 ${o.matting.device === 'cuda' ? 'GPU' : 'CPU'}` : '還沒處理過照片'} />
      <Vital label="待處理" value={`${fmtCount(queued)} 張`} hint={o.jobs.paused ? '背景處理已暫停' : `已分析 ${fmtCount(o.jobs.analyzed)} 張`} />
      <Vital label="快取" value={fmtBytes(o.cache.usedBytes)} hint={`上限 ${fmtBytes(o.cache.maxBytes)}`} />
    </dl>
  )
}

function Vital({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="truncate text-lg font-semibold tabular-nums">{value}</dd>
      <dd className="truncate text-sm text-muted-foreground">{hint}</dd>
    </div>
  )
}
