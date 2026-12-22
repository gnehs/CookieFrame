import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { errText } from '@/components/page'
import { Card, CardContent } from '@/components/ui/card'
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { legacy } from '@/lib/api'

const PRESETS = [15, 30, 45, 60, 120, 300, 600, 900, 1800, 3600, 10800, 21600, 86400]

function label(seconds: number): string {
  if (seconds % 86400 === 0) return `${seconds / 86400} 天`
  if (seconds % 3600 === 0) return `${seconds / 3600} 小時`
  if (seconds % 60 === 0) return `${seconds / 60} 分鐘`
  return `${seconds} 秒`
}

/** ImmichFrame's `Interval`, shared by every frame. */
export function PhotoIntervalCard() {
  const qc = useQueryClient()
  const settings = useQuery({ queryKey: ['immich-settings'], queryFn: legacy.getSettings })
  const save = useMutation({
    mutationFn: async (interval: number) => {
      const all = await legacy.getSettings()
      return legacy.putSettings({ ...all, General: { ...all.General, interval } })
    },
    onSuccess: async (_, interval) => {
      toast.success(`已改成每 ${label(interval)}換一張`)
      await qc.invalidateQueries({ queryKey: ['immich-settings'] })
    },
    onError: (e) => toast.error(errText(e)),
  })
  const stored = settings.data ? Number(settings.data.General.interval) : null
  const current = save.isPending ? save.variables : stored
  // An imported settings file may hold any number of seconds.
  const options = current === null || PRESETS.includes(current) ? PRESETS : [...PRESETS, current].sort((a, b) => a - b)
  return (
    <Card className="mb-6">
      <CardContent>
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="photo-interval">多久換一張照片</FieldLabel>
            <FieldDescription>{settings.isError ? errText(settings.error) : '所有相框共用，更改後立即重新計時。'}</FieldDescription>
          </FieldContent>
          <Select value={current === null ? '' : String(current)} onValueChange={(v) => save.mutate(Number(v))} disabled={current === null || save.isPending}>
            <SelectTrigger id="photo-interval" className="w-32 shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {options.map((s) => (
                  <SelectItem key={s} value={String(s)}>
                    {label(s)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </CardContent>
    </Card>
  )
}
