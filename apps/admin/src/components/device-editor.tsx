import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import type { DeviceSettings } from '@cookieframe/shared'
import { z } from 'zod'
import type { DeviceDto } from '@/components/device-select'
import { errText } from '@/components/page'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { client, ok } from '@/lib/api'

const sizeText = z.string().regex(/^\d{0,5}$/, '請輸入整數')

const DeviceForm = z.object({
  name: z.string().max(60),
  overrideWidth: sizeText,
  overrideHeight: sizeText,
  rotation: z.enum(['0', '90', '180', '270']),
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

function toForm(s: DeviceSettings): DeviceForm {
  return {
    name: s.name,
    overrideWidth: s.overrideWidth?.toString() ?? '',
    overrideHeight: s.overrideHeight?.toString() ?? '',
    rotation: String(s.rotation) as DeviceForm['rotation'],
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

function toPatch(f: DeviceForm): Partial<DeviceSettings> {
  return {
    name: f.name.trim(),
    overrideWidth: f.overrideWidth ? Number(f.overrideWidth) : null,
    overrideHeight: f.overrideHeight ? Number(f.overrideHeight) : null,
    rotation: Number(f.rotation) as DeviceSettings['rotation'],
    calibration: { temperature: f.temperature, contrast: f.contrast, saturation: f.saturation, gamma: f.gamma, sharpen: f.sharpen, dither: f.dither, jpegQuality: f.dither === 'off' ? f.jpegQuality : Math.max(f.jpegQuality, 95) },
    appUrl: f.appUrl || null,
    lowPower: f.lowPower,
  }
}

/** Everything about the frame except its theme, which `ThemeEditor` saves on its own. */
export function DeviceEditor({ device }: { device: DeviceDto }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const form = useForm<DeviceForm>({ resolver: zodResolver(DeviceForm), defaultValues: toForm(device.settings) })
  const { register, control, handleSubmit, formState, watch } = form
  const save = useMutation({
    mutationFn: (f: DeviceForm) => ok(client.api.Admin.Devices[':id'].Settings.$put({ param: { id: device.id }, json: toPatch(f) })),
    onSuccess: (saved) => {
      toast.success('已儲存，相框會立即重新出圖')
      form.reset(toForm(saved.settings))
      qc.invalidateQueries({ queryKey: ['devices'] })
    },
    onError: (e) => toast.error(errText(e)),
  })
  const remove = useMutation({
    mutationFn: () => client.api.Admin.Devices[':id'].$delete({ param: { id: device.id } }),
    onSuccess: () => {
      toast.success('已刪除相框')
      qc.invalidateQueries({ queryKey: ['devices'] })
      navigate({ to: '/devices' })
    },
  })
  const err = formState.errors
  const dither = watch('dither')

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
    <form onSubmit={handleSubmit((f) => save.mutate(f))} className="flex min-w-0 max-w-3xl flex-col gap-6">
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
              刪除相框
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>刪除這台相框？</AlertDialogTitle>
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
