import { useQuery } from '@tanstack/react-query'
import { client, ok } from '@/lib/api'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export function useDevices() {
  return useQuery({ queryKey: ['devices'], queryFn: () => ok(client.api.Admin.Devices.$get()), refetchInterval: 5000 })
}

export type DeviceDto = NonNullable<ReturnType<typeof useDevices>['data']>['devices'][number]
export const deviceName = (d: Pick<DeviceDto, 'name' | 'clientIdentifier'>) => d.name || d.clientIdentifier

export function DeviceSelect({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const { data } = useDevices()
  const devices = data?.devices.filter((d) => !d.archived || d.id === value) ?? []
  return (
    <Select value={value ?? undefined} onValueChange={onChange}>
      <SelectTrigger className="w-60">
        <SelectValue placeholder="選擇相框" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {devices.map((d) => (
            <SelectItem key={d.id} value={d.id}>
              {deviceName(d)}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
