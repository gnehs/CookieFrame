import { MoonIcon, SunIcon } from 'lucide-react'
import { useState } from 'react'
import { useController, useFormContext } from 'react-hook-form'
import type { ThemeId } from '@cookieframe/shared'
import type { Draft } from '@/components/device/draft'
import { thumbnailSlot, type Preview } from '@/components/device/preview'
import { SwitchField } from '@/components/device/fields'
import { SwitchRow } from '@/components/switch-row'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { THEME_NAMES } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useSlot, useSlotCanvas } from '@/render/engine'

/** Which of the frame's two themes is being edited and previewed. */
export type Slot = 'theme' | 'nightTheme'

export function ThemeTab({ slot, onSlot, ratio, preview }: { slot: Slot; onSlot: (s: Slot) => void; ratio: number; preview: Preview }) {
  const { control, register, resetField, watch, formState } = useFormContext<Draft>()
  const { field } = useController({ control, name: slot })
  const { field: night } = useController({ control, name: 'nightEnabled' })
  const [start, end] = watch(['nightStart', 'nightEnd'])
  const toggleNight = (on: boolean) => {
    night.onChange(on)
    // A time left empty would block saving from a field that is no longer shown.
    if (!on) for (const time of ['nightStart', 'nightEnd'] as const) resetField(time)
  }
  return (
    <div className="flex flex-col gap-6">
      <Tabs value={slot} onValueChange={(v) => onSlot(v as Slot)}>
        <TabsList className="w-full">
          <TabsTrigger value="theme">
            <SunIcon />
            白天
          </TabsTrigger>
          <TabsTrigger value="nightTheme" disabled={!night.value}>
            <MoonIcon />
            夜間
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <fieldset className={cn('grid gap-x-3 gap-y-4', ratio < 1 ? 'grid-cols-3' : 'grid-cols-2')}>
        <legend className="sr-only">{slot === 'theme' ? '白天主題' : '夜間主題'}</legend>
        {(Object.entries(THEME_NAMES) as [ThemeId, string][]).map(([id, name]) => {
          const on = field.value === id
          return (
            <label key={id} className="group flex cursor-pointer flex-col gap-1.5">
              <input type="radio" name="frame-theme" className="peer sr-only" checked={on} onChange={() => field.onChange(id)} />
              <span
                className={cn(
                  'block overflow-hidden rounded-md outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-150 peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 peer-focus-visible:ring-offset-4',
                  on ? 'outline-primary' : 'group-hover:outline-input',
                )}
                style={{ aspectRatio: ratio }}
              >
                <Thumbnail theme={id} url={preview.thumbnails[id]} />
              </span>
              <span className={cn('text-sm', on ? 'font-semibold' : 'text-muted-foreground')}>{name}</span>
            </label>
          )
        })}
      </fieldset>

      {field.value === 'cinema' && (
        <div className="-my-3 border-t pt-3">
          <SwitchField name="themeOptions.popOut" label="人物出框" description="讓人物的頭探出上方黑邊。沒有去背，或構圖不適合的照片會照原樣顯示。" />
        </div>
      )}

      <div className="flex flex-col gap-3 border-t pt-3">
        <SwitchRow label="夜間時段" description={night.value ? '這段時間改用夜間主題，只顯示高優先度通知。' : '整天都用白天主題，通知不分時段。'} checked={night.value} onChange={toggleNight} />
        {night.value && (
          <>
            <DayBar start={start} end={end} />
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="ns">開始</FieldLabel>
                <Input id="ns" type="time" required {...register('nightStart')} />
              </Field>
              <Field>
                <FieldLabel htmlFor="ne">結束</FieldLabel>
                <Input id="ne" type="time" required {...register('nightEnd')} />
              </Field>
            </div>
            {(formState.errors.nightStart || formState.errors.nightEnd) && <FieldError>請填入開始和結束時間</FieldError>}
          </>
        )}
      </div>
    </div>
  )
}

function Thumbnail({ theme, url }: { theme: ThemeId; url: string | undefined }) {
  const drawn = useSlot(thumbnailSlot(theme))
  const canvas = useSlotCanvas(thumbnailSlot(theme))
  // Keeps the last picture while a new photo is on its way.
  const [seen, setSeen] = useState(false)
  if (drawn && !seen) setSeen(true)
  return (
    <span className="relative block size-full">
      <canvas ref={canvas} className="size-full" />
      {!seen && (url ? <img src={url} alt="" className="absolute inset-0 size-full bg-black object-cover" /> : <Skeleton className="absolute inset-0 rounded-none" />)}
    </span>
  )
}

const dayShare = (t: string) => {
  const [h = 0, m = 0] = t.split(':').map(Number)
  return ((h * 60 + m) / 1440) * 100
}

/** 24 hours, with the night part filled in. The night usually crosses midnight. */
function DayBar({ start, end }: { start: string; end: string }) {
  const [a, b] = [dayShare(start), dayShare(end)]
  const night = a <= b ? [[a, b]] : [[0, b], [a, 100]]
  return (
    <div aria-hidden>
      <div className="relative h-6 overflow-hidden rounded-md bg-[oklch(0.88_0.08_88)] dark:bg-[oklch(0.72_0.09_85)]">
        {night.map(([from, to]) => (
          <span key={from} className="absolute inset-y-0 bg-[oklch(0.33_0.055_255)]" style={{ left: `${from}%`, width: `${to! - from!}%` }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground tabular-nums">
        {['0', '6', '12', '18', '24'].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
    </div>
  )
}
