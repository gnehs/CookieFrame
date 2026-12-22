import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPinIcon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { errText, LoadError, Section } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useDebounced } from '@/hooks/use-debounced'
import { client, ok } from '@/lib/api'

type Place = { Name: string; Latitude: number; Longitude: number }
type Unit = 'celsius' | 'fahrenheit'

/** Where the weather on the frames is for. Every choice is saved at once. */
export function WeatherSection() {
  const qc = useQueryClient()
  const weather = useQuery({ queryKey: ['weather'], queryFn: () => ok(client.api.Admin.Weather.$get()) })
  const [searching, setSearching] = useState(false)
  const save = useMutation({
    mutationFn: (json: { Place: Place | null; Unit: Unit }) => ok(client.api.Admin.Weather.$put({ json })),
    onSuccess: (data) => (qc.setQueryData(['weather'], data), setSearching(false), toast.success('已儲存')),
    onError: (e) => toast.error(errText(e)),
  })
  const w = weather.data
  return (
    <Section
      title="天氣"
      description={
        <>
          顯示在相框上的目前天氣。資料來自{' '}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline underline-offset-4">
            Open-Meteo
          </a>
          ，不需要金鑰。
        </>
      }
    >
      {weather.isError ? (
        <LoadError error={weather.error} onRetry={() => void weather.refetch()} />
      ) : !w ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        <div className="flex max-w-xl flex-col gap-5">
          {w.source && (
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <div>
                <p className="font-medium">{w.Place?.Name ?? w.now?.location ?? '設定檔中的地點'}</p>
                <p className="text-sm text-muted-foreground">
                  {w.now ? `現在 ${Math.round(w.now.temperature)}${w.now.unit} ${w.now.description}` : '暫時抓不到天氣，會自動重試。'}
                  {w.source === 'openweathermap' && '，來自設定檔的 OpenWeatherMap'}
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" aria-expanded={searching} onClick={() => setSearching(!searching)}>
                  {searching ? '取消' : '更換地點'}
                </Button>
                {w.Place && (
                  <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => save.mutate({ Place: null, Unit: w.Unit })}>
                    移除
                  </Button>
                )}
              </div>
            </div>
          )}
          {(searching || !w.source) && <PlaceSearch focus={searching} disabled={save.isPending} onPick={(Place) => save.mutate({ Place, Unit: w.Unit })} />}
          {w.Place && (
            <Field>
              <FieldLabel id="weather-unit">溫度單位</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                aria-labelledby="weather-unit"
                value={w.Unit}
                disabled={save.isPending}
                onValueChange={(v) => v && save.mutate({ Place: w.Place, Unit: v as Unit })}
                className="max-w-60"
              >
                <ToggleGroupItem value="celsius" className="flex-1">
                  攝氏 °C
                </ToggleGroupItem>
                <ToggleGroupItem value="fahrenheit" className="flex-1">
                  華氏 °F
                </ToggleGroupItem>
              </ToggleGroup>
            </Field>
          )}
        </div>
      )}
    </Section>
  )
}

function PlaceSearch({ focus, disabled, onPick }: { focus: boolean; disabled: boolean; onPick: (p: Place) => void }) {
  const [text, setText] = useState('')
  const q = useDebounced(text.trim())
  const found = useQuery({
    queryKey: ['weather-places', q],
    queryFn: () => ok(client.api.Admin.Weather.Places.$get({ query: { q } })),
    enabled: q.length > 1,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    retry: false,
  })
  const places = q.length > 1 ? found.data?.places : undefined
  return (
    <Field>
      <FieldLabel htmlFor="place">搜尋地點</FieldLabel>
      <Input id="place" type="search" autoComplete="off" autoFocus={focus} aria-describedby="place-hint" value={text} onChange={(e) => setText(e.target.value)} />
      <FieldDescription id="place-hint">台灣輸入縣市，國外用英文地名最準。也可以貼上座標，例如 25.03, 121.56。</FieldDescription>
      <div aria-live="polite">
        {q.length > 1 && found.isError && <p className="text-sm text-destructive">{errText(found.error)}</p>}
        {places?.length === 0 && <p className="text-sm text-muted-foreground">找不到「{q}」。試試英文地名或座標。</p>}
        {!!places?.length && (
          <ul className="flex flex-col divide-y overflow-hidden rounded-md border">
            {places.map(({ Region, ...p }) => (
              <li key={`${p.Latitude},${p.Longitude}`}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPick(p)}
                  className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none"
                >
                  <MapPinIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="font-medium">{p.Name}</span>
                  <span className="min-w-0 truncate text-muted-foreground">{Region}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Field>
  )
}
