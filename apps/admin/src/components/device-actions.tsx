import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckIcon, PauseIcon, PlayIcon, ScanLineIcon, SkipBackIcon, SkipForwardIcon, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { client, ok } from '@/lib/api'
import { errText } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'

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
      {approve.isPending ? <Spinner data-icon="inline-start" /> : <CheckIcon data-icon="inline-start" />}
      允許播放
    </Button>
  )
}

/** Remote control for a frame that is connected. */
export function DeviceActions({ id, name, paused, online }: { id: string; name: string; paused: boolean; online: boolean }) {
  const qc = useQueryClient()
  const run = useMutation({
    mutationFn: (command: Command) => ok(client.api.Admin.Devices[':id'].Command.$post({ param: { id }, json: { command } })),
    onSuccess: (_d, command) => {
      if (command === 'identify') toast.success(`「${name}」正在顯示識別畫面`)
      // The frame needs a moment to draw its new picture.
      setTimeout(() => {
        qc.invalidateQueries({ queryKey: ['devices'] })
        qc.invalidateQueries({ queryKey: ['overview'] })
      }, 600)
    },
    onError: (e) => toast.error(errText(e)),
  })
  const button = (command: Command, label: string, Icon: LucideIcon) => (
    <Button variant="ghost" size="icon" title={label} aria-label={`${name}：${label}`} disabled={!online} onClick={() => run.mutate(command)}>
      <Icon />
    </Button>
  )
  return (
    <div className="flex gap-0.5">
      {button('previous', '上一張', SkipBackIcon)}
      {button('pause', paused ? '繼續播放' : '暫停', paused ? PlayIcon : PauseIcon)}
      {button('next', '下一張', SkipForwardIcon)}
      {button('identify', '在相框上顯示名稱', ScanLineIcon)}
    </div>
  )
}
