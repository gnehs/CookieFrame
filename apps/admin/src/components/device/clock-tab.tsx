import { useState } from 'react'
import { useController, useFormContext, useWatch } from 'react-hook-form'
import { formatDate } from '../../../../../packages/themes/src/format'
import type { ThemeId } from '@cookieframe/shared'
import { themes as THEMES } from '@cookieframe/themes'
import type { Draft } from '@/components/device/draft'
import { SliderField, SwitchField } from '@/components/device/fields'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'

const SHOW = { clock: '時鐘', date: '日期', weather: '天氣', calendar: '行程', location: '拍攝地點' } as const

/** Options shared by the day and night themes. */
export function ClockTab({ themes }: { themes: ThemeId[] }) {
  return (
    <div className="flex flex-col gap-6">
      {themes.length > 1 && <p className="text-sm text-muted-foreground">白天和夜間主題共用這些設定。</p>}
      {(themes.includes('lockscreen') || themes.includes('bubble')) && (
        <>
          <StyleChoice name="clockStyle" label="時鐘樣式" options={{ solid: '實心', glass: '玻璃' }} />
          <StyleChoice name="weatherStyle" label="天氣圖示" options={{ glass: '玻璃', flat: '平面' }} />
        </>
      )}
      <GlassClarity themes={themes} />
      <SliderField name="themeOptions.fontScale" label="文字大小" min={0.5} max={2} step={0.05} format={(v) => `${Math.round(v * 100)}%`} />
      <SliderField name="themeOptions.margin" label="與畫面邊緣的距離" min={0} max={0.2} step={0.005} format={(v) => `${+(v * 100).toFixed(1)}%`} />
      <ClockColor themes={themes} />
      <DateFormat />
      <div className="border-t pt-4">
        <h3 className="mb-1 text-sm font-semibold">顯示在畫面上</h3>
        <div className="divide-y">
          {(Object.keys(SHOW) as (keyof typeof SHOW)[]).map((k) => (
            <SwitchField key={k} name={`themeOptions.show.${k}`} label={SHOW[k]} />
          ))}
          <SwitchField name="themeOptions.hour12" label="12 小時制" />
        </div>
      </div>
    </div>
  )
}

function StyleChoice<K extends 'clockStyle' | 'weatherStyle'>({ name, label, options }: { name: K; label: string; options: Record<Draft['themeOptions'][K], string> }) {
  const { control } = useFormContext<Draft>()
  const { field } = useController({ control, name: `themeOptions.${name}` as 'themeOptions.clockStyle' | 'themeOptions.weatherStyle' })
  return (
    <Field>
      <FieldLabel id={name}>{label}</FieldLabel>
      <ToggleGroup type="single" variant="outline" aria-labelledby={name} value={field.value} onValueChange={(v) => v && field.onChange(v)} className="w-full">
        {Object.entries<string>(options).map(([value, text]) => (
          <ToggleGroupItem key={value} value={value} className="flex-1">
            {text}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Field>
  )
}

const clarityText = (v: number) => (v === 0 ? '霧面' : v === 1 ? '純透明' : `${Math.round(v * 100)}%`)

/** One setting for everything drawn as glass. Most themes only have the notification card. */
function GlassClarity({ themes }: { themes: ThemeId[] }) {
  const { control } = useFormContext<Draft>()
  const [clock, weather, show] = useWatch({ control, name: ['themeOptions.clockStyle', 'themeOptions.weatherStyle', 'themeOptions.show'] })
  if (!themes.some((t) => THEMES[t].notification && t !== 'night')) return null
  const drawn = themes.includes('lockscreen') || themes.includes('bubble')
  const parts = [drawn && show.clock && clock === 'glass' && '時鐘', drawn && show.weather && weather === 'glass' && '天氣圖示', '通知卡'].filter(Boolean)
  return (
    <div className="flex flex-col gap-2">
      <SliderField name="themeOptions.glassClarity" label="玻璃通透度" min={0} max={1} step={0.05} format={clarityText} />
      <p className="text-sm text-muted-foreground">
        {parts.length > 1 ? `${parts.slice(0, -1).join('、')}和通知卡共用。` : '目前只有通知卡是玻璃，預覽不會改變。到「通知」頁傳送測試通知，就能在相框上看到。'}
      </p>
    </div>
  )
}

const COLORS = [
  ['#ffffff', '白'],
  ['#ffe9c7', '暖白'],
  ['#ffd166', '黃'],
  ['#ffb4a2', '珊瑚'],
  ['#a8dadc', '淺藍'],
  ['#1b1b1b', '黑'],
] as const

function ClockColor({ themes }: { themes: ThemeId[] }) {
  const { control } = useFormContext<Draft>()
  const { field } = useController({ control, name: 'themeOptions.color' })
  const glass = useWatch({ control, name: 'themeOptions.clockStyle' }) === 'glass'
  const bubble = themes.includes('bubble')
  // Solid bubbles take the photo's colour anyway, so only glass has the choice.
  const photo = field.value === 'photo' && bubble && glass
  const auto = !photo && !field.value.startsWith('#')
  const custom = field.value.startsWith('#') && !COLORS.some(([c]) => c === field.value)
  const words = [['auto', '自動', auto], ...(bubble && glass ? [['photo', '照片色', photo]] : [])] as [string, string, boolean][]
  const dot = 'size-8 rounded-full border border-input outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50'
  return (
    <div role="group" aria-labelledby="clock-color" className="flex flex-col gap-2.5">
      <span id="clock-color" className="text-sm font-medium">
        文字顏色
      </span>
      <div className="flex flex-wrap items-center gap-2.5">
        {words.map(([value, name, on]) => (
          <button
            key={value}
            type="button"
            aria-pressed={on}
            onClick={() => field.onChange(value)}
            className={cn('h-8 rounded-full border border-input px-3 text-sm outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50', on && 'bg-selected font-medium text-selected-foreground outline-primary')}
          >
            {name}
          </button>
        ))}
        {COLORS.map(([c, name]) => (
          <button key={c} type="button" title={name} aria-label={name} aria-pressed={field.value === c} onClick={() => field.onChange(c)} style={{ background: c }} className={cn(dot, field.value === c && 'outline-primary')} />
        ))}
        <label title="自訂顏色" className={cn(dot, 'relative cursor-pointer overflow-hidden bg-[conic-gradient(#ff6b6b,#ffd166,#8ce99a,#74c0fc,#b197fc,#ff6b6b)] focus-within:ring-[3px] focus-within:ring-ring/50', custom && 'outline-primary')}>
          <span className="sr-only">自訂顏色</span>
          <input type="color" value={field.value.startsWith('#') ? field.value : '#ffffff'} onChange={(e) => field.onChange(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
        </label>
      </div>
      {auto && <p className="text-sm text-muted-foreground">{bubble ? (glass ? '泡泡主題用無色玻璃。' : '泡泡主題會從照片取色。') : '依照片的明暗選擇深色或淺色。'}</p>}
    </div>
  )
}

const DATE_FORMATS = ['M月d日 EEEE', 'M月d日 EEE', 'yyyy年M月d日 EEEE', 'M/d EEE', 'yyyy.MM.dd']
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

function DateFormat() {
  const { control, register } = useFormContext<Draft>()
  const { field } = useController({ control, name: 'themeOptions.dateFormat' })
  const [custom, setCustom] = useState(!DATE_FORMATS.includes(field.value))
  const today = (pattern: string) => formatDate(new Date(), TIME_ZONE, pattern)
  return (
    <Field>
      <FieldLabel htmlFor="date-format">日期格式</FieldLabel>
      <Select value={custom ? 'custom' : field.value} onValueChange={(v) => (setCustom(v === 'custom'), v !== 'custom' && field.onChange(v))}>
        <SelectTrigger id="date-format">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {DATE_FORMATS.map((f) => (
              <SelectItem key={f} value={f}>
                {today(f)}
              </SelectItem>
            ))}
            <SelectItem value="custom">自訂</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      {custom && (
        <>
          <Input aria-label="自訂日期格式" {...register('themeOptions.dateFormat')} />
          <FieldDescription>
            今天會顯示成「{today(field.value)}」。yyyy 年、M 月、d 日、EEEE 星期、EEE 週。
          </FieldDescription>
        </>
      )}
    </Field>
  )
}
