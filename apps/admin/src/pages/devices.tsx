import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { ClockTime, ThemeId, type DeviceSettings } from '@cookieframe/shared'
import { z } from 'zod'
import { DeviceActions } from '@/components/device-actions'
import { useDevices } from '@/components/device-select'
import { errText, fmtAgo, PageHeader } from '@/components/page'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { client, ok, THEME_NAMES } from '@/lib/api'

const sizeText = z.string().regex(/^\d{0,5}$/, '請輸入整數')

export const DeviceForm = z.object({
  name: z.string().max(60),
  overrideWidth: sizeText,
  overrideHeight: sizeText,
  rotation: z.enum(['0', '90', '180', '270']),
  theme: ThemeId,
  nightTheme: ThemeId,
  nightStart: ClockTime,
  nightEnd: ClockTime,
  temperature: z.number().min(-100).max(100),
  contrast: z.number().min(0.5).max(1.5),
  saturation: z.number().min(0).max(2),
  gamma: z.number().min(0.5).max(2.5),
  sharpen: z.enum(['none', 'light', 'medium']),
  dither: z.enum(['off', '6bit', '565']),
  jpegQuality: z.number().int().min(40).max(100),
  appUrl: z.union([z.literal(''), z.url('請輸入完整網址，例如 http://192.168.1.20:53287')]),
  lowPower: z.boolean(),
})
type DeviceForm = z.infer<typeof DeviceForm>

export function toForm(s: DeviceSettings): DeviceForm {
  return {
    name: s.name,
    overrideWidth: s.overrideWidth?.toString() ?? '',
    overrideHeight: s.overrideHeight?.toString() ?? '',
    rotation: String(s.rotation) as DeviceForm['rotation'],
    theme: s.theme,
    nightTheme: s.nightTheme,
    nightStart: s.nightStart,
    nightEnd: s.nightEnd,
    temperature: s.calibration.temperature,
    contrast: s.calibration.contrast,
    saturation: s.calibration.saturation,
    gamma: s.calibration.gamma,
    sharpen: s.calibration.sharpen,
    dither: s.calibration.dither,
    jpegQuality: s.calibration.jpegQuality,
    appUrl: s.appUrl ?? '',
    lowPower: s.lowPower,
  }
}

function toPatch(f: DeviceForm, current: DeviceSettings): Partial<DeviceSettings> {
  return {
    name: f.name.trim(),
    overrideWidth: f.overrideWidth ? Number(f.overrideWidth) : null,
    overrideHeight: f.overrideHeight ? Number(f.overrideHeight) : null,
    rotation: Number(f.rotation) as DeviceSettings['rotation'],
    theme: f.theme,
    nightTheme: f.nightTheme,
    nightStart: f.nightStart,
    nightEnd: f.nightEnd,
    calibration: { temperature: f.temperature, contrast: f.contrast, saturation: f.saturation, gamma: f.gamma, sharpen: f.sharpen, dither: f.dither, jpegQuality: f.dither === 'off' ? f.jpegQuality : Math.max(f.jpegQuality, 95) },
    appUrl: f.appUrl || null,
    lowPower: f.lowPower,
    themeOptions: current.themeOptions,
  }
}

export function DevicesPage() {
  const { data } = useDevices()
  const devices = data?.devices ?? []
  const [selected, setSelected] = useState<string | null>(null)
  const device = devices.find((d) => d.id === selected) ?? devices[0]
  return (
    <div>
      <PageHeader title="裝置" description="每台相框各自的解析度、主題、夜間時段與面板校色" />
      {devices.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>還沒有裝置</EmptyTitle>
            <EmptyDescription>相框第一次載入頁面後會自動註冊。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[14rem_1fr]">
          <div className="flex flex-row flex-wrap gap-2 lg:flex-col">
            {devices.map((d) => (
              <Button key={d.id} variant={d.id === device?.id ? 'secondary' : 'ghost'} className="justify-start" onClick={() => setSelected(d.id)}>
                <span className="truncate">{d.name || d.clientIdentifier}</span>
                <Badge variant={d.online ? 'default' : 'outline'} className="ml-auto">
                  {d.online ? '線上' : '離線'}
                </Badge>
              </Button>
            ))}
          </div>
          {device && <DeviceEditor key={device.id + JSON.stringify(device.settings)} device={device} />}
        </div>
      )}
    </div>
  )
}

type DeviceDto = NonNullable<ReturnType<typeof useDevices>['data']>['devices'][number]

function DeviceEditor({ device }: { device: DeviceDto }) {
  const qc = useQueryClient()
  const form = useForm<DeviceForm>({ resolver: zodResolver(DeviceForm), defaultValues: toForm(device.settings) })
  const { register, control, handleSubmit, formState, watch } = form
  const save = useMutation({
    mutationFn: (f: DeviceForm) => ok(client.api.Admin.Devices[':id'].Settings.$put({ param: { id: device.id }, json: toPatch(f, device.settings) })),
    onSuccess: () => {
      toast.success('已儲存，相框會立即重新出圖')
      qc.invalidateQueries({ queryKey: ['devices'] })
    },
    onError: (e) => toast.error(errText(e)),
  })
  const remove = useMutation({
    mutationFn: () => client.api.Admin.Devices[':id'].$delete({ param: { id: device.id } }),
    onSuccess: () => {
      toast.success('已刪除裝置')
      qc.invalidateQueries({ queryKey: ['devices'] })
    },
  })
  const err = formState.errors
  const dither = watch('dither')

  const themeSelect = (name: 'theme' | 'nightTheme', label: string) => (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {Object.entries(THEME_NAMES).map(([id, n]) => (
                  <SelectItem key={id} value={id}>
                    {n}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
      />
    </Field>
  )

  const slider = (name: 'temperature' | 'contrast' | 'saturation' | 'gamma' | 'jpegQuality', label: string, min: number, max: number, step: number) => (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel>{label}</FieldLabel>
            <span className="text-sm text-muted-foreground tabular-nums">{field.value}</span>
          </div>
          <Slider min={min} max={max} step={step} value={[field.value]} onValueChange={([v]) => field.onChange(v)} />
        </Field>
      )}
    />
  )

  return (
    <form onSubmit={handleSubmit((f) => save.mutate(f))} className="flex min-w-0 flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{device.name || device.clientIdentifier}</CardTitle>
          <CardDescription>
            識別碼 {device.clientIdentifier} · 回報 {device.reported ? `${device.reported.width}×${device.reported.height} @${device.reported.dpr}x` : '無'} · 實際出圖{' '}
            {device.renderSize ? `${device.renderSize.width}×${device.renderSize.height}` : '未指定（送 Immich 預覽圖）'} · 最後連線 {fmtAgo(device.lastSeenAt)}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DeviceActions id={device.id} paused={device.paused} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>基本與解析度</CardTitle>
          <CardDescription>手動覆寫會取代相框回報的像素；留白代表使用回報值。</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field data-invalid={!!err.name}>
              <FieldLabel htmlFor="name">名稱</FieldLabel>
              <Input id="name" aria-invalid={!!err.name} {...register('name')} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field data-invalid={!!err.overrideWidth}>
                <FieldLabel htmlFor="ow">寬（px）</FieldLabel>
                <Input id="ow" inputMode="numeric" aria-invalid={!!err.overrideWidth} {...register('overrideWidth')} />
                <FieldError errors={[err.overrideWidth]} />
              </Field>
              <Field data-invalid={!!err.overrideHeight}>
                <FieldLabel htmlFor="oh">高（px）</FieldLabel>
                <Input id="oh" inputMode="numeric" aria-invalid={!!err.overrideHeight} {...register('overrideHeight')} />
                <FieldError errors={[err.overrideHeight]} />
              </Field>
              <Field>
                <FieldLabel>旋轉</FieldLabel>
                <Controller
                  control={control}
                  name="rotation"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {['0', '90', '180', '270'].map((r) => (
                            <SelectItem key={r} value={r}>
                              {r}°
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            </div>
            <Field data-invalid={!!err.appUrl}>
              <FieldLabel htmlFor="appUrl">官方 App 位址（夜間降低背光）</FieldLabel>
              <Input id="appUrl" placeholder="http://192.168.1.20:53287" aria-invalid={!!err.appUrl} {...register('appUrl')} />
              <FieldError errors={[err.appUrl]} />
            </Field>
            <Field orientation="horizontal">
              <Controller control={control} name="lowPower" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
              <FieldLabel>弱效能裝置（相框端關閉動畫與轉場）</FieldLabel>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>主題與夜間時段</CardTitle>
          <CardDescription>
            夜間時段內改用夜間主題。時鐘樣式、字級等細節到
            <Link to="/themes" search={{ device: device.id }} className="mx-1 text-foreground underline underline-offset-4">
              這台相框的主題設定
            </Link>
            調整。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              {themeSelect('theme', '白天主題')}
              {themeSelect('nightTheme', '夜間主題')}
              <Field data-invalid={!!err.nightStart}>
                <FieldLabel htmlFor="ns">夜間開始</FieldLabel>
                <Input id="ns" type="time" aria-invalid={!!err.nightStart} {...register('nightStart')} />
              </Field>
              <Field data-invalid={!!err.nightEnd}>
                <FieldLabel htmlFor="ne">夜間結束</FieldLabel>
                <Input id="ne" type="time" aria-invalid={!!err.nightEnd} {...register('nightEnd')} />
              </Field>
            </div>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>面板校色與編碼</CardTitle>
          <CardDescription>預設不調整。開啟抖色時品質會自動提高到 95 以上。</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldSet>
            <FieldLegend className="sr-only">校色</FieldLegend>
            <FieldGroup>
              <div className="grid gap-6 sm:grid-cols-2">
                {slider('temperature', '色溫', -100, 100, 1)}
                {slider('contrast', '對比', 0.5, 1.5, 0.01)}
                {slider('saturation', '飽和', 0, 2, 0.01)}
                {slider('gamma', 'Gamma', 0.5, 2.5, 0.01)}
                {slider('jpegQuality', 'JPEG 品質', 40, 100, 1)}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel>銳利度</FieldLabel>
                  <Controller
                    control={control}
                    name="sharpen"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="none">不調整</SelectItem>
                            <SelectItem value="light">輕微</SelectItem>
                            <SelectItem value="medium">中等</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </Field>
                <Field>
                  <FieldLabel>抖色</FieldLabel>
                  <Controller
                    control={control}
                    name="dither"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="off">關閉</SelectItem>
                            <SelectItem value="6bit">模擬 6-bit 面板</SelectItem>
                            <SelectItem value="565">模擬 5-6-5 面板</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {dither !== 'off' && <FieldDescription>檔案會明顯變大。</FieldDescription>}
                </Field>
              </div>
            </FieldGroup>
          </FieldSet>
        </CardContent>
      </Card>

      <div className="flex items-center gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Spinner data-icon="inline-start" />}
          儲存
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline" className="ml-auto">
              刪除裝置
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>刪除這台裝置？</AlertDialogTitle>
              <AlertDialogDescription>設定會一併移除；相框再次連線時會以預設值重新建立。</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction onClick={() => remove.mutate()}>刪除</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </form>
  )
}
