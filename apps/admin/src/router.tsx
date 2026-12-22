import { createRootRoute, createRoute, createRouter, Link } from '@tanstack/react-router'
import { Layout } from '@/components/layout'
import { Page, PageHeader } from '@/components/page'
import { Button } from '@/components/ui/button'
import { DepthPage } from '@/pages/depth'
import { DevicePage } from '@/pages/device'
import { DevicesPage } from '@/pages/devices'
import { FiltersPage } from '@/pages/filters'
import { LibraryPage } from '@/pages/library'
import { NotifyPage } from '@/pages/notify'
import { OverviewPage } from '@/pages/overview'
import { SystemPage } from '@/pages/system'

function NotFound() {
  return (
    <Page>
      <PageHeader title="找不到這一頁" description="網址可能打錯了，或頁面已經移走。" />
      <Button asChild>
        <Link to="/">回到總覽</Link>
      </Button>
    </Page>
  )
}

const root = createRootRoute({ component: Layout, notFoundComponent: NotFound })
const page = <P extends string>(path: P, component: () => React.JSX.Element) => createRoute({ getParentRoute: () => root, path, component })

const routeTree = root.addChildren([
  page('/', OverviewPage),
  page('/devices', DevicesPage),
  page('/devices/$id', DevicePage),
  page('/library', LibraryPage),
  page('/depth', DepthPage),
  page('/filters', FiltersPage),
  page('/notify', NotifyPage),
  page('/system', SystemPage),
])

export const router = createRouter({ routeTree, basepath: '/admin', defaultViewTransition: true, scrollRestoration: true })
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
