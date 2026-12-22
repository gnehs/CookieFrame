import { AuthedImage } from '@/components/authed-image'
import { cn } from '@/lib/utils'

export const REASON_LABEL: Record<string, string> = { hidden: '已隱藏', screenshot: '截圖', document: '收據、文件', blurry: '模糊', burst: '連拍', released: '已放行' }

export interface PhotoItem {
  assetId: string
  reason: string | null
  naturalReason: string | null
  manual: 'allow' | 'hide' | null
  depthDisabled: boolean
  matte: 'ready' | 'failed' | 'none'
}

/** Only what is out of the ordinary; a photo that plays with a matte needs no caption. */
function remarks(p: PhotoItem): string[] {
  const out: string[] = []
  if (p.reason) out.push(REASON_LABEL[p.reason] ?? p.reason)
  if (p.manual === 'allow') out.push(REASON_LABEL.released!)
  if (p.depthDisabled) out.push('景深已停用')
  else if (p.matte === 'failed') out.push('去背失敗')
  else if (p.matte === 'none' && !p.reason) out.push('尚未去背')
  return out
}

export function PhotoGrid({ items, onOpen }: { items: PhotoItem[]; onOpen: (id: string) => void }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
      {items.map((p) => {
        const notes = remarks(p)
        return (
          <li key={p.assetId}>
            <button
              type="button"
              onClick={() => onOpen(p.assetId)}
              aria-label={`查看照片${notes.length ? `：${notes.join('、')}` : ''}`}
              className="group relative block w-full overflow-hidden rounded-lg outline-3 outline-offset-2 outline-transparent transition-[outline-color] duration-150 hover:outline-input focus-visible:outline-ring"
            >
              <AuthedImage path={`/api/Admin/Photos/${p.assetId}/Thumbnail`} alt="" className={cn('aspect-square', p.reason && 'grayscale-75')} />
              {notes.length > 0 && <span className="absolute inset-x-0 bottom-0 bg-[linear-gradient(transparent,oklch(0.15_0.02_180/0.85))] px-3 pt-8 pb-2 text-left text-sm font-medium text-white">{notes.join('、')}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
