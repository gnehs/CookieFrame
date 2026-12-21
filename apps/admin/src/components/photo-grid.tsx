import { AuthedImage } from '@/components/authed-image'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export const REASON_LABEL: Record<string, string> = { hidden: '已隱藏', screenshot: '截圖', document: '收據／文件', blurry: '模糊', burst: '連拍', released: '已放行' }

export interface PhotoItem {
  assetId: string
  reason: string | null
  naturalReason: string | null
  manual: 'allow' | 'hide' | null
  depthDisabled: boolean
  matte: 'ready' | 'failed' | 'none'
}

export function PhotoGrid({ items, onOpen }: { items: PhotoItem[]; onOpen: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
      {items.map((p) => (
        <button key={p.assetId} type="button" onClick={() => onOpen(p.assetId)} className="relative flex flex-col overflow-hidden rounded-lg border bg-card text-left hover:bg-accent">
          <AuthedImage path={`/api/Admin/Photos/${p.assetId}/Thumbnail`} alt="照片縮圖" className={cn('aspect-square rounded-none', p.reason && 'grayscale')} />
          <span className="flex flex-wrap gap-1 p-2">
            {p.reason && <Badge variant="destructive">{REASON_LABEL[p.reason]}</Badge>}
            {p.manual === 'allow' && <Badge variant="secondary">{REASON_LABEL.released}</Badge>}
            {p.depthDisabled && <Badge variant="outline">景深停用</Badge>}
            <Badge variant={p.matte === 'ready' ? 'default' : 'outline'}>{p.matte === 'ready' ? '有遮罩' : p.matte === 'failed' ? '去背失敗' : '無遮罩'}</Badge>
          </span>
        </button>
      ))}
    </div>
  )
}
