import { useQuery } from '@tanstack/react-query'
import { Link, Outlet, useRouterState, type LinkProps } from '@tanstack/react-router'
import { BellIcon, CpuIcon, FilterIcon, ImagesIcon, LayoutDashboardIcon, LogOutIcon, MenuIcon, MonitorIcon, MoonIcon, ScanEyeIcon, SunIcon, SunMoonIcon, type LucideIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { client, ok, setToken } from '@/lib/api'
import { setScheme, useScheme, type Scheme } from '@/lib/scheme'
import { cn } from '@/lib/utils'

export const useOverview = () => useQuery({ queryKey: ['overview'], queryFn: () => ok(client.api.Admin.Overview.$get()), refetchInterval: 5000 })

interface NavItem {
  to: LinkProps['to']
  label: string
  icon: LucideIcon
}
const DAILY: NavItem[] = [
  { to: '/', label: '總覽', icon: LayoutDashboardIcon },
  { to: '/devices', label: '相框', icon: MonitorIcon },
  { to: '/library', label: '照片來源', icon: ImagesIcon },
  { to: '/notify', label: '通知', icon: BellIcon },
]
const UPKEEP: NavItem[] = [
  { to: '/filters', label: '過濾', icon: FilterIcon },
  { to: '/depth', label: '景深檢查', icon: ScanEyeIcon },
  { to: '/system', label: '系統', icon: CpuIcon },
]

const SCHEMES = [
  { value: 'system', label: '跟隨系統', icon: SunMoonIcon },
  { value: 'light', label: '淺色', icon: SunIcon },
  { value: 'dark', label: '深色', icon: MoonIcon },
]

function useWaiting() {
  return useOverview().data?.devices.filter((d) => !d.approved).length ?? 0
}

function SchemeItems() {
  const scheme = useScheme()
  return (
    <DropdownMenuRadioGroup value={scheme} onValueChange={(v) => setScheme(v as Scheme)}>
      <DropdownMenuLabel>外觀</DropdownMenuLabel>
      {SCHEMES.map((s) => (
        <DropdownMenuRadioItem key={s.value} value={s.value}>
          <s.icon />
          {s.label}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
}

const rowClass =
  'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm text-muted-foreground outline-none transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4 [&_svg]:shrink-0'

function SideLink({ item, count = 0 }: { item: NavItem; count?: number }) {
  return (
    <Link to={item.to} activeOptions={{ exact: item.to === '/' }} className={cn(rowClass, '[&.active]:bg-selected [&.active]:font-medium [&.active]:text-selected-foreground')}>
      <item.icon />
      {item.label}
      {count > 0 && <WaitingCount count={count} className="ml-auto" />}
    </Link>
  )
}

function WaitingCount({ count, className }: { count: number; className?: string }) {
  return (
    <span className={cn('grid h-5 min-w-5 place-items-center rounded-full bg-attention px-1.5 text-xs font-semibold text-background tabular-nums', className)}>
      {count}
      <span className="sr-only">台等待確認</span>
    </span>
  )
}

function Sidebar() {
  const scheme = useScheme()
  const waiting = useWaiting()
  const Scheme = SCHEMES.find((s) => s.value === scheme)?.icon ?? SunMoonIcon
  return (
    <aside className="sticky top-0 hidden h-svh w-56 shrink-0 flex-col border-r bg-sidebar px-3 py-5 md:flex">
      <div className="mb-6 flex items-center gap-2.5 px-2">
        <Mark />
        <span className="font-semibold tracking-tight">CookieFrame</span>
      </div>
      <nav aria-label="主選單" className="flex flex-col gap-0.5">
        {DAILY.map((n) => (
          <SideLink key={n.to} item={n} count={n.to === '/devices' ? waiting : 0} />
        ))}
        <p className="mt-6 mb-1 px-2.5 text-xs text-muted-foreground">照片處理與維護</p>
        {UPKEEP.map((n) => (
          <SideLink key={n.to} item={n} />
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-0.5">
        <DropdownMenu>
          <DropdownMenuTrigger className={rowClass}>
            <Scheme />
            外觀
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top">
            <SchemeItems />
          </DropdownMenuContent>
        </DropdownMenu>
        <button type="button" className={rowClass} onClick={() => setToken(null)}>
          <LogOutIcon />
          登出
        </button>
      </div>
    </aside>
  )
}

/** The app icon, rendered from design/AppIcon.icon. Decorative: the name always stands next to it. */
export function Mark({ className }: { className?: string }) {
  return <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" width={192} height={192} className={cn('size-7', className)} />
}

const tabClass = 'relative flex min-w-0 flex-1 flex-col items-center gap-1 pt-2 pb-1.5 text-[0.6875rem] font-medium text-muted-foreground outline-none focus-visible:bg-accent [&_svg]:size-5'

function TabBar() {
  const waiting = useWaiting()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const more = UPKEEP.some((n) => path.startsWith(n.to!))
  return (
    <nav aria-label="主選單" className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-sidebar pb-[env(safe-area-inset-bottom)] select-none md:hidden">
      {DAILY.map((n) => (
        <Link key={n.to} to={n.to} activeOptions={{ exact: n.to === '/' }} className={cn(tabClass, '[&.active]:text-primary')}>
          <n.icon />
          {n.label}
          {n.to === '/devices' && waiting > 0 && <WaitingCount count={waiting} className="absolute top-1 left-[calc(50%+0.5rem)] h-4 min-w-4 px-1 text-[0.625rem]" />}
        </Link>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(tabClass, more && 'text-primary')}>
          <MenuIcon />
          更多
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top">
          {UPKEEP.map((n) => (
            <DropdownMenuItem key={n.to} asChild>
              <Link to={n.to}>
                <n.icon />
                {n.label}
              </Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <SchemeItems />
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setToken(null)}>
            <LogOutIcon />
            登出
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  )
}

export function Layout() {
  const main = useRef<HTMLElement>(null)
  const path = useRouterState({ select: (s) => s.resolvedLocation?.pathname })
  const first = useRef(true)
  // The link that was followed may be gone, so focus moves to the new page instead of being lost.
  useEffect(() => {
    if (!path) return
    if (first.current) first.current = false
    else main.current?.focus({ preventScroll: true })
  }, [path])
  return (
    <div className="flex min-h-svh [--tabbar:calc(3.6rem+env(safe-area-inset-bottom))] md:[--tabbar:0px]">
      <a href="#main" className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        跳到內容
      </a>
      <Sidebar />
      <main ref={main} id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col pb-(--tabbar) outline-none">
        <Outlet />
      </main>
      <TabBar />
    </div>
  )
}
