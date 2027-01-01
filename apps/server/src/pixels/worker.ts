import { writeFileSync } from 'node:fs'
import { operations, type Pixels } from './operations'

export interface PixelCall {
  id: number
  name: keyof Pixels
  args: unknown[]
}

export type PixelReply = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string }

// The kernel should pick this process before the server when memory runs out, and the matting model before either.
try {
  writeFileSync('/proc/self/oom_score_adj', '500')
} catch {}

process.on('message', async ({ id, name, args }: PixelCall) => {
  let reply: PixelReply
  try {
    reply = { id, ok: true, value: await (operations[name] as (...args: unknown[]) => Promise<unknown>)(...args) }
  } catch (e) {
    reply = { id, ok: false, error: (e as Error).message }
  }
  process.send!(reply)
})
process.on('disconnect', () => process.exit())
