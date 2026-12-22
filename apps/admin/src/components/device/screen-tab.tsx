import { ChevronRightIcon, RotateCcwIcon } from 'lucide-react'
import { useFormContext } from 'react-hook-form'
import { PanelCalibration } from '@cookieframe/shared'
import type { DeviceDto } from '@/components/device-select'
import { DITHER_MIN_QUALITY, draftSize, type Draft } from '@/components/device/draft'
import { SelectField, SliderField, SwitchField } from '@/components/device/fields'
import { Confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

const DEFAULT_CALIBRATION = PanelCalibration.parse({})
const signed = (v: number) => (v > 0 ? `+${v}` : String(v))
const percent = (v: number) => `${Math.round(v * 100)}%`

export function ScreenTab({ device, onRemove }: { device: DeviceDto; onRemove: () => void }) {
  const { register, watch, setValue, formState } = useFormContext<Draft>()
  const err = formState.errors
  const [calibration, dither] = watch(['calibration', 'calibration.dither'])
  const reported = draftSize({ overrideWidth: '', overrideHeight: '' }, device)
  const adjusted = (Object.keys(DEFAULT_CALIBRATION) as (keyof PanelCalibration)[]).some((k) => calibration[k] !== DEFAULT_CALIBRATION[k])
  return (
    <div className="flex flex-col gap-6">
      <Field data-invalid={!!err.name}>
        <FieldLabel htmlFor="name">名稱</FieldLabel>
        <Input id="name" placeholder={device.clientIdentifier} aria-invalid={!!err.name} {...register('name')} />
        <FieldError errors={[err.name]} />
      </Field>
      <SelectField name="rotation" label="旋轉畫面" options={{ '0': '不旋轉', '90': '90°', '180': '180°', '270': '270°' }} />
      <SwitchField name="lowPower" label="舊平板模式" description="關閉相框上的動畫與轉場。" />

      <div className="flex flex-col gap-5 border-t pt-6">
        <div className="flex h-8 items-center justify-between">
          <h3 className="text-sm font-semibold">螢幕校色</h3>
          {adjusted && (
            <Button type="button" variant="ghost" size="sm" className="-mr-2" onClick={() => setValue('calibration', DEFAULT_CALIBRATION, { shouldDirty: true })}>
              <RotateCcwIcon data-icon="inline-start" />
              恢復預設
            </Button>
          )}
        </div>
        <SliderField name="calibration.temperature" label="色溫" min={-100} max={100} step={1} format={signed} />
        <SliderField name="calibration.contrast" label="對比" min={0.5} max={1.5} step={0.01} format={percent} />
        <SliderField name="calibration.saturation" label="飽和度" min={0} max={2} step={0.01} format={percent} />
        <SliderField name="calibration.gamma" label="Gamma" min={0.5} max={2.5} step={0.01} format={(v) => v.toFixed(2)} />
        <SelectField name="calibration.sharpen" label="銳利化" options={{ none: '關閉', light: '輕微', medium: '中等' }} />
      </div>

      <details className="group border-t pt-5">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-sm text-sm font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon className="size-4 transition-transform duration-150 group-open:rotate-90" />
          進階
        </summary>
        <div className="flex flex-col gap-6 pt-5">
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-3">
              <Field data-invalid={!!err.overrideWidth}>
                <FieldLabel htmlFor="ow">寬（像素）</FieldLabel>
                <Input id="ow" inputMode="numeric" placeholder={String(reported.width)} aria-invalid={!!err.overrideWidth} {...register('overrideWidth')} />
                <FieldError errors={[err.overrideWidth]} />
              </Field>
              <Field data-invalid={!!err.overrideHeight}>
                <FieldLabel htmlFor="oh">高（像素）</FieldLabel>
                <Input id="oh" inputMode="numeric" placeholder={String(reported.height)} aria-invalid={!!err.overrideHeight} {...register('overrideHeight')} />
                <FieldError errors={[err.overrideHeight]} />
              </Field>
            </div>
            <FieldDescription>留白時使用{device.reported ? '相框回報的解析度' : '預設解析度'}。</FieldDescription>
          </div>
          <SelectField name="calibration.dither" label="抖色" options={{ off: '關閉', '6bit': '6-bit 面板', '565': '5-6-5 面板' }} description={<FieldDescription>減少漸層的色帶。開啟後檔案會明顯變大。</FieldDescription>} />
          {dither === 'off' ? (
            <SliderField name="calibration.jpegQuality" label="JPEG 品質" min={40} max={100} step={1} format={String} />
          ) : (
            <p className="text-sm text-muted-foreground">開啟抖色時，JPEG 品質固定在 {DITHER_MIN_QUALITY} 以上。</p>
          )}
          <Field data-invalid={!!err.appUrl}>
            <FieldLabel htmlFor="appUrl">ImmichFrame App 位址</FieldLabel>
            <Input id="appUrl" inputMode="url" placeholder="http://192.168.1.20:53287" aria-invalid={!!err.appUrl} {...register('appUrl')} />
            <FieldError errors={[err.appUrl]} />
            <FieldDescription>用來在夜間降低螢幕亮度。</FieldDescription>
          </Field>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">識別碼</dt>
            <dd className="break-all">{device.clientIdentifier}</dd>
            <dt className="text-muted-foreground">瀏覽器</dt>
            <dd className="break-words">{device.userAgent || '未回報'}</dd>
          </dl>
          <Confirm title="刪除這台相框？" description="它的設定會一併移除。相框再次連線時，會以預設值重新出現並等待確認。" action="刪除" onConfirm={onRemove}>
            <Button type="button" variant="outline" className="self-start text-destructive hover:text-destructive">
              刪除相框
            </Button>
          </Confirm>
        </div>
      </details>
    </div>
  )
}
