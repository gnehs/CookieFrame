import { useQuery } from '@tanstack/react-query'
import { client, ok } from '@/lib/api'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export function useDevices() {
  return useQuery({ queryKey: ['devices'], queryFn: () => ok(client.api.Admin.Devices.$get()), refetchInterval: 5000 })
}

export function DeviceSelect({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const { data } = useDevices()
  const devices = data?.devices ?? []
  return (
    <Select value={value ?? undefined} onValueChange={onChange}>
      <SelectTrigger className="w-60">
        <SelectValue placeholder="選擇裝置" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {devices.map((d) => (
            <SelectItem key={d.id} value={d.id}>
              {d.name || d.clientIdentifier}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
