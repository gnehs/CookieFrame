import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { ChevronLeftIcon, ShuffleIcon } from 'lucide-react'
import { useState } from 'react'
import { FormProvider, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { useBlobUrl } from '@/components/authed-image'
import { ApproveButton, DeviceActions } from '@/components/device-actions'
import { deviceName, useDevices, type DeviceDto } from '@/components/device-select'
import { ClockTab } from '@/components/device/clock-tab'
import { themes } from '@cookieframe/themes'
import { Draft, draftSize, lookOf, toDraft, toSettings } from '@/components/device/draft'
import { usePreview, type Preview } from '@/components/device/preview'
import { ScreenTab } from '@/components/device/screen-tab'
import { ThemeTab, type Slot } from '@/components/device/theme-tab'
import { Bezel, framePath, frameTransition, StatusDot, statusText } from '@/components/frame'
import { errText, fmtAgo, LoadError, Page, PageHeader, useTitle } from '@/components/page'
import { SaveBar } from '@/components/save-bar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { client, ok } from '@/lib/api'
import { useSlotCanvas } from '@/render/engine'
import { cn } from '@/lib/utils'
import { Code } from '@/pages/overview'

export function DevicePage() {
  const { id } = useParams({ from: '/devices/$id' })
  const q = useDevices()
  const device = q.data?.devices.find((d) => d.id === id)
  if (device) return <Editor key={device.id} device={device} />
  return (
    <Page>
      {q.isPending ? (
        <Skeleton className="h-96 w-full" />
      ) : !q.data ? (
        <LoadError error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <PageHeader title="找不到這台相框" description="它可能已經被刪除。相框再次連線時會重新出現。" />
          <Button asChild variant="outline">
            <Link to="/devices">查看所有相框</Link>
          </Button>
        </>
      )}
    </Page>
  )
}

/** The frame as it will look on the left, everything that can be changed about it on the right. */
function Editor({ device }: { device: DeviceDto }) {
  useTitle(deviceName(device))
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [tab, setTab] = useState('theme')
  const [chosen, setSlot] = useState<Slot>('theme')
  const [shuffle, setShuffle] = useState(0)
  const form = useForm<Draft>({ resolver: zodResolver(Draft), defaultValues: toDraft(device.settings) })
  const draft = form.watch()
  const slot = draft.nightEnabled ? chosen : 'theme'

  const preview = usePreview(device.id, lookOf(draft, device, draft[slot]), shuffle)

  const save = useMutation({
    mutationFn: (d: Draft) => ok(client.api.Admin.Devices[':id'].Settings.$put({ param: { id: device.id }, json: toSettings(d) })),
    onSuccess: (saved, sent) => {
      toast.success('已儲存，相框會立即更新')
      // Edits made while saving stay in the form as unsaved.
      const now = form.getValues()
      form.reset(toDraft(saved.settings))
      if (JSON.stringify(now) !== JSON.stringify(sent)) for (const k of Object.keys(now) as (keyof Draft)[]) form.setValue(k, now[k], { shouldDirty: true })
      void qc.invalidateQueries({ queryKey: ['devices'] })
      void qc.invalidateQueries({ queryKey: ['overview'] })
    },
    onError: (e) => toast.error(errText(e)),
  })
  const remove = useMutation({
    mutationFn: async () => {
      const res = await client.api.Admin.Devices[':id'].$delete({ param: { id: device.id } })
      if (!res.ok) throw new Error('刪除失敗')
    },
    onSuccess: async () => {
      toast.success('已刪除相框')
      await navigate({ to: '/devices', ignoreBlocker: true })
      void qc.invalidateQueries({ queryKey: ['devices'] })
      void qc.invalidateQueries({ queryKey: ['overview'] })
    },
    onError: (e) => toast.error(errText(e)),
  })
  // An error on a hidden tab would go unseen.
  const submit = form.handleSubmit((d) => save.mutate(d), (errors) => setTab(errors.nightStart || errors.nightEnd ? 'theme' : 'screen'))
  const size = draftSize(draft, device)

  return (
    <FormProvider {...form}>
      <div className="flex flex-1 flex-col xl:grid xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="wall dark sticky top-0 z-10 flex flex-col overflow-hidden px-4 pt-3 pb-3 sm:px-8 xl:h-svh xl:pt-8 xl:pb-8">
          <header className="flex items-center gap-x-3 sm:gap-x-4">
            <Button asChild variant="ghost" size="icon" className="-ml-2">
              <Link to="/devices" aria-label="所有相框" title="所有相框">
                <ChevronLeftIcon className="size-5" />
              </Link>
            </Button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg font-semibold tracking-tight sm:text-2xl">{deviceName(device)}</h1>
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <StatusDot device={device} />
                <span className="truncate">
                  {statusText(device)}
                  {!device.online && `，最後連線：${fmtAgo(device.lastSeenAt)}`}
                </span>
              </p>
            </div>
            {device.approved ? (
              device.online && <DeviceActions id={device.id} name={deviceName(device)} paused={device.paused} online={device.online} />
            ) : (
              <div className="flex items-center gap-4">
                <Code code={device.code} />
                <ApproveButton id={device.id} />
              </div>
            )}
          </header>
          <Stage device={device} ratio={size.width / size.height} preview={preview} depth={themes[draft[slot]].popOut?.(draft.themeOptions) ? 'popOut' : themes[draft[slot]].needsMatte ? 'clock' : null} onShuffle={() => setShuffle((n) => n + 1)} />
        </div>

        <form onSubmit={submit} noValidate className="flex flex-col border-l px-4 pt-5 pb-4 sm:px-8 xl:px-6 xl:pt-8">
          <Tabs value={tab} onValueChange={setTab} className="mb-10 gap-6">
            <TabsList className="w-full">
              <TabsTrigger value="theme">主題</TabsTrigger>
              <TabsTrigger value="clock">時鐘與文字</TabsTrigger>
              <TabsTrigger value="screen">螢幕</TabsTrigger>
            </TabsList>
            <TabsContent value="theme">
              <ThemeTab slot={slot} onSlot={setSlot} ratio={size.width / size.height} preview={preview} />
            </TabsContent>
            <TabsContent value="clock">
              <ClockTab themes={draft.nightEnabled ? [draft.theme, draft.nightTheme] : [draft.theme]} />
            </TabsContent>
            <TabsContent value="screen">
              <ScreenTab device={device} onRemove={() => remove.mutate()} />
            </TabsContent>
          </Tabs>
          <SaveBar className="mt-auto" dirty={form.formState.isDirty} saving={save.isPending} onSave={() => void submit()} onDiscard={() => form.reset()} />
        </form>
      </div>
    </FormProvider>
  )
}

/** The preview in its frame, as large as the wall allows. */
function Stage({ device, ratio, preview, depth, onShuffle }: { device: DeviceDto; ratio: number; preview: Preview; depth: Depth; onShuffle: () => void }) {
  // Until the first preview arrives, the frame keeps showing what it showed on the page before.
  const { data: now } = useBlobUrl(framePath(device), device.frameId)
  const url = preview.url ?? now
  const screen = useSlotCanvas('stage')
  const glow = useSlotCanvas('stage')
  return (
    <div className="flex min-h-0 flex-1 flex-col [--stage:30svh] sm:[--stage:40svh] xl:[--stage:calc(100svh-17rem)]">
      <div className="hidden flex-3 xl:block" />
      <div className="pt-4 xl:pt-6">
        <Bezel ratio={ratio} glow={preview.live ? <canvas ref={glow} /> : url && <img src={url} alt="" />} className="z-10 mx-auto" style={{ width: `min(94%, calc(var(--stage) * ${ratio.toFixed(4)}))`, ...frameTransition(device.id) }}>
          {url ? <img src={url} alt="" className="absolute inset-0 size-full object-cover" /> : <Skeleton className="absolute inset-0 rounded-none" />}
          <canvas ref={screen} role="img" aria-label="套用目前設定後的預覽" className={cn('absolute inset-0 size-full object-cover', !preview.live && 'invisible')} />
          {preview.busy && (
            <span className="absolute top-3 right-3 grid size-8 place-items-center rounded-full bg-popover text-popover-foreground shadow-md">
              <Spinner />
            </span>
          )}
        </Bezel>
        <div className="shelf" />
      </div>
      <div className="relative mx-auto flex w-full max-w-3xl items-center gap-4 pt-3 xl:pt-5">
        <p role="status" className="line-clamp-2 min-w-0 flex-1 text-sm text-muted-foreground">
          {preview.error ? `無法產生預覽：${errText(preview.error)}` : preview.subject && describeSubject(preview.subject, depth)}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={onShuffle} disabled={preview.busy}>
          <ShuffleIcon data-icon="inline-start" />
          換張照片預覽
        </Button>
      </div>
      <div className="hidden flex-1 xl:block" />
    </div>
  )
}

/** What the theme uses the cut-out for: covering the clock, or rising out of the picture. */
type Depth = 'clock' | 'popOut' | null

/** What the subject does in this picture, and why not when it does nothing. */
function describeSubject(p: NonNullable<Preview['subject']>, depth: Depth): string {
  if (!depth) return ''
  if (depth === 'popOut') {
    if (p.poppedOut) return '人物會探出上方黑邊。'
    return p.hasMatte ? '這張照片的構圖不適合出框，人物會留在畫面內。' : '這張照片沒有去背遮罩，人物會留在畫面內。'
  }
  if (!p.hasMatte) return '這張照片沒有去背遮罩，時鐘會在最上層。'
  return p.reason ? `時鐘在最上層：${p.reason}` : '人物會遮住部分時鐘。'
}
