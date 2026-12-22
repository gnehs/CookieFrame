import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckIcon, SearchIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Accounts } from '@/components/accounts'
import { AuthedImage } from '@/components/authed-image'
import { errText, fmtCount, LoadError, Page, PageHeader, Section } from '@/components/page'
import { SaveBar } from '@/components/save-bar'
import { SwitchRow } from '@/components/switch-row'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { client, legacy, ok, type AccountDto } from '@/lib/api'
import { useDebounced } from '@/hooks/use-debounced'
import { cn } from '@/lib/utils'

const useLibrary = () => useQuery({ queryKey: ['library'], queryFn: () => ok(client.api.Admin.Library.$get()), staleTime: 60_000 })
type LibAccount = NonNullable<ReturnType<typeof useLibrary>['data']>['accounts'][number]

export function LibraryPage() {
  const settings = useQuery({ queryKey: ['immich-settings'], queryFn: legacy.getSettings, staleTime: 0 })
  const lib = useLibrary()
  const [index, setIndex] = useState(0)
  const accounts = settings.data?.Accounts ?? []
  return (
    <Page className="flex-1">
      <PageHeader title="照片來源" description="選中的相簿、人物和標籤，只要符合其中一項就會播放。" />
      {settings.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : !settings.data ? (
        <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <>
          <Accounts accounts={accounts} onRemoved={() => setIndex(0)} />
          {accounts.length > 1 && (
            <Tabs value={String(index)} onValueChange={(v) => setIndex(Number(v))} className="mb-8">
              <TabsList className="max-w-full justify-start overflow-x-auto">
                {accounts.map((a, i) => (
                  <TabsTrigger key={i} value={String(i)} className="flex-none">
                    {a.immichServerUrl}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
          {/* Every account stays mounted, so switching between them keeps edits that are not saved yet. */}
          {accounts.map((a, i) => (
            <div key={`${i}-${JSON.stringify(a)}`} hidden={i !== index}>
              <SourceEditor index={i} account={a} lib={lib.data?.accounts.find((l) => l.index === i)} loading={lib.isPending} error={lib.error} onRetry={() => void lib.refetch()} />
            </div>
          ))}
        </>
      )}
    </Page>
  )
}

type CountJson = { account: number; albumIds?: string[]; personIds?: string[]; tagIds?: string[]; isFavorite?: boolean }
function useCount(key: string, json: CountJson, enabled: boolean) {
  return useQuery({ queryKey: ['count', key, json], enabled, queryFn: () => ok(client.api.Admin.Library.Count.$post({ json })).then((r) => r.count) })
}

const FLAGS = [
  ['showFavorites', '最愛', '在 Immich 標成最愛的照片。'],
  ['showMemories', '回憶', '往年的今天拍的照片。'],
  ['showVideos', '影片', '只顯示其中一格畫面。'],
  ['showArchived', '封存的照片', '在 Immich 封存、不在時間軸上的照片。'],
] as const
type Flag = (typeof FLAGS)[number][0]
type Selection = Pick<AccountDto, 'albums' | 'people' | 'tags' | Flag>

const selectionOf = (a: AccountDto): Selection => ({ albums: a.albums, people: a.people, tags: a.tags, showFavorites: a.showFavorites, showMemories: a.showMemories, showVideos: a.showVideos, showArchived: a.showArchived })
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))
const isSame = (a: Selection, b: Selection) => FLAGS.every(([k]) => a[k] === b[k]) && (['albums', 'people', 'tags'] as const).every((k) => sameSet(a[k], b[k]))

function SourceEditor({ index, account, lib, loading, error, onRetry }: { index: number; account: AccountDto; lib: LibAccount | undefined; loading: boolean; error: unknown; onRetry: () => void }) {
  const qc = useQueryClient()
  const saved = selectionOf(account)
  const [sel, setSel] = useState(saved)
  const dirty = !isSame(sel, saved)
  const toggle = (key: 'albums' | 'people' | 'tags') => (id: string) => setSel((s) => ({ ...s, [key]: s[key].includes(id) ? s[key].filter((x) => x !== id) : [...s[key], id] }))

  const tagIds = (lib?.tags ?? []).filter((t) => sel.tags.includes(t.value)).map((t) => t.id)
  const picked = useDebounced(JSON.stringify([sel.albums, sel.people, tagIds]), 300)
  const [albumIds, personIds, pickedTagIds] = JSON.parse(picked) as [string[], string[], string[]]
  const cAlbums = useCount('albums', { account: index, albumIds }, albumIds.length > 0)
  const cPeople = useCount('people', { account: index, personIds }, personIds.length > 0)
  const cTags = useCount('tags', { account: index, tagIds: pickedTagIds }, pickedTagIds.length > 0)
  const cFav = useCount('fav', { account: index, isFavorite: true }, sel.showFavorites)
  const matching = useQuery({ queryKey: ['matching'], queryFn: () => ok(client.api.Admin.Library.Matching.$get()), staleTime: 0 })

  const save = useMutation({
    mutationFn: async () => {
      const all = await legacy.getSettings()
      return legacy.putSettings({ ...all, Accounts: all.Accounts.map((a, i) => (i === index ? { ...a, ...sel } : a)) })
    },
    onSuccess: async (r) => {
      toast.success('已儲存照片來源')
      r.warnings.forEach((w) => toast.warning(w))
      await qc.invalidateQueries({ queryKey: ['immich-settings'] })
      void qc.invalidateQueries({ queryKey: ['matching'] })
    },
    onError: (e) => toast.error(errText(e)),
  })

  const parts = [
    sel.showFavorites && { label: '最愛', count: cFav.data },
    sel.albums.length > 0 && { label: `${sel.albums.length} 本相簿`, count: cAlbums.data },
    sel.people.length > 0 && { label: `${sel.people.length} 位人物`, count: cPeople.data },
    sel.tags.length > 0 && { label: `${sel.tags.length} 個標籤`, count: cTags.data },
  ].filter((p) => !!p)

  const tab = (value: string, label: string, n: number) => (
    <TabsTrigger value={value} className="px-3">
      {label}
      {n > 0 && <span className="rounded-full bg-selected px-1.5 text-xs text-selected-foreground tabular-nums">{n}</span>}
    </TabsTrigger>
  )

  return (
    <>
      <Section title="播放範圍" description="總數以所有帳號已儲存的設定計算。">
        <div className="flex flex-wrap items-end gap-x-10 gap-y-4 pb-6">
          <p className="flex flex-col">
            <span className="text-sm text-muted-foreground">總數</span>
            <span className="text-4xl font-semibold tracking-tight tabular-nums">{matching.data?.total != null ? fmtCount(matching.data.total) : '—'}</span>
          </p>
          {parts.length > 0 && (
            <dl className="flex flex-wrap gap-x-8 gap-y-2">
              {parts.map((p) => (
                <div key={p.label} className="flex flex-col">
                  <dt className="text-sm text-muted-foreground">{p.label}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{p.count === undefined ? '…' : fmtCount(p.count)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div className="grid border-t pt-2 sm:grid-cols-2 sm:gap-x-10">
          {FLAGS.map(([k, label, description]) => (
            <SwitchRow key={k} label={label} description={description} checked={sel[k]} onChange={(v) => setSel((s) => ({ ...s, [k]: v }))} />
          ))}
        </div>
      </Section>

      <section className="border-t pt-8">
        <h2 className="sr-only">挑選照片</h2>
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : error ? (
          <LoadError error={error} onRetry={onRetry} />
        ) : (
          <>
            {lib?.errors.length ? (
              <Alert variant="destructive" className="mb-6">
                <AlertTitle>部分清單無法讀取</AlertTitle>
                <AlertDescription>{lib.errors.join('；')}</AlertDescription>
              </Alert>
            ) : null}
            <Tabs defaultValue="albums" className="gap-5">
              <TabsList>
                {tab('albums', '相簿', sel.albums.length)}
                {tab('people', '人物', sel.people.length)}
                {tab('tags', '標籤', sel.tags.length)}
              </TabsList>
              <TabsContent value="albums">
                <PickGrid
                  noun="相簿"
                  selected={sel.albums}
                  onToggle={toggle('albums')}
                  items={(lib?.albums ?? []).map((a) => ({ id: a.id, label: a.name, detail: `${fmtCount(a.assetCount ?? 0)} 張`, thumb: a.thumbnailAssetId ? `/api/Admin/Library/${index}/Assets/${a.thumbnailAssetId}/Thumbnail` : null }))}
                />
              </TabsContent>
              <TabsContent value="people">
                <PickGrid
                  noun="人物"
                  round
                  selected={sel.people}
                  onToggle={toggle('people')}
                  items={(lib?.people ?? []).map((p) => ({ id: p.id, label: p.name ?? '', thumb: p.hasThumbnail ? `/api/Admin/Library/${index}/People/${p.id}/Thumbnail` : null }))}
                />
              </TabsContent>
              <TabsContent value="tags">
                <TagCloud tags={(lib?.tags ?? []).map((t) => t.value)} selected={sel.tags} onToggle={toggle('tags')} />
              </TabsContent>
            </Tabs>
          </>
        )}
      </section>
      <SaveBar className="mt-8" dirty={dirty} saving={save.isPending} onSave={() => save.mutate()} onDiscard={() => setSel(saved)} />
    </>
  )
}

interface Item {
  id: string
  label: string
  detail?: string
  thumb: string | null
}

const NoItems = ({ children }: { children: string }) => <p className="rounded-xl border border-dashed px-6 py-14 text-center text-sm text-muted-foreground">{children}</p>

function SearchBox({ noun, value, onChange }: { noun: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative max-w-xs">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" aria-label={`搜尋${noun}`} placeholder={`搜尋${noun}`} value={value} onChange={(e) => onChange(e.target.value)} className="pl-9" />
    </div>
  )
}

const matches = (label: string, search: string) => label.toLowerCase().includes(search.trim().toLowerCase())

function PickGrid({ noun, items, selected, onToggle, round = false }: { noun: string; items: Item[]; selected: string[]; onToggle: (id: string) => void; round?: boolean }) {
  const [search, setSearch] = useState('')
  // What was already chosen comes first. Decided once, so nothing moves while picking.
  const [pinned] = useState(selected)
  const ordered = useMemo(() => [...items].sort((a, b) => Number(pinned.includes(b.id)) - Number(pinned.includes(a.id))), [items, pinned])
  if (items.length === 0) return <NoItems>{`Immich 裡還沒有${noun}`}</NoItems>
  const shown = ordered.filter((it) => matches(it.label, search))
  const shape = round ? 'rounded-full' : 'rounded-lg'
  return (
    <div className="flex flex-col gap-5">
      {items.length > 8 && <SearchBox noun={noun} value={search} onChange={setSearch} />}
      {shown.length === 0 && <NoItems>{`找不到「${search}」`}</NoItems>}
      <div className={cn('grid gap-x-4 gap-y-5', round ? 'grid-cols-3 sm:grid-cols-5 lg:grid-cols-7' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5')}>
        {shown.map((it) => {
          const on = selected.includes(it.id)
          return (
            <button key={it.id} type="button" aria-pressed={on} onClick={() => onToggle(it.id)} className={cn('group flex min-w-0 flex-col gap-2 rounded-lg outline-none', round ? 'items-center text-center' : 'text-left')}>
              <span className={cn('relative block w-full outline-3 outline-offset-2 outline-transparent transition-[outline-color] duration-150 group-focus-visible:outline-ring', shape, on ? 'outline-primary' : 'group-hover:outline-input')}>
                <AuthedImage path={it.thumb} alt="" className={cn('aspect-square', shape)} />
                {on && (
                  <span className={cn('absolute grid size-7 place-items-center rounded-full border-2 border-background bg-primary text-primary-foreground', round ? 'right-0 bottom-0' : 'top-2 right-2')}>
                    <CheckIcon className="size-4" strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className="flex w-full min-w-0 flex-col">
                <span className={cn('truncate text-sm font-medium', !it.label && 'text-muted-foreground')} title={it.label}>
                  {it.label || '未命名'}
                </span>
                {it.detail && <span className="text-sm text-muted-foreground tabular-nums">{it.detail}</span>}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function TagCloud({ tags, selected, onToggle }: { tags: string[]; selected: string[]; onToggle: (id: string) => void }) {
  const [search, setSearch] = useState('')
  if (tags.length === 0) return <NoItems>Immich 裡還沒有標籤</NoItems>
  const shown = tags.filter((t) => matches(t, search))
  return (
    <div className="flex flex-col gap-5">
      {tags.length > 20 && <SearchBox noun="標籤" value={search} onChange={setSearch} />}
      {shown.length === 0 && <NoItems>{`找不到「${search}」`}</NoItems>}
      <div className="flex flex-wrap gap-2">
        {shown.map((t) => {
          const on = selected.includes(t)
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(t)}
              className={cn(
                'flex h-9 max-w-full items-center gap-1.5 rounded-full border border-input bg-card px-4 text-sm transition-colors duration-150 outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
                on && 'border-primary bg-primary text-primary-foreground hover:bg-primary-hover',
              )}
            >
              {on && <CheckIcon className="size-4 shrink-0" />}
              <span className="truncate">{t}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
