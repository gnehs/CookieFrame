import { useBlocker } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

/**
 * Sticks to the bottom while there are unsaved edits, saves on ⌘S / Ctrl+S, and asks before the edits are lost.
 * Render it last inside the area it belongs to.
 */
export function SaveBar({ dirty, saving, onSave, onDiscard, className }: { dirty: boolean; saving: boolean; onSave: () => void; onDiscard: () => void; className?: string }) {
  const blocker = useBlocker({ shouldBlockFn: () => dirty, enableBeforeUnload: () => dirty, withResolver: true })
  const save = useRef(onSave)
  useEffect(() => {
    save.current = onSave
  })
  const armed = dirty && !saving
  useEffect(() => {
    if (!armed) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        save.current()
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [armed])

  return (
    <>
      <div
        inert={!dirty}
        className={cn(
          'sticky bottom-[calc(var(--tabbar,0px)+1rem)] z-20 mx-auto flex w-full max-w-lg items-center gap-2 rounded-xl border bg-popover py-2 pr-2 pl-4 shadow-lg transition-[transform,opacity] duration-250 ease-out',
          !dirty && 'pointer-events-none translate-y-4 opacity-0',
          className,
        )}
      >
        <span role="status" className="flex-1 text-sm font-medium">
          {dirty && '尚未儲存'}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={onDiscard} disabled={saving}>
          捨棄
        </Button>
        <Button type="button" size="sm" onClick={onSave} disabled={saving}>
          {saving && <Spinner data-icon="inline-start" />}
          儲存
        </Button>
      </div>
      <AlertDialog open={blocker.status === 'blocked'} onOpenChange={(open) => !open && blocker.reset?.()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>要捨棄尚未儲存的變更嗎？</AlertDialogTitle>
            <AlertDialogDescription>離開這一頁後，剛才的修改不會保留。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>留在這頁</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => blocker.proceed?.()}>
              捨棄並離開
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
