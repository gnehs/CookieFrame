import { join } from 'node:path'
import type { Subprocess } from 'bun'
import type { Pixels } from './operations'
import type { PixelCall, PixelReply } from './worker'

const NAMES: Record<keyof Pixels, true> = {
  render: true,
  inspect: true,
  normalise: true,
  sizeOf: true,
  scaleInside: true,
  coverFrame: true,
  laplacianVariance: true,
  dHash: true,
  thumbhashPng: true,
  modelInput: true,
  matteFromModel: true,
  fitMatte: true,
}

interface Child {
  proc: Subprocess
  calls: Map<number, { resolve: (value: unknown) => void; reject: (e: Error) => void }>
}

/** The process went away; the same call may well succeed in a new one. */
export class PixelProcessError extends Error {
  override name = 'PixelProcessError'
}

/**
 * Runs the pixel operations in a child process that starts with the first call and ends after
 * `idleMs` without one. Ending it is the only way to get back what image libraries allocate. It holds
 * nothing that is not on disk or in the next call, so a crash costs the calls in progress.
 */
export class ChildPixels {
  readonly pixels = Object.fromEntries(
    Object.keys(NAMES).map((name) => [name, (...args: unknown[]) => this.call(name as keyof Pixels, args)]),
  ) as unknown as Pixels
  private child: Child | null = null
  private idle: ReturnType<typeof setTimeout> | undefined
  private seq = 0

  constructor(private readonly o: { idleMs: number }) {}

  /** Null while there is no process. */
  get pid(): number | null {
    return this.child?.proc.pid ?? null
  }

  stop(): void {
    clearTimeout(this.idle)
    const child = this.child
    this.child = null
    if (!child) return
    child.proc.kill('SIGKILL')
    this.fail(child, 'image process was stopped')
  }

  private async call(name: keyof Pixels, args: unknown[]): Promise<unknown> {
    clearTimeout(this.idle)
    const child = (this.child ??= this.spawn())
    const id = ++this.seq
    try {
      return await new Promise((resolve, reject) => {
        child.calls.set(id, { resolve, reject })
        child.proc.send({ id, name, args } satisfies PixelCall)
      })
    } finally {
      child.calls.delete(id)
      if (this.child === child && child.calls.size === 0) {
        this.idle = setTimeout(() => this.stop(), this.o.idleMs)
        this.idle.unref?.()
      }
    }
  }

  private fail(child: Child, why: string): void {
    for (const { reject } of child.calls.values()) reject(new PixelProcessError(why))
  }

  private spawn(): Child {
    const child: Child = {
      calls: new Map(),
      proc: Bun.spawn({
        cmd: [process.execPath, join(import.meta.dir, 'worker.ts')],
        stdin: 'ignore',
        stdout: 'inherit',
        stderr: 'inherit',
        serialization: 'advanced',
        ipc: (reply: PixelReply) => {
          const call = child.calls.get(reply.id)
          if (reply.ok) call?.resolve(reply.value)
          else call?.reject(new Error(reply.error))
        },
        onExit: (_proc, code, signal) => {
          if (this.child === child) this.child = null
          this.fail(child, `image process died (${signal ? `signal ${signal}` : `exit code ${code}`})`)
        },
      }),
    }
    return child
  }
}
