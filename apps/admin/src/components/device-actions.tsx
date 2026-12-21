import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon, ScanLineIcon } from 'lucide-react'
import { toast } from 'sonner'
import { client, ok } from '@/lib/api'
import { errText } from '@/components/page'
import { Button } from '@/components/ui/button'

type Command = 'next' | 'previous' | 'pause' | 'identify'

export function DeviceActions({ id, paused }: { id: string; paused: boolean }) {
  const qc = useQueryClient()
  const run = useMutation({
    mutationFn: (command: Command) => ok(client.api.Admin.Devices[':id'].Command.$post({ param: { id }, json: { command } })),
    onSuccess: (_d, command) => {
      if (command === 'identify') toast.success('已在相框上顯示識別畫面')
      setTimeout(() => qc.invalidateQueries({ queryKey: ['devices'] }), 600)
      setTimeout(() => qc.invalidateQueries({ queryKey: ['overview'] }), 600)
    },
    onError: (e) => toast.error(errText(e)),
  })
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => run.mutate('previous')}>
        <ChevronLeftIcon data-icon="inline-start" />
        上一張
      </Button>
      <Button variant="outline" size="sm" onClick={() => run.mutate('next')}>
        下一張
        <ChevronRightIcon data-icon="inline-end" />
      </Button>
      <Button variant="outline" size="sm" onClick={() => run.mutate('pause')}>
        {paused ? <PlayIcon data-icon="inline-start" /> : <PauseIcon data-icon="inline-start" />}
        {paused ? '繼續' : '暫停'}
      </Button>
      <Button variant="outline" size="sm" onClick={() => run.mutate('identify')}>
        <ScanLineIcon data-icon="inline-start" />
        識別
      </Button>
    </div>
  )
}
