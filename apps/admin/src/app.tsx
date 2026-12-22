import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { revokeBlobsOnRemoval } from '@/components/authed-image'
import { LoadError } from '@/components/page'
import { ApiError, client, ok, useToken } from '@/lib/api'
import { Toaster } from '@/components/ui/sonner'
import { Spinner } from '@/components/ui/spinner'
import { LoginPage } from '@/pages/login'
import { router } from '@/router'

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, e) => !(e instanceof ApiError) && n < 2, refetchOnWindowFocus: false, staleTime: 2000 } },
})
revokeBlobsOnRemoval(queryClient)

function Gate() {
  const token = useToken()
  const probe = useQuery({ queryKey: ['auth', token], enabled: !!token, retry: false, queryFn: () => ok(client.api.Admin.Overview.$get()) })
  if (!token) return <LoginPage />
  if (probe.isPending)
    return (
      <div className="flex min-h-svh items-center justify-center text-muted-foreground">
        <Spinner />
      </div>
    )
  // A rejected password clears the token; anything else means the server cannot be reached right now.
  if (probe.isError)
    return (
      <div className="mx-auto flex min-h-svh max-w-lg flex-col justify-center p-4">
        <LoadError error={probe.error} onRetry={() => void probe.refetch()} />
      </div>
    )
  return <RouterProvider router={router} />
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Gate />
      <Toaster position="bottom-center" offset={{ bottom: 88 }} mobileOffset={{ bottom: 136 }} />
    </QueryClientProvider>
  )
}
