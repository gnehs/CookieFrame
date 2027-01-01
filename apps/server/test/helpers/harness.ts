import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import type { RenderRequest, RenderResult } from '@cookieframe/shared'
import { createApp } from '../../src/app'
import type { Clock, TimerHandle } from '../../src/clock'
import { DEFAULT_TIMING, type ServerConfig, type Timing } from '../../src/config'
import { operations } from '../../src/pixels/operations'
import { createServices, type ServiceOverrides, type Services } from '../../src/services'

export function tempDir(prefix = 'cf-test-'): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

export function testConfig(over: Partial<Omit<ServerConfig, 'timing'>> & { timing?: Partial<Timing> } = {}): ServerConfig {
  const configDir = over.configDir ?? tempDir()
  return {
    configDir,
    cacheDir: over.cacheDir ?? join(configDir, 'cache'),
    port: 0,
    timeZone: 'Asia/Taipei',
    settingsSource: 'database',
    adminPasswordEnv: null,
    version: '0.1.0-test',
    frameDir: join(import.meta.dir, '../../../frame'),
    adminDistDir: join(configDir, 'no-admin'),
    // No model here: tests never start the real one, even where models/ holds an export.
    matting: { modelPath: join(configDir, 'no-model.onnx'), device: 'cpu', threads: 1 },
    ...over,
    timing: { ...DEFAULT_TIMING, ...over.timing },
  }
}

export function writeSettings(dir: string, doc: unknown, name = 'Settings.json'): void {
  writeFileSync(join(dir, name), name.endsWith('.json') ? JSON.stringify(doc, null, 2) : (doc as string))
}

export const renderCalls: RenderRequest[] = []

/** Fake renderer: a tiny JPEG whose size matches the request; records every call. */
export function fakeRender(calls: RenderRequest[] = renderCalls) {
  return async (req: RenderRequest): Promise<RenderResult> => {
    calls.push(req)
    const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#123456' } }).jpeg().toBuffer()
    return { jpeg: new Uint8Array(jpeg), layout: { crop: null, pairedAssetId: null, clockAnchor: 'top-center', occlusionAllowed: false }, occlusionRejectReason: null }
  }
}

export interface Harness {
  services: Services
  request: (path: string, init?: RequestInit) => Promise<Response>
  close: () => void
}

export async function harness(config: ServerConfig, o: ServiceOverrides = {}): Promise<Harness> {
  const services = await createServices(config, { pixels: operations, render: fakeRender(), log: () => {}, ...o })
  const app = createApp(services)
  return {
    services,
    request: (path, init) => Promise.resolve(app.request(path, init)),
    close: () => {
      services.dispose()
      rmSync(config.configDir, { recursive: true, force: true })
    },
  }
}

/** Manual clock: `advance` fires due timers in time order, letting promises settle between them. */
export class FakeClock implements Clock {
  private t: number
  private timers = new Map<number, { at: number; fn: () => void }>()
  private seq = 0

  constructor(start: number) {
    this.t = start
  }
  now(): number {
    return this.t
  }
  setTimeout(fn: () => void, ms: number): TimerHandle {
    const id = ++this.seq
    this.timers.set(id, { at: this.t + Math.max(0, ms), fn })
    return id
  }
  clearTimeout(h: TimerHandle): void {
    this.timers.delete(h as number)
  }
  async settle(): Promise<void> {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
  }
  async advance(ms: number): Promise<void> {
    const end = this.t + ms
    for (;;) {
      await this.settle()
      const due = [...this.timers].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
      if (!due) break
      this.timers.delete(due[0])
      this.t = due[1].at
      due[1].fn()
    }
    this.t = end
    await this.settle()
  }
}
