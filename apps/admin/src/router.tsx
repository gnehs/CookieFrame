import { createRootRoute, createRoute, createRouter, Link, Outlet } from '@tanstack/react-router'
import { BellIcon, CpuIcon, FilterIcon, ImagesIcon, LayoutDashboardIcon, LogOutIcon, MonitorIcon, PaletteIcon, ScanEyeIcon } from 'lucide-react'
import { setToken } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { DepthPage } from '@/pages/depth'
import { DevicesPage } from '@/pages/devices'
import { FiltersPage } from '@/pages/filters'
import { LibraryPage } from '@/pages/library'
import { NotifyPage } from '@/pages/notify'
import { OverviewPage } from '@/pages/overview'
import { SystemPage } from '@/pages/system'
import { ThemesPage } from '@/pages/themes'

const NAV = [
  { to: '/', label: '總覽', icon: LayoutDashboardIcon },
  { to: '/devices', label: '裝置', icon: MonitorIcon },
  { to: '/library', label: '照片來源', icon: ImagesIcon },
  { to: '/themes', label: '主題', icon: PaletteIcon },
  { to: '/depth', label: '景深檢查', icon: ScanEyeIcon },
  { to: '/filters', label: '過濾', icon: FilterIcon },
  { to: '/notify', label: '通知', icon: BellIcon },
  { to: '/system', label: '系統', icon: CpuIcon },
] as const

function Layout() {
  return (
    <div className="flex min-h-svh flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col gap-1 border-b bg-sidebar p-3 md:w-56 md:border-r md:border-b-0">
        <div className="mb-2 px-2 py-1 text-base font-semibold">CookieFrame</div>
        <nav className="flex flex-row flex-wrap gap-1 md:flex-col">
          {NAV.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              activeOptions={{ exact: n.to === '/' }}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground [&.active]:bg-accent [&.active]:font-medium [&.active]:text-accent-foreground [&_svg]:size-4"
            >
              <n.icon />
              {n.label}
            </Link>
          ))}
        </nav>
        <Button variant="ghost" size="sm" className="mt-auto justify-start text-muted-foreground" onClick={() => setToken(null)}>
          <LogOutIcon data-icon="inline-start" />
          登出
        </Button>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  )
}

const root = createRootRoute({ component: Layout })
const page = <P extends string>(path: P, component: () => React.JSX.Element) => createRoute({ getParentRoute: () => root, path, component })

const routeTree = root.addChildren([
  page('/', OverviewPage),
  page('/devices', DevicesPage),
  page('/library', LibraryPage),
  createRoute({
    getParentRoute: () => root,
    path: '/themes',
    component: ThemesPage,
    // An all-digit id in the address arrives parsed as a number.
    validateSearch: (s: Record<string, unknown>): { device?: string } => (s.device == null ? {} : { device: String(s.device) }),
  }),
  page('/depth', DepthPage),
  page('/filters', FiltersPage),
  page('/notify', NotifyPage),
  page('/system', SystemPage),
])

export const router = createRouter({ routeTree, basepath: '/admin' })
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
