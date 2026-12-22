import { useState } from 'react'
import { AuthedImage } from '@/components/authed-image'

/** Photo on the left of the handle, its matte on the right. A range input does the dragging, so keys and touch work too. */
export function MatteCompare({ id, matteVersion, ratio }: { id: string; matteVersion: string | null; ratio: number }) {
  const [at, setAt] = useState(50)
  return (
    <div className="relative mx-auto w-full overflow-hidden rounded-lg bg-muted select-none has-focus-visible:ring-[3px] has-focus-visible:ring-ring" style={{ aspectRatio: ratio, maxWidth: `calc(62svh * ${ratio})` }}>
      <AuthedImage path={`/api/Admin/Photos/${id}/Thumbnail?size=preview`} alt="照片" className="absolute inset-0 aspect-auto size-full rounded-none" />
      {matteVersion && (
        <>
          <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${at}%)` }}>
            <AuthedImage path={`/api/Admin/Photos/${id}/Matte`} cacheKey={matteVersion} alt="去背遮罩，白色是人物" className="absolute inset-0 aspect-auto size-full rounded-none" />
          </div>
          <div aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_oklch(0.2_0.02_180/0.4)]" style={{ left: `${at}%` }}>
            <span className="absolute top-1/2 left-1/2 grid h-9 w-6 -translate-1/2 place-items-center rounded-full bg-white shadow-md">
              <span className="h-3.5 w-2 border-x-2 border-[oklch(0.5_0.02_180)]" />
            </span>
          </div>
          <input type="range" min={0} max={100} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label="比較照片和遮罩" aria-valuetext={`照片佔 ${at}%`} className="absolute inset-0 size-full cursor-ew-resize touch-pan-y opacity-0" />
        </>
      )}
    </div>
  )
}
