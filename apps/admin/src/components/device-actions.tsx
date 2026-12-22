import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon, ScanLineIcon } from 'lucide-react'
import { toast } from 'sonner'
import { client, ok } from '@/lib/api'
import { errText } from '@/components/page'
import { Button } from '@/components/ui/button'

type Command = 'next' | 'previous' | 'pause' | 'identify'

/** Lets a new frame show photos. */
export function ApproveButton({ id }: { id: string }) {
  const qc = useQueryClient()
  const approve = useMutation({
    mutationFn: () => ok(client.api.Admin.Devices[':id'].Approve.$post({ param: { id } })),
    onSuccess: async () => {
      toast.success('已允許，相框會開始播放照片')
      await Promise.all(['devices', 'overview'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    },
    onError: (e) => toast.error(errText(e)),
  })
  return (
    <Button size="sm" disabled={approve.isPending} onClick={() => approve.mutate()}>
      <CheckIcon data-icon="inline-start" />
      允許播放
    </Button>
  )
}

export function DeviceActions({ id, paused, online }: { id: string; paused: boolean; online: boolean }) {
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
      <Button variant="outline" size="sm" disabled={!online} onClick={() => run.mutate('previous')}>
        <ChevronLeftIcon data-icon="inline-start" />
        上一張
      </Button>
      <Button variant="outline" size="sm" disabled={!online} onClick={() => run.mutate('next')}>
        下一張
        <ChevronRightIcon data-icon="inline-end" />
      </Button>
      <Button variant="outline" size="sm" disabled={!online} onClick={() => run.mutate('pause')}>
        {paused ? <PlayIcon data-icon="inline-start" /> : <PauseIcon data-icon="inline-start" />}
        {paused ? '繼續' : '暫停'}
      </Button>
      <Button variant="outline" size="sm" disabled={!online} onClick={() => run.mutate('identify')}>
        <ScanLineIcon data-icon="inline-start" />
        識別
      </Button>
    </div>
  )
}
