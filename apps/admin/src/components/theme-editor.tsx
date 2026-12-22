import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { ShuffleIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import type { ThemeId, ThemeOptions } from '@cookieframe/shared'
import { deviceName, type DeviceDto } from '@/components/device-select'
import { errText } from '@/components/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Slider } from '@/components/ui/slider'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { client, fetchBlob, ok, THEME_NAMES } from '@/lib/api'
import { useDebounced } from '@/hooks/use-debounced'

const SHOW_LABELS = { clock: '時鐘', date: '日期', weather: '天氣', calendar: '行程', location: '地點' } as const

/** Which of the frame's two themes is being edited; the text options below apply to both. */
type Slot = 'theme' | 'nightTheme'

export function ThemeEditor({ device }: { device: DeviceDto }) {
  const qc = useQueryClient()
  const [slot, setSlot] = useState<Slot>('theme')
  const [assigned, setAssigned] = useState<Record<Slot, ThemeId>>({ theme: device.settings.theme, nightTheme: device.settings.nightTheme })
  const theme = assigned[slot]
  const [night, setNight] = useState({ nightStart: device.settings.nightStart, nightEnd: device.settings.nightEnd })
  const [pinned, setPinned] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const { control, register, watch } = useForm<ThemeOptions>({ defaultValues: device.settings.themeOptions })
  const options = watch()
  const params = useDebounced({ theme, options: JSON.stringify(options), pinned, nonce }, 450)

  const preview = useQuery({
    queryKey: ['preview', device.id, params],
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: Infinity,
    queryFn: async () => {
      const { blob, headers } = await fetchBlob('/api/Admin/Preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deviceId: device.id, theme: params.theme, options: JSON.parse(params.options), assetId: params.pinned ?? undefined, maxEdge: 960 }),
      })
      return { url: URL.createObjectURL(blob), assetId: headers.get('x-asset-id') || null, hasMatte: headers.get('x-has-matte') === '1', reason: decodeURIComponent(headers.get('x-occlusion-reason') ?? '') }
    },
  })
  const fetchedAsset = preview.data?.assetId
  useEffect(() => {
    if (fetchedAsset && !pinned) setPinned(fetchedAsset)
  }, [fetchedAsset, pinned])

  const save = useMutation({
    mutationFn: () => ok(client.api.Admin.Devices[':id'].Settings.$put({ param: { id: device.id }, json: { ...assigned, ...night, themeOptions: options } })),
    onSuccess: () => {
      toast.success(`已儲存「${deviceName(device)}」的主題`)
      qc.invalidateQueries({ queryKey: ['devices'] })
    },
    onError: (e) => toast.error(errText(e)),
  })

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="relative overflow-hidden rounded-lg border bg-black">
          {preview.data ? <img src={preview.data.url} alt="主題預覽" className="block w-full" /> : <Skeleton className="aspect-video w-full" />}
          {preview.isFetching && (
            <div className="absolute top-3 right-3 rounded-full bg-background p-1.5 text-foreground shadow">
              <Spinner />
            </div>
          )}
        </div>
        {preview.isError && <p className="text-sm text-destructive">預覽失敗：{errText(preview.error)}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={preview.data?.hasMatte ? 'default' : 'secondary'}>{preview.data?.hasMatte ? '有景深遮罩' : '無景深遮罩'}</Badge>
          {preview.data?.reason && <span className="text-sm text-muted-foreground">時鐘未被遮擋：{preview.data.reason}</span>}
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => (setPinned(null), setNonce((n) => n + 1))}>
            <ShuffleIcon data-icon="inline-start" />
            換一張照片
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>主題</CardTitle>
            <CardDescription>夜間時段會自動換成夜間主題。</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Tabs value={slot} onValueChange={(v) => setSlot(v as Slot)}>
              <TabsList className="w-full">
                <TabsTrigger value="theme">白天</TabsTrigger>
                <TabsTrigger value="nightTheme">夜間</TabsTrigger>
              </TabsList>
            </Tabs>
            <ToggleGroup type="single" variant="outline" value={theme} onValueChange={(v) => v && setAssigned((a) => ({ ...a, [slot]: v as ThemeId }))} className="flex w-full flex-wrap justify-start">
              {Object.entries(THEME_NAMES).map(([id, n]) => (
                <ToggleGroupItem key={id} value={id}>
                  {n}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {slot === 'nightTheme' && (
              <div className="grid grid-cols-2 gap-4">
                <Field>
                  <FieldLabel htmlFor="ns">夜間開始</FieldLabel>
                  <Input id="ns" type="time" required value={night.nightStart} onChange={(e) => setNight((n) => ({ ...n, nightStart: e.target.value }))} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ne">夜間結束</FieldLabel>
                  <Input id="ne" type="time" required value={night.nightEnd} onChange={(e) => setNight((n) => ({ ...n, nightEnd: e.target.value }))} />
                </Field>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>時鐘與文字</CardTitle>
            <CardDescription>白天和夜間主題共用這些設定。</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Controller
                control={control}
                name="fontScale"
                render={({ field }) => (
                  <Field>
                    <div className="flex justify-between">
                      <FieldLabel>字級</FieldLabel>
                      <span className="text-sm text-muted-foreground tabular-nums">{field.value.toFixed(2)}×</span>
                    </div>
                    <Slider min={0.5} max={2} step={0.05} value={[field.value]} onValueChange={([v]) => field.onChange(v)} />
                  </Field>
                )}
              />
              <Controller
                control={control}
                name="margin"
                render={({ field }) => (
                  <Field>
                    <div className="flex justify-between">
                      <FieldLabel>邊距</FieldLabel>
                      <span className="text-sm text-muted-foreground tabular-nums">{Math.round(field.value * 100)}%</span>
                    </div>
                    <Slider min={0} max={0.2} step={0.005} value={[field.value]} onValueChange={([v]) => field.onChange(v)} />
                  </Field>
                )}
              />
              <Controller
                control={control}
                name="color"
                render={({ field }) => (
                  <Field>
                    <div className="flex items-center justify-between">
                      <FieldLabel>顏色自動</FieldLabel>
                      <Switch checked={field.value === 'auto'} onCheckedChange={(v) => field.onChange(v ? 'auto' : '#ffffff')} />
                    </div>
                    {field.value !== 'auto' && <Input type="color" value={field.value} onChange={(e) => field.onChange(e.target.value)} className="h-9 w-20 p-1" />}
                  </Field>
                )}
              />
              <Field>
                <FieldLabel htmlFor="df">日期格式</FieldLabel>
                <Input id="df" {...register('dateFormat')} />
              </Field>
              {theme === 'lockscreen' && (
                <Controller
                  control={control}
                  name="clockStyle"
                  render={({ field }) => (
                    <Field>
                      <FieldLabel>時鐘樣式</FieldLabel>
                      <ToggleGroup type="single" variant="outline" value={field.value} onValueChange={(v) => v && field.onChange(v)} className="justify-start">
                        <ToggleGroupItem value="solid">實心</ToggleGroupItem>
                        <ToggleGroupItem value="glass">玻璃</ToggleGroupItem>
                      </ToggleGroup>
                    </Field>
                  )}
                />
              )}
              <Controller
                control={control}
                name="hour12"
                render={({ field }) => (
                  <Field orientation="horizontal">
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                    <FieldLabel>12 小時制</FieldLabel>
                  </Field>
                )}
              />
              <div className="flex flex-wrap gap-4">
                {(Object.keys(SHOW_LABELS) as (keyof typeof SHOW_LABELS)[]).map((k) => (
                  <Controller
                    key={k}
                    control={control}
                    name={`show.${k}`}
                    render={({ field }) => (
                      <Field orientation="horizontal" className="w-auto">
                        <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} />
                        <FieldLabel>{SHOW_LABELS[k]}</FieldLabel>
                      </Field>
                    )}
                  />
                ))}
              </div>
            </FieldGroup>
          </CardContent>
        </Card>
        <Button onClick={() => save.mutate()} disabled={save.isPending} className="self-start">
          {save.isPending && <Spinner data-icon="inline-start" />}
          儲存主題
        </Button>
      </div>
    </div>
  )
}
