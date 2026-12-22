import type { ReactNode } from 'react'
import { useController, useFormContext } from 'react-hook-form'
import type { Draft } from '@/components/device/draft'
import { SwitchRow } from '@/components/switch-row'
import { Field, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'

type SliderName = 'themeOptions.fontScale' | 'themeOptions.glassClarity' | 'themeOptions.margin' | `calibration.${'temperature' | 'contrast' | 'saturation' | 'gamma' | 'jpegQuality'}`

export function SliderField({ name, label, min, max, step, format }: { name: SliderName; label: string; min: number; max: number; step: number; format: (v: number) => string }) {
  const { control } = useFormContext<Draft>()
  const { field } = useController({ control, name })
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground tabular-nums">{format(field.value)}</span>
      </div>
      <Slider aria-label={label} aria-valuetext={format(field.value)} min={min} max={max} step={step} value={[field.value]} onValueChange={([v]) => field.onChange(v)} />
    </div>
  )
}

export function SwitchField({ name, label, description }: { name: 'lowPower' | 'themeOptions.hour12' | 'themeOptions.popOut' | `themeOptions.show.${keyof Draft['themeOptions']['show']}`; label: string; description?: string }) {
  const { control } = useFormContext<Draft>()
  const { field } = useController({ control, name })
  return <SwitchRow label={label} description={description} checked={field.value} onChange={field.onChange} />
}

export function SelectField({ name, label, options, description }: { name: 'rotation' | 'calibration.sharpen' | 'calibration.dither'; label: string; options: Record<string, string>; description?: ReactNode }) {
  const { control } = useFormContext<Draft>()
  const { field } = useController({ control, name })
  return (
    <Field>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Select value={field.value} onValueChange={field.onChange}>
        <SelectTrigger id={name}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {Object.entries(options).map(([value, text]) => (
              <SelectItem key={value} value={value}>
                {text}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {description}
    </Field>
  )
}
