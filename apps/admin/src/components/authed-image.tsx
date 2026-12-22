import { useQuery, type QueryClient } from '@tanstack/react-query'
import { ImageOffIcon } from 'lucide-react'
import { fetchBlob } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'

/** <img> cannot send a Bearer header, so the bytes are fetched and shown from an object URL. */
export function useBlobUrl(path: string | null, key: unknown = path) {
  return useQuery({
    queryKey: ['blob', path, key],
    enabled: !!path,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: false,
    // A new version of the same image replaces the old one only once loaded; another path starts empty.
    placeholderData: (prev: string | undefined, prevQuery) => (prevQuery?.queryKey[1] === path ? prev : undefined),
    queryFn: async () => URL.createObjectURL((await fetchBlob(path!)).blob),
  })
}

/** Frees an image's bytes when its query leaves the cache; a new frame arrives every minute, so they add up. */
export function revokeBlobsOnRemoval(qc: QueryClient) {
  qc.getQueryCache().subscribe((e) => {
    if (e.type !== 'removed') return
    const kind = e.query.queryKey[0]
    const data = e.query.state.data
    if (kind === 'blob' && typeof data === 'string') URL.revokeObjectURL(data)
    if (kind === 'preview' && data) URL.revokeObjectURL((data as { url: string }).url)
  })
}

export function AuthedImage({ path, cacheKey, alt, className }: { path: string | null; cacheKey?: unknown; alt: string; className?: string }) {
  const q = useBlobUrl(path, cacheKey ?? path)
  if (q.isPending && path) return <Skeleton className={cn('aspect-video w-full', className)} />
  if (!q.data) {
    return (
      <div className={cn('flex aspect-video w-full items-center justify-center rounded-md bg-muted text-muted-foreground', className)}>
        <ImageOffIcon className="size-5" />
      </div>
    )
  }
  return <img src={q.data} alt={alt} className={cn('block w-full object-cover', className)} />
}
