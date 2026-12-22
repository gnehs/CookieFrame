import { Link } from '@tanstack/react-router'
import { CheckIcon, CopyIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { copyText } from '@/lib/clipboard'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** The steps from a fresh install to a playing frame. Shown on the wall until the first frame stands there. */
export function SetupGuide({ hasAccount }: { hasAccount: boolean }) {
  return (
    <ol className="flex w-full max-w-xl flex-col">
      <Step n={1} title="連接 Immich" done={hasAccount} active={!hasAccount}>
        {hasAccount ? (
          '已連接。'
        ) : (
          <>
            <p>填入 Immich 網址和 API 金鑰，再挑選要播放的照片。</p>
            <Button asChild size="sm">
              <Link to="/library">新增 Immich 帳號</Link>
            </Button>
          </>
        )}
      </Step>
      <Step n={2} title="在相框上開啟這個網址" active={hasAccount}>
        <button
          type="button"
          onClick={() => copyText(location.origin)}
          className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 font-medium break-all text-foreground outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {location.origin}
          <CopyIcon className="size-4 shrink-0" aria-label="複製" />
        </button>
        <p>用相框的瀏覽器或 ImmichFrame App 都可以。</p>
      </Step>
      <Step n={3} title="核對代碼並允許播放" last>
        相框會顯示四碼代碼，同時出現在這一頁。
      </Step>
    </ol>
  )
}

function Step({ n, title, done, active, last, children }: { n: number; title: string; done?: boolean; active?: boolean; last?: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-4">
      <div className="flex flex-col items-center">
        <span className={cn('grid size-8 shrink-0 place-items-center rounded-full border text-sm font-semibold tabular-nums', (done || active) && 'border-transparent bg-primary text-primary-foreground')}>
          {done ? <CheckIcon className="size-4" aria-label="完成" /> : n}
        </span>
        {!last && <span className="w-px flex-1 bg-border" />}
      </div>
      <div className="flex flex-col items-start gap-2.5 pt-1 pb-8 text-sm text-muted-foreground">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {children}
      </div>
    </li>
  )
}
