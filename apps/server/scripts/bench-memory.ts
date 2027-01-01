/**
 * Dev tool: `bun scripts/bench-memory.ts [--photos 20] [--idle 65] [--frames 1]`.
 *
 * Memory of the whole server, child processes included, as a frame uses it: real HTTP, real photos
 * and real renders against a stand-in Immich. Only the matting model is replaced, by an ellipse, so
 * its memory is not in here. First every frame skips through `photos` photos, then nobody touches
 * anything for `idle` seconds, which takes in at least one minute boundary when it is over 60.
 */
import { dlopen } from 'bun:ffi'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/app'
import { configFromEnv } from '../src/config'
import { MODEL_EDGE, MODEL_VERSION, type MatteEngine } from '../src/photos/matte-engine'
import { createServices } from '../src/services'

const MB = 2 ** 20
const SIZE = { width: 1920, height: 1080 }

async function serve() {
  const grey = new Uint8Array(MODEL_EDGE * MODEL_EDGE)
  for (let y = 0; y < MODEL_EDGE; y++)
    for (let x = 0; x < MODEL_EDGE; x++) grey[y * MODEL_EDGE + x] = Math.max(0, Math.min(255, (1 - Math.hypot((x - 512) / 200, (y - 640) / 380)) * 4000))
  const matteEngine: MatteEngine = { modelVersion: MODEL_VERSION, status: () => ({ device: 'cpu', loaded: false, cudaError: null }), run: async () => grey, stop: () => {} }
  const services = await createServices(configFromEnv(), { matteEngine })
  services.devices.onChange((id, reason) => reason === 'checkin' && !services.devices.get(id)!.approved && services.devices.approve(id))
  const server = Bun.serve({ port: 0, idleTimeout: 120, fetch: createApp(services).fetch })
  process.send!(server.port)
}

/**
 * Memory only this process keeps from others, in bytes. Not RSS: on macOS that also counts pages the
 * allocator has given back and the system has not collected yet, 90 MB of them in an idle server.
 */
const ownMemory: (pid: number) => number = (() => {
  if (process.platform !== 'darwin')
    return (pid) => {
      try {
        return Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))?.[1] ?? 0) * 1024
      } catch {
        return 0
      }
    }
  const { symbols } = dlopen('libproc.dylib', { proc_pid_rusage: { args: ['i32', 'i32', 'ptr'], returns: 'i32' } })
  const info = new BigUint64Array(64)
  // rusage_info_v0: a 16-byte uuid, seven counters, then ri_phys_footprint.
  return (pid) => (symbols.proc_pid_rusage(pid, 0, info) === 0 ? Number(info[9]) : 0)
})()

/** Of a process and everything it started, in MB. */
function treeMemory(pid: number): number {
  const rows = Bun.spawnSync(['ps', '-axo', 'pid=,ppid=']).stdout.toString().trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number) as [number, number])
  const visit = (id: number): number => rows.reduce((sum, [p, parent]) => (parent === id ? sum + visit(p) : sum), ownMemory(id))
  return visit(pid) / MB
}

const quantile = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))]!
const line = (name: string, xs: number[], unit: string) =>
  console.log(`${name.padEnd(22)} median ${quantile(xs, 0.5).toFixed(0).padStart(5)} ${unit}   min ${Math.min(...xs).toFixed(0).padStart(5)}   max ${Math.max(...xs).toFixed(0).padStart(5)}   mean ${(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(0).padStart(5)}   (${xs.length} samples)`)

async function drive() {
  const { startFakeImmich, uuid } = await import('../test/helpers/fake-immich')
  const flag = (name: string, otherwise: number) => {
    const i = process.argv.indexOf(`--${name}`)
    return i < 0 ? otherwise : Number(process.argv[i + 1])
  }
  const [photos, idle, frames] = [flag('photos', 20), flag('idle', 65), flag('frames', 1)]
  const fixtures = ['person-landscape', 'person-portrait', 'scenery-portrait', 'bright-landscape']
  const bytes = await Promise.all(fixtures.map((f) => Bun.file(join(import.meta.dir, '../test-fixtures', `${f}.jpg`)).bytes()))
  const immich = startFakeImmich({
    assets: Array.from({ length: photos * 2 }, (_, i) => ({ id: uuid(i + 1), name: `${i}.jpg`, width: i % 4 === 0 || i % 4 === 3 ? 3000 : 2000, height: i % 4 === 0 || i % 4 === 3 ? 2000 : 3000, color: { r: 0, g: 0, b: 0 }, make: 'FakeCam', bytes: bytes[i % 4]! })),
  })
  const dir = mkdtempSync(join(tmpdir(), 'cf-memory-'))
  writeFileSync(join(dir, 'Settings.json'), JSON.stringify({ General: { Interval: 3600 }, Accounts: [{ ImmichServerUrl: immich.url, ApiKey: 'test-key' }] }))
  let listening!: (port: number) => void
  const port = new Promise<number>((r) => (listening = r))
  const child = Bun.spawn([process.execPath, import.meta.path, 'serve'], {
    env: { ...process.env, CONFIG_DIR: dir, CACHE_DIR: join(dir, 'cache') },
    stdout: 'ignore',
    stderr: 'inherit',
    ipc: listening,
  })
  const base = `http://localhost:${await port}`
  let errors = 0
  const samples: number[] = []
  const sampler = setInterval(() => samples.push(treeMemory(child.pid)), 250)
  const ids = Array.from({ length: frames }, (_, i) => `bench${i}`)
  const post = async (path: string, body: unknown) => {
    const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) errors++
  }
  const next = async (id: string, after: string) => {
    for (;;) {
      const r = await fetch(`${base}/api/Frame/Next?clientIdentifier=${id}&after=${after}`)
      if (r.status === 204) continue
      const size = (await r.arrayBuffer()).byteLength
      if (!r.ok || size < 20_000) errors++
      return r.headers.get('x-frame-id') ?? ''
    }
  }
  const waits: number[] = []
  await Bun.sleep(1000)
  const started = samples.splice(0)
  const last = await Promise.all(
    ids.map(async (id) => {
      await post('/api/Device/CheckIn', { clientIdentifier: id, ...SIZE, dpr: 1, userAgent: 'bench' })
      let frame = await next(id, '')
      for (let i = 0; i < photos; i++) {
        await Bun.sleep(300)
        const t = performance.now()
        await post('/api/Frame/Input', { clientIdentifier: id, kind: 'next' })
        frame = await next(id, frame)
        waits.push(performance.now() - t)
      }
      return frame
    }),
  )
  const busy = samples.splice(0)
  let minutes = 0
  let over = false
  for (const [i, id] of ids.entries()) void (async () => { for (; !over; minutes++) last[i] = await next(id, last[i]!) })().catch(() => {})
  await Bun.sleep(idle * 1000)
  const quiet = samples.splice(0)
  const before = last[0]
  const t = performance.now()
  await post('/api/Frame/Input', { clientIdentifier: ids[0], kind: 'info' })
  while (last[0] === before) await Bun.sleep(2)
  const input = performance.now() - t
  over = true
  clearInterval(sampler)
  child.kill()
  immich.stop()
  rmSync(dir, { recursive: true, force: true })
  console.log(`${frames} frame(s) at ${SIZE.width}x${SIZE.height}, ${photos} photos each, then ${idle} s with ${minutes - 1} new frame(s); ${errors} errors`)
  line('started', started, 'MB')
  line('changing photos', busy, 'MB')
  line('left alone', quiet, 'MB')
  line('input to next photo', waits, 'ms')
  console.log(`input after ${idle} s alone ${input.toFixed(0)} ms`)
  process.exit(errors ? 1 : 0)
}

await (process.argv[2] === 'serve' ? serve() : drive())
