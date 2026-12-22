import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Subprocess } from 'bun'
import type { MatteReply, WorkerOptions } from './matte-worker'

/** The model takes and returns square images of this edge. */
export const MODEL_EDGE = 1024

/** Pinned weights exported by tools/matting-model; a new export that changes mattes needs a new version. */
export const MODEL_VERSION = 'birefnet-matting-onnx@8f8a4ff74090'

export type MatteDevice = 'cpu' | 'cuda'
export type MatteDevicePreference = 'auto' | MatteDevice

export interface MatteEngineStatus {
  /** Where the last image ran; null until one has. */
  device: MatteDevice | null
  /** True while the model occupies memory. */
  loaded: boolean
  /** Why `auto` runs on the CPU although the CUDA libraries are installed. */
  cudaError: string | null
}

export interface MatteEngine {
  readonly modelVersion: string
  status(): MatteEngineStatus
  /** One image at a time: MODEL_EDGE² RGB bytes in, MODEL_EDGE² grey bytes out. Rejects when no matte can be made. */
  run(rgb: Uint8Array): Promise<Uint8Array>
  /** Frees the model's memory; a run in progress rejects. The next run loads it again. */
  stop(): void
}

export interface ChildEngineOptions {
  modelPath: string
  device: MatteDevicePreference
  /** null lets ONNX Runtime use every core. */
  threads: number | null
  idleMs: () => number
  /** A child silent for this long is killed. */
  timeoutMs: number
  log?: (m: string) => void
  /** Replaces the worker script in tests. */
  workerPath?: string
}

interface Child {
  proc: Subprocess
  settle: { resolve: (r: MatteReply) => void; reject: (e: Error) => void } | null
}

/**
 * Runs the model in a child process: an out-of-memory kill then takes the child and not the server,
 * and ending the child gives back all of its RAM and VRAM. The child starts with the first image
 * and is discarded after a failure or `idleMs` without work.
 */
export class ChildMatteEngine implements MatteEngine {
  readonly modelVersion = MODEL_VERSION
  private child: Child | null = null
  private idle: ReturnType<typeof setTimeout> | undefined
  private device: MatteDevice | null = null
  private cudaError: string | null = null
  private loaded = false

  constructor(private readonly o: ChildEngineOptions) {}

  status(): MatteEngineStatus {
    return { device: this.device, loaded: this.loaded, cudaError: this.cudaError }
  }

  async run(rgb: Uint8Array): Promise<Uint8Array> {
    if (this.child?.settle) throw new Error('matting is already processing an image')
    if (!existsSync(this.o.modelPath)) throw new Error(`matting model not found: ${this.o.modelPath}`)
    clearTimeout(this.idle)
    const child = (this.child ??= this.spawn())
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const reply = await new Promise<MatteReply>((resolve, reject) => {
        child.settle = { resolve, reject }
        timer = setTimeout(() => reject(new Error(`matting timed out after ${this.o.timeoutMs / 1000} s`)), this.o.timeoutMs)
        child.proc.send(rgb)
      })
      if (!reply.ok) throw new Error(reply.error)
      if (!this.loaded) this.o.log?.(`Matting: ${this.modelVersion} loaded on ${reply.device}${reply.cudaError ? ` (CUDA failed: ${reply.cudaError})` : ''}`)
      this.loaded = true
      this.device = reply.device
      this.cudaError = reply.cudaError
      this.idle = setTimeout(() => this.stop(), this.o.idleMs())
      this.idle.unref?.()
      return reply.grey
    } catch (e) {
      if (this.child === child) this.stop()
      throw e
    } finally {
      clearTimeout(timer)
      child.settle = null
    }
  }

  stop(): void {
    clearTimeout(this.idle)
    const child = this.child
    this.child = null
    this.loaded = false
    child?.settle?.reject(new Error('matting was stopped'))
    child?.proc.kill('SIGKILL')
  }

  private spawn(): Child {
    const options: WorkerOptions = { modelPath: this.o.modelPath, device: this.o.device, threads: this.o.threads }
    const child: Child = {
      settle: null,
      proc: Bun.spawn({
        cmd: [process.execPath, this.o.workerPath ?? join(import.meta.dir, 'matte-worker.ts'), JSON.stringify(options)],
        stdin: 'ignore',
        stdout: 'inherit',
        stderr: 'inherit',
        serialization: 'advanced',
        ipc: (reply: MatteReply) => child.settle?.resolve(reply),
        onExit: (_proc, code, signal) => {
          if (this.child !== child) return
          this.child = null
          this.loaded = false
          child.settle?.reject(new Error(`matting process died (${signal ? `signal ${signal}` : `exit code ${code}`})`))
        },
      }),
    }
    return child
  }
}
