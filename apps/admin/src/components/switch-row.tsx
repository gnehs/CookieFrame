import { useId, type ReactNode } from 'react'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

/** A setting that is on or off. The whole row toggles it. */
export function SwitchRow({ label, description, checked, onChange, disabled, className }: { label: string; description?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; className?: string }) {
  const id = useId()
  return (
    <div className={cn('flex items-center gap-4 py-3', className)}>
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5">
        <span className="text-sm font-medium">{label}</span>
        {description && (
          <span id={`${id}-d`} className="text-sm text-pretty text-muted-foreground">
            {description}
          </span>
        )}
      </label>
      <Switch id={id} aria-describedby={description ? `${id}-d` : undefined} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  )
}
