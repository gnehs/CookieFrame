import { useQuery } from '@tanstack/react-query'
import { RefreshCwIcon } from 'lucide-react'
import { useState } from 'react'
import { LoadError, Page, PageHeader } from '@/components/page'
import { PhotoDialog } from '@/components/photo-dialog'
import { PhotoGrid } from '@/components/photo-grid'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { client, ok } from '@/lib/api'

export function DepthPage() {
  const recent = useQuery({ queryKey: ['photos-recent'], queryFn: () => ok(client.api.Admin.Photos.Recent.$get({ query: {} })) })
  const [open, setOpen] = useState<string | null>(null)
  return (
    <Page>
      <PageHeader
        title="景深檢查"
        description="最近播放的照片。點開可以查看去背遮罩，以及人物會不會遮住時鐘。"
        actions={
          <Button variant="outline" disabled={recent.isFetching} onClick={() => void recent.refetch()}>
            {recent.isFetching ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
            重新整理
          </Button>
        }
      />
      {recent.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : !recent.data ? (
        <LoadError error={recent.error} onRetry={() => void recent.refetch()} />
      ) : recent.data.items.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>還沒有播放紀錄</EmptyTitle>
            <EmptyDescription>相框播放過的照片會出現在這裡。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <PhotoGrid items={recent.data.items} onOpen={setOpen} />
      )}
      <PhotoDialog id={open} onClose={() => setOpen(null)} />
    </Page>
  )
}
