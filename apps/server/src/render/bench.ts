/**
 * Dev tool: `bun src/render/bench.ts [--runs 7] [--only lockscreen,bubble] [--save file] [--check file] [--part minute]`.
 *
 * Times the two renders a frame waits for. `minute` is the clock moving on: same photo, known layout,
 * next minute. `photo` is a photo never seen before: layout, crop and cut-out from scratch. Stage times
 * are the share of `minute` spent in the host's calls; what is left is our own pixel work.
 *
 * `--save` writes a hash of every frame's pixels, and `--check` compares with one written earlier, so
 * that a change meant to be only faster can be shown to draw the same.
 */
import { composeFrame } from '@cookieframe/render'
import { platform } from '@cookieframe/render/platform/server'
import type { RenderRequest, ThemeId } from '@cookieframe/shared'
import { baseRequest, loadPhoto, type FixtureName } from '../../test-fixtures/fixtures'
import { encodeJpeg } from './encode'

const flag = (name: string) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? null : process.argv[i + 1]!
}
const runs = Number(flag('runs') ?? 7)
const only = flag('only')?.split(',')
const part = flag('part')

const stages: Record<string, number> = {}
function timed<K extends 'draw' | 'heights' | 'photo' | 'matte' | 'matteProbe' | 'blurAlpha' | 'blurRgba' | 'backdrop' | 'sizeOf'>(key: K) {
  const inner = platform[key] as (...a: unknown[]) => Promise<unknown>
  ;(platform as unknown as Record<string, unknown>)[key] = async (...a: unknown[]) => {
    const t = performance.now()
    try {
      return await inner(...a)
    } finally {
      stages[key] = (stages[key] ?? 0) + performance.now() - t
    }
  }
}
for (const k of ['draw', 'heights', 'photo', 'matte', 'matteProbe', 'blurAlpha', 'blurRgba', 'backdrop', 'sizeOf'] as const) timed(k)

type Tweak = (r: RenderRequest) => void
const glass: Tweak = (r) => void (r.options = { ...r.options, clockStyle: 'glass' })
const notice: Tweak = (r) => void (r.notification = { id: 'n1', title: '洗衣機', message: '衣服洗好了，記得在下雨前收進來。', icon: '洗', priority: 'high', tag: undefined, devices: [], expiresAt: 0, image: null })

const SCENES: { name: string; theme: ThemeId; tweak?: Tweak; photo?: FixtureName; paired?: FixtureName }[] = [
  ...(['classic', 'lockscreen', 'cover', 'gallery', 'agenda', 'cinema', 'bubble', 'words', 'calendar', 'stamp', 'desktop', 'seasons', 'night'] as const).map((theme) => ({ name: theme, theme })),
  { name: 'lockscreen-glass', theme: 'lockscreen', tweak: glass },
  { name: 'lockscreen-frosted', theme: 'lockscreen', tweak: (r) => (glass(r), void (r.options = { ...r.options, glassClarity: 0 })) },
  { name: 'bubble-glass', theme: 'bubble', tweak: glass },
  { name: 'lockscreen-notice', theme: 'lockscreen', tweak: notice },
  { name: 'lockscreen-pair', theme: 'lockscreen', photo: 'person-portrait', paired: 'scenery-portrait' },
  { name: 'bubble-bright', theme: 'bubble', photo: 'bright-landscape' },
  { name: 'cinema-popout', theme: 'cinema', photo: 'person-landscape', tweak: (r) => void (r.options = { ...r.options, popOut: true }) },
  { name: 'stamp-popout', theme: 'stamp', tweak: (r) => void (r.options = { ...r.options, popOut: true }) },
  { name: 'classic-calibrated', theme: 'classic', tweak: (r) => void (r.calibration = { ...r.calibration, dither: '565', temperature: 30, contrast: 1.1, saturation: 1.2, gamma: 1.1 }) },
]
const SIZES = [
  { width: 1920, height: 1080, photo: 'person-landscape' },
  { width: 1080, height: 1920, photo: 'person-portrait' },
] as const

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!
const range = (xs: number[]) => `${Math.min(...xs).toFixed(0)}–${Math.max(...xs).toFixed(0)}`
const hashes: Record<string, string> = {}
const totals = { minute: [] as number[], photo: [] as number[] }

for (const scene of SCENES) {
  if (only && !only.includes(scene.name)) continue
  for (const { width, height, photo } of SIZES) {
    const name = `${scene.name} ${width}x${height}`
    const base = baseRequest(scene.theme, { width, height })
    base.photo = await loadPhoto(scene.photo ?? photo)
    if (scene.paired) base.pairedPhoto = await loadPhoto(scene.paired)
    scene.tweak?.(base)
    const frame = async (req: RenderRequest) => {
      const { image, layout } = await composeFrame(req)
      const hash = Bun.hash(image.data).toString(16)
      const t = performance.now()
      const { byteLength } = await encodeJpeg(image.data, image, { rotation: 0, quality: req.calibration.jpegQuality, preserveDetail: req.calibration.dither !== 'off' })
      stages.encode = (stages.encode ?? 0) + performance.now() - t
      if (!byteLength) throw new Error(`${name}: empty frame`)
      return { hash, layout }
    }
    const photoMs: number[] = []
    const minuteMs: number[] = []
    let layout = (await frame(base)).layout
    for (let i = 0; i < (part === 'minute' ? 1 : runs); i++) {
      // New bytes too, or what is remembered per image would make it look faster than a real one.
      const { source, matte, meta } = base.photo
      const fresh = { ...base, photo: { ...base.photo, source: source.slice(), matte: matte && matte.slice(), meta: { ...meta, assetId: `${photo}-${i}` } } }
      const t = performance.now()
      layout = (await frame(fresh)).layout
      photoMs.push(performance.now() - t)
    }
    await frame({ ...base, layout })
    for (const k of Object.keys(stages)) stages[k] = 0
    for (let i = 0; i < runs; i++) {
      const now = new Date(base.now.getTime() + i * 7 * 60_000)
      const t = performance.now()
      const { hash } = await frame({ ...base, layout, now })
      minuteMs.push(performance.now() - t)
      hashes[`${name} +${i * 7}`] = hash
    }
    totals.minute.push(median(minuteMs))
    totals.photo.push(median(photoMs))
    const parts = Object.entries(stages).filter(([, v]) => v / runs >= 0.5).map(([k, v]) => `${k} ${(v / runs).toFixed(0)}`)
    console.log(`${name.padEnd(30)} minute ${median(minuteMs).toFixed(1).padStart(6)} (${range(minuteMs)})  photo ${median(photoMs).toFixed(0).padStart(4)} (${range(photoMs)})  ${parts.join(', ')}`)
  }
}
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
console.log(`mean of medians: minute ${mean(totals.minute).toFixed(1)} ms, photo ${mean(totals.photo).toFixed(1)} ms, ${runs} runs each`)

const save = flag('save')
if (save) await Bun.write(save, JSON.stringify(hashes, null, 1))
const check = flag('check')
if (check) {
  const old = (await Bun.file(check).json()) as Record<string, string>
  const differ = Object.keys(hashes).filter((k) => old[k] !== hashes[k])
  console.log(differ.length ? `${differ.length} of ${Object.keys(hashes).length} frames differ:\n  ${differ.join('\n  ')}` : `all ${Object.keys(hashes).length} frames identical`)
  if (differ.length) process.exitCode = 1
}
