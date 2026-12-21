import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { laplacianVariance } from '../library/filters'

const SAMPLE_POINTS = [0.1, 0.3, 0.5, 0.7, 0.9]
const MAX_VIDEO_BYTES = 512 * 1024 * 1024

async function run(cmd: string[]): Promise<{ code: number; stdout: Uint8Array }> {
  const p = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'ignore' })
  const stdout = new Uint8Array(await new Response(p.stdout).arrayBuffer())
  return { code: await p.exited, stdout }
}

async function durationSeconds(file: string): Promise<number> {
  const { code, stdout } = await run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file])
  const d = Number(new TextDecoder().decode(stdout).trim())
  if (code !== 0 || !Number.isFinite(d) || d <= 0) throw new Error('ffprobe could not read the video duration')
  return d
}

async function frameAt(file: string, seconds: number): Promise<Uint8Array | null> {
  const { code, stdout } = await run(['ffmpeg', '-v', 'error', '-ss', seconds.toFixed(3), '-i', file, '-frames:v', '1', '-f', 'image2', '-c:v', 'mjpeg', '-q:v', '2', 'pipe:1'])
  return code === 0 && stdout.byteLength > 0 ? stdout : null
}

/** §7.4: sample 5 timestamps and keep the sharpest frame as a JPEG. */
export async function sharpestFrame(video: Response): Promise<Uint8Array> {
  const dir = mkdtempSync(join(tmpdir(), 'cf-video-'))
  try {
    const length = Number(video.headers.get('content-length') ?? 0)
    if (length > MAX_VIDEO_BYTES) throw new Error(`video too large (${length} bytes)`)
    const file = join(dir, 'in')
    await Bun.write(file, video)
    const duration = await durationSeconds(file)
    let best: { jpeg: Uint8Array; score: number } | null = null
    for (const p of SAMPLE_POINTS) {
      const jpeg = await frameAt(file, duration * p)
      if (!jpeg) continue
      const score = await laplacianVariance(jpeg)
      if (!best || score > best.score) best = { jpeg, score }
    }
    if (!best) throw new Error('ffmpeg extracted no frame')
    return best.jpeg
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
