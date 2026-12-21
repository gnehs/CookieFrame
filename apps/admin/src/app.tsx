import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { ApiError, client, ok, useToken } from '@/lib/api'
import { Toaster } from '@/components/ui/sonner'
import { Spinner } from '@/components/ui/spinner'
import { LoginPage } from '@/pages/login'
import { router } from '@/router'

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, e) => !(e instanceof ApiError) && n < 2, refetchOnWindowFocus: false, staleTime: 2000 } },
})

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
  if (probe.isError) return <LoginPage />
  return <RouterProvider router={router} />
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Gate />
      <Toaster position="top-center" />
    </QueryClientProvider>
  )
}
