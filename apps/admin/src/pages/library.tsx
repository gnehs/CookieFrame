import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckIcon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AuthedImage } from '@/components/authed-image'
import { errText, PageHeader } from '@/components/page'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { client, legacy, ok, type AccountDto, type ImmichFrameSettings } from '@/lib/api'
import { useDebounced } from '@/hooks/use-debounced'
import { cn } from '@/lib/utils'

interface Pick {
  id: string
  label: string
  detail?: string
  thumb: string | null
}

function PickGrid({ items, selected, onToggle }: { items: Pick[]; selected: string[]; onToggle: (id: string) => void }) {
  if (items.length === 0) return <p className="py-8 text-center text-sm text-muted-foreground">Immich 裡沒有可選的項目</p>
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {items.map((it) => {
        const on = selected.includes(it.id)
        return (
          <button
            key={it.id}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(it.id)}
            className={cn('relative flex flex-col overflow-hidden rounded-lg border bg-card text-left transition-colors hover:bg-accent', on && 'border-primary ring-2 ring-primary')}
          >
            <AuthedImage path={it.thumb} alt={it.label} className="aspect-square rounded-none" />
            {on && (
              <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <CheckIcon className="size-4" />
              </span>
            )}
            <span className="flex flex-col p-2">
              <span className="truncate text-sm font-medium">{it.label || '（未命名）'}</span>
              {it.detail && <span className="text-xs text-muted-foreground">{it.detail}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

const useLibrary = () => useQuery({ queryKey: ['library'], queryFn: () => ok(client.api.Admin.Library.$get()), staleTime: 60_000 })
type LibAccount = NonNullable<ReturnType<typeof useLibrary>['data']>['accounts'][number]

export function LibraryPage() {
  const settings = useQuery({ queryKey: ['immich-settings'], queryFn: legacy.getSettings, staleTime: 0 })
  const lib = useLibrary()
  const [index, setIndex] = useState(0)

  if (settings.isPending || lib.isPending) return <Skeleton className="h-64 w-full" />
  const account = settings.data?.Accounts[index]
  const libAccount = lib.data?.accounts.find((a) => a.index === index)
  return (
    <div>
      <PageHeader title="照片來源" description="用縮圖挑選要播放的相簿、人物與標籤，並即時顯示符合的張數" />
      {!account ? (
        <Alert>
          <AlertTitle>尚未設定 Immich 帳號</AlertTitle>
          <AlertDescription>請先以 Settings.json 匯入，或使用相容的 /api/Admin/Settings 設定帳號。</AlertDescription>
        </Alert>
      ) : (
        <div className="flex flex-col gap-4">
          {settings.data!.Accounts.length > 1 && (
            <Tabs value={String(index)} onValueChange={(v) => setIndex(Number(v))}>
              <TabsList>
                {settings.data!.Accounts.map((a, i) => (
                  <TabsTrigger key={i} value={String(i)}>
                    {a.immichServerUrl}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
          <SourceEditor key={`${index}-${JSON.stringify(account)}`} index={index} account={account} lib={libAccount} all={settings.data!} />
        </div>
      )}
    </div>
  )
}

type CountJson = { account: number; albumIds?: string[]; personIds?: string[]; tagIds?: string[]; isFavorite?: boolean }
function useCount(key: string, json: CountJson, enabled: boolean) {
  return useQuery({ queryKey: ['count', key, json], enabled, queryFn: () => ok(client.api.Admin.Library.Count.$post({ json })).then((r) => r.count) })
}

function SourceEditor({ index, account, lib, all }: { index: number; account: AccountDto; lib: LibAccount | undefined; all: ImmichFrameSettings }) {
  const qc = useQueryClient()
  const [albums, setAlbums] = useState(account.albums)
  const [people, setPeople] = useState(account.people)
  const [tags, setTags] = useState(account.tags)
  const [flags, setFlags] = useState({ showFavorites: account.showFavorites, showMemories: account.showMemories, showVideos: account.showVideos, showArchived: account.showArchived })
  const toggle = (set: (f: (v: string[]) => string[]) => void) => (id: string) => set((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]))

  const tagIds = (lib?.tags ?? []).filter((t) => tags.includes(t.value)).map((t) => t.id)
  const sel = useDebounced({ albums, people, tagIds, fav: flags.showFavorites }, 300)
  const cAlbums = useCount('albums', { account: index, albumIds: sel.albums }, sel.albums.length > 0)
  const cPeople = useCount('people', { account: index, personIds: sel.people }, sel.people.length > 0)
  const cTags = useCount('tags', { account: index, tagIds: sel.tagIds }, sel.tagIds.length > 0)
  const cFav = useCount('fav', { account: index, isFavorite: true }, sel.fav)
  const matching = useQuery({ queryKey: ['matching'], queryFn: () => ok(client.api.Admin.Library.Matching.$get()), staleTime: 0 })

  const save = useMutation({
    mutationFn: () => legacy.putSettings({ ...all, Accounts: all.Accounts.map((a, i) => (i === index ? { ...a, ...flags, albums, people, tags } : a)) }),
    onSuccess: (r) => {
      toast.success('已儲存照片來源')
      r.warnings.forEach((w) => toast.warning(w))
      qc.invalidateQueries({ queryKey: ['immich-settings'] })
      qc.invalidateQueries({ queryKey: ['matching'] })
    },
    onError: (e) => toast.error(errText(e)),
  })
  const flag = (k: keyof typeof flags, label: string) => (
    <Field orientation="horizontal">
      <Switch checked={flags[k]} onCheckedChange={(v) => setFlags((f) => ({ ...f, [k]: v }))} />
      <FieldLabel>{label}</FieldLabel>
    </Field>
  )

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>目前符合條件的照片</CardTitle>
          <CardDescription>各來源以「或」合併；以下為每個來源單獨的張數，總數以已儲存的設定計算。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">已儲存的總數：{matching.data?.total ?? '…'}</Badge>
            {sel.fav && <Badge variant="outline">最愛：{cFav.data ?? '…'}</Badge>}
            {albums.length > 0 && <Badge variant="outline">相簿（{albums.length}）：{cAlbums.data ?? '…'}</Badge>}
            {people.length > 0 && <Badge variant="outline">人物（{people.length}）：{cPeople.data ?? '…'}</Badge>}
            {tags.length > 0 && <Badge variant="outline">標籤（{tags.length}）：{cTags.data ?? '…'}</Badge>}
          </div>
          <FieldGroup className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {flag('showFavorites', '加入最愛照片')}
            {flag('showMemories', '回憶')}
            {flag('showVideos', '影片（取一格）')}
            {flag('showArchived', '封存照片')}
          </FieldGroup>
        </CardContent>
      </Card>

      {lib?.errors.length ? (
        <Alert variant="destructive">
          <AlertTitle>讀取 Immich 清單時發生錯誤</AlertTitle>
          <AlertDescription>{lib.errors.join('；')}</AlertDescription>
        </Alert>
      ) : null}

      <Tabs defaultValue="albums">
        <TabsList>
          <TabsTrigger value="albums">相簿</TabsTrigger>
          <TabsTrigger value="people">人物</TabsTrigger>
          <TabsTrigger value="tags">標籤</TabsTrigger>
        </TabsList>
        <TabsContent value="albums" className="pt-4">
          <PickGrid
            selected={albums}
            onToggle={toggle(setAlbums)}
            items={(lib?.albums ?? []).map((a) => ({ id: a.id, label: a.name, detail: `${a.assetCount} 張`, thumb: a.thumbnailAssetId ? `/api/Admin/Library/${index}/Assets/${a.thumbnailAssetId}/Thumbnail` : null }))}
          />
        </TabsContent>
        <TabsContent value="people" className="pt-4">
          <PickGrid
            selected={people}
            onToggle={toggle(setPeople)}
            items={(lib?.people ?? []).map((p) => ({ id: p.id, label: p.name ?? '', thumb: p.hasThumbnail ? `/api/Admin/Library/${index}/People/${p.id}/Thumbnail` : null }))}
          />
        </TabsContent>
        <TabsContent value="tags" className="pt-4">
          <div className="flex flex-wrap gap-2">
            {(lib?.tags ?? []).length === 0 && <p className="py-8 text-sm text-muted-foreground">Immich 裡沒有標籤</p>}
            {(lib?.tags ?? []).map((t) => (
              <Button key={t.id} type="button" size="sm" variant={tags.includes(t.value) ? 'default' : 'outline'} onClick={() => toggle(setTags)(t.value)}>
                {t.value}
              </Button>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      <div>
        <Button onClick={() => save.mutate()} disabled={save.isPending}>
          {save.isPending && <Spinner data-icon="inline-start" />}
          儲存照片來源
        </Button>
      </div>
    </div>
  )
}
