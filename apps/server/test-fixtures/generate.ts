/**
 * Deterministic synthetic photos with hand-built mattes, so render tests need no Immich and no
 * licensed images. Run `bun test-fixtures/generate.ts`; outputs are committed next to this file.
 */
import { join } from 'node:path'
import sharp from 'sharp'

const OUT = import.meta.dir

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type RGB = [number, number, number]
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0))
  return t * t * (3 - 2 * t)
}

interface Scene {
  name: string
  width: number
  height: number
  seed: number
  sky: [RGB, RGB]
  ground: [RGB, RGB]
  horizon: number
  person: { cx: number; headY: number; headR: number; shirt: RGB; hair: RGB } | null
}

function ridge(x: number, seed: number, amp: number, base: number) {
  return (
    base +
    amp * (0.5 * Math.sin(x * 6.1 + seed) + 0.3 * Math.sin(x * 13.7 + seed * 2.1) + 0.2 * Math.sin(x * 31.3 + seed * 0.7))
  )
}

function draw(s: Scene) {
  const { width: W, height: H } = s
  const rgb = new Uint8Array(W * H * 3)
  const matte = new Uint8Array(W * H)
  const rand = mulberry32(s.seed)
  const strandPhase = Array.from({ length: 6 }, () => rand() * Math.PI * 2)
  const p = s.person
  const short = Math.min(W, H)
  for (let y = 0; y < H; y++) {
    const v = y / H
    for (let x = 0; x < W; x++) {
      const u = x / W
      let c: RGB
      if (v < s.horizon) {
        c = mix(s.sky[0], s.sky[1], smooth(0, s.horizon, v))
        const sun = Math.exp(-((u - 0.22) ** 2 + (v - s.horizon * 0.7) ** 2) / 0.01)
        c = mix(c, [255, 240, 210], sun * 0.6)
        const r1 = ridge(u, s.seed, 0.06, s.horizon - 0.08)
        const r2 = ridge(u, s.seed + 3, 0.04, s.horizon - 0.02)
        if (v > r1) c = mix(c, [110, 125, 150], 0.75)
        if (v > r2) c = mix(c, [70, 85, 100], 0.85)
      } else {
        c = mix(s.ground[0], s.ground[1], smooth(s.horizon, 1, v))
        c = mix(c, [0, 0, 0], 0.15 * Math.sin(u * 40 + v * 90) ** 2)
      }
      let a = 0
      if (p) {
        const hx = p.cx * W
        const hy = p.headY * H
        const r = p.headR * short
        const dx = x - hx
        const dy = y - hy
        // head + hair: ellipse with fuzzy, strand-like rim
        const ang = Math.atan2(dy, dx)
        const hairR = r * 1.18
        const ell = Math.sqrt((dx / (hairR * 0.92)) ** 2 + (dy / hairR) ** 2)
        const strands = strandPhase.reduce((acc, ph, i) => acc + Math.sin(ang * (23 + i * 17) + ph) / (i + 2), 0)
        const rim = 0.06 + 0.04 * strands
        const hairA = 1 - smooth(1 - rim, 1 + rim, ell)
        const faceEll = Math.sqrt((dx / (r * 0.78)) ** 2 + ((dy - r * 0.15) / (r * 0.95)) ** 2)
        const faceA = 1 - smooth(0.97, 1.0, faceEll)
        // shoulders: rounded trapezoid from below the chin to the bottom edge
        const top = hy + r * 1.25
        const t = clamp01((y - top) / (r * 1.2))
        const halfW = r * (0.45 + 2.3 * Math.sqrt(t))
        const bodyA = y < top - r * 0.2 ? 0 : (1 - smooth(halfW - 1.5, halfW + 1.5, Math.abs(dx))) * smooth(top - r * 0.2, top + r * 0.1, y)
        const neckA = (1 - smooth(r * 0.32, r * 0.35, Math.abs(dx))) * smooth(hy, hy + r * 0.3, y) * (y < top + r * 0.2 ? 1 : 0)
        let pc: RGB = p.shirt
        const shade = 0.75 + 0.25 * Math.cos((dx / (halfW + 1)) * 1.4)
        pc = [pc[0] * shade, pc[1] * shade, pc[2] * shade]
        if (neckA > 0) pc = mix(pc, [205, 160, 130], neckA)
        a = Math.max(bodyA, neckA)
        if (hairA > 0) {
          pc = mix(pc, p.hair, hairA)
          a = Math.max(a, hairA)
        }
        if (faceA > 0) {
          const lit = 0.85 + 0.15 * Math.cos((dx / r) * 1.2)
          pc = mix(pc, [232 * lit, 188 * lit, 160 * lit], faceA)
        }
        c = mix(c, pc, a)
      }
      const n = (rand() - 0.5) * 14
      const i = (y * W + x) * 3
      rgb[i] = Math.max(0, Math.min(255, c[0] + n))
      rgb[i + 1] = Math.max(0, Math.min(255, c[1] + n))
      rgb[i + 2] = Math.max(0, Math.min(255, c[2] + n))
      matte[y * W + x] = Math.round(a * 255)
    }
  }
  return { rgb, matte }
}

const scenes: Scene[] = [
  {
    name: 'person-landscape',
    width: 3000,
    height: 2000,
    seed: 7,
    sky: [[62, 110, 182], [236, 196, 160]],
    ground: [[86, 104, 62], [52, 60, 38]],
    horizon: 0.62,
    person: { cx: 0.58, headY: 0.36, headR: 0.11, shirt: [196, 70, 60], hair: [44, 30, 24] },
  },
  {
    name: 'person-portrait',
    width: 2000,
    height: 3000,
    seed: 11,
    sky: [[40, 80, 150], [210, 160, 190]],
    ground: [[70, 90, 110], [30, 40, 55]],
    horizon: 0.55,
    person: { cx: 0.5, headY: 0.33, headR: 0.15, shirt: [40, 90, 140], hair: [30, 22, 18] },
  },
  {
    name: 'scenery-portrait',
    width: 1600,
    height: 2400,
    seed: 23,
    sky: [[30, 60, 120], [250, 170, 110]],
    ground: [[60, 50, 40], [25, 20, 18]],
    horizon: 0.6,
    person: null,
  },
  {
    name: 'bright-landscape',
    width: 3000,
    height: 2000,
    seed: 31,
    sky: [[200, 225, 250], [250, 250, 248]],
    ground: [[240, 242, 245], [215, 220, 228]],
    horizon: 0.5,
    person: { cx: 0.3, headY: 0.55, headR: 0.09, shirt: [30, 30, 36], hair: [20, 16, 14] },
  },
]

for (const s of scenes) {
  const { rgb, matte } = draw(s)
  await sharp(rgb, { raw: { width: s.width, height: s.height, channels: 3 } })
    .jpeg({ quality: 90 })
    .toFile(join(OUT, `${s.name}.jpg`))
  if (s.person) {
    await sharp(matte, { raw: { width: s.width, height: s.height, channels: 1 } })
      .png({ compressionLevel: 9 })
      .toFile(join(OUT, `${s.name}.matte.png`))
    const r = s.person.headR * Math.min(s.width, s.height)
    const face = {
      x: (s.person.cx * s.width - r) / s.width,
      y: (s.person.headY * s.height - r * 1.1) / s.height,
      w: (2 * r) / s.width,
      h: (2.2 * r) / s.height,
    }
    await Bun.write(join(OUT, `${s.name}.json`), JSON.stringify({ width: s.width, height: s.height, face }, null, 2) + '\n')
  }
  console.log(`wrote ${s.name}`)
}
