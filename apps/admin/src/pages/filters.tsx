import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { errText, fmtCount, LoadError, Page, PageHeader, Section } from '@/components/page'
import { PhotoDialog } from '@/components/photo-dialog'
import { PhotoGrid, REASON_LABEL } from '@/components/photo-grid'
import { SwitchRow } from '@/components/switch-row'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { client, ok } from '@/lib/api'

const FILTERS = [
  ['Screenshots', '截圖', '手機和電腦的螢幕截圖。'],
  ['Documents', '收據、文件', '以文字為主的照片。'],
  ['Blurry', '模糊', '對焦失敗或晃動的照片。'],
  ['Bursts', '連拍', '相似的照片只留最清楚的一張。'],
] as const
type FilterKey = (typeof FILTERS)[number][0]

const REASONS = ['all', 'screenshot', 'document', 'blurry', 'burst', 'hidden', 'released'] as const
const PAGE_SIZE = 60

export function FiltersPage() {
  const qc = useQueryClient()
  const [reason, setReason] = useState<(typeof REASONS)[number]>('all')
  const [open, setOpen] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const settings = useQuery({ queryKey: ['cf-settings'], queryFn: () => ok(client.api.Admin.System.Settings.$get()) })
  const list = useQuery({
    queryKey: ['photos-filtered', reason, limit],
    placeholderData: keepPreviousData,
    queryFn: () => ok(client.api.Admin.Photos.$get({ query: { reason, limit: String(limit) } })),
    staleTime: 0,
  })
  const toggle = useMutation({
    mutationFn: (patch: Partial<Record<FilterKey, boolean>>) => ok(client.api.Admin.System.Settings.$put({ json: { Filters: { ...settings.data!.Filters, ...patch } } })),
    onSuccess: async () => {
      await Promise.all(['cf-settings', 'photos-filtered'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    },
    onError: (e) => toast.error(errText(e)),
  })
  const counts = list.data?.counts ?? {}

  return (
    <Page>
      <PageHeader title="過濾" description="不適合放在相框上的照片會自動跳過。標成最愛的照片一定會播放。" />
      <Section title="自動跳過" description={list.data && `已分析 ${fmtCount(list.data.analyzed)} 張照片。`}>
        {settings.data ? (
          <div className="grid sm:grid-cols-2 sm:gap-x-10">
            {FILTERS.map(([k, label, description]) => (
              <SwitchRow
                key={k}
                className="first:pt-0 sm:nth-2:pt-0"
                label={label}
                description={description}
                checked={(toggle.isPending ? toggle.variables[k] : undefined) ?? settings.data.Filters[k]}
                disabled={toggle.isPending}
                onChange={(v) => toggle.mutate({ [k]: v })}
              />
            ))}
          </div>
        ) : settings.isError ? (
          <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
        ) : (
          <Skeleton className="h-32 w-full" />
        )}
      </Section>

      <section className="flex flex-col gap-5 border-t pt-8">
        <h2 className="font-semibold">被跳過的照片</h2>
        <Tabs value={reason} onValueChange={(v) => (setReason(v as typeof reason), setLimit(PAGE_SIZE))} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList>
            {REASONS.map((r) => (
              <TabsTrigger key={r} value={r} className="px-3">
                {r === 'all' ? '全部' : REASON_LABEL[r]}
                {!!counts[r] && <span className="text-xs text-muted-foreground tabular-nums">{fmtCount(counts[r])}</span>}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {list.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : !list.data ? (
          <LoadError error={list.error} onRetry={() => void list.refetch()} />
        ) : list.data.items.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>沒有這類照片</EmptyTitle>
              <EmptyDescription>照片在第一次播放前分析，被跳過的會列在這裡。</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <PhotoGrid items={list.data.items} onOpen={setOpen} />
            {list.data.total > list.data.items.length && (
              <div className="flex items-center justify-center gap-4 pt-2 text-sm text-muted-foreground">
                <span className="tabular-nums">
                  {fmtCount(list.data.items.length)} / {fmtCount(list.data.total)} 張
                </span>
                <Button variant="outline" size="sm" disabled={list.isFetching} onClick={() => setLimit((l) => l + PAGE_SIZE)}>
                  顯示更多
                </Button>
              </div>
            )}
          </>
        )}
      </section>
      <PhotoDialog id={open} onClose={() => setOpen(null)} />
    </Page>
  )
}
