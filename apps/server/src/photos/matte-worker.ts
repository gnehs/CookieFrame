import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import * as ort from 'onnxruntime-node'
import { MODEL_EDGE, type MatteDevice, type MatteDevicePreference } from './matte-engine'

export interface WorkerOptions {
  modelPath: string
  device: MatteDevicePreference
  threads: number | null
}

/** One reply per image received. */
export type MatteReply = { ok: true; grey: Uint8Array; device: MatteDevice; cudaError: string | null } | { ok: false; error: string }

const PIXELS = MODEL_EDGE * MODEL_EDGE
const { modelPath, device, threads } = JSON.parse(process.argv[2]!) as WorkerOptions

let active: { session: ort.InferenceSession; device: MatteDevice } | null = null
let cudaError: string | null = null

function cudaInstalled(): boolean {
  const pkg = dirname(require.resolve('onnxruntime-node/package.json'))
  return existsSync(join(pkg, 'bin/napi-v6', process.platform, process.arch, 'libonnxruntime_providers_cuda.so'))
}

async function load(on: MatteDevice): Promise<void> {
  const session = await ort.InferenceSession.create(modelPath, {
    // Never ['cuda', 'cpu']: onnxruntime-common drops a provider it cannot find and carries on with the rest.
    executionProviders: [on],
    // Peak RSS on the CPU is 4.0 GB this way and 7.2 GB with both on, at the same speed.
    enableCpuMemArena: false,
    enableMemPattern: false,
    ...(threads ? { intraOpNumThreads: threads } : {}),
  })
  active = { session, device: on }
}

async function infer(rgb: Uint8Array): Promise<Uint8Array> {
  const planes = new Float32Array(3 * PIXELS)
  for (let i = 0; i < PIXELS; i++) {
    planes[i] = rgb[i * 3]! / 255
    planes[PIXELS + i] = rgb[i * 3 + 1]! / 255
    planes[2 * PIXELS + i] = rgb[i * 3 + 2]! / 255
  }
  const { matte } = await active!.session.run({ image: new ort.Tensor('float32', planes, [1, 3, MODEL_EDGE, MODEL_EDGE]) })
  return Uint8Array.from(matte!.data as Float32Array, (v) => Math.round(v * 255))
}

async function matte(rgb: Uint8Array): Promise<Uint8Array> {
  if (active) return infer(rgb)
  if (device === 'cuda' || (device === 'auto' && cudaInstalled())) {
    try {
      await load('cuda')
      // Missing cuDNN and a full GPU only show on the first image, so it belongs to the attempt.
      return await infer(rgb)
    } catch (e) {
      if (device === 'cuda') throw e
      cudaError = (e as Error).message
      await (active as { session: ort.InferenceSession } | null)?.session.release()
      active = null
    }
  }
  await load('cpu')
  return infer(rgb)
}

// The kernel should pick this process, not the server, when memory runs out.
try {
  writeFileSync('/proc/self/oom_score_adj', '1000')
} catch {}

process.on('message', async (rgb: Uint8Array) => {
  let reply: MatteReply
  try {
    const grey = await matte(rgb)
    reply = { ok: true, grey, device: active!.device, cudaError }
  } catch (e) {
    reply = { ok: false, error: (e as Error).message }
  }
  process.send!(reply)
})
process.on('disconnect', () => process.exit())
