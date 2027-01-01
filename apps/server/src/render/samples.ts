/** Dev tool: `bun src/render/samples.ts <outDir>` renders every theme at 1920×1080 and 1080×1920. */
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import type { ThemeId } from '@cookieframe/shared'
import { baseRequest, loadPhoto, type FixtureName } from '../../test-fixtures/fixtures'
import { renderFrame } from './index'

const out = process.argv[2] ?? join(tmpdir(), 'cookieframe-samples')
const only = process.argv[3]?.split(',')
await mkdir(out, { recursive: true })

const THEMES: ThemeId[] = ['classic', 'lockscreen', 'cover', 'gallery', 'agenda', 'cinema', 'bubble', 'words', 'calendar', 'stamp', 'desktop', 'seasons', 'night']
const SIZES = [
  { width: 1920, height: 1080, photo: 'person-landscape' as FixtureName },
  { width: 1080, height: 1920, photo: 'person-portrait' as FixtureName },
]

for (const theme of THEMES) {
  if (only && !only.includes(theme)) continue
  for (const s of SIZES) {
    const req = baseRequest(theme, { width: s.width, height: s.height })
    req.photo = await loadPhoto(s.photo)
    if (theme === 'classic' && s.width > s.height) {
      req.photo = await loadPhoto('person-portrait')
      req.pairedPhoto = await loadPhoto('scenery-portrait')
    }
    const t0 = performance.now()
    const cold = await renderFrame(req)
    const t1 = performance.now()
    const warm = await renderFrame({ ...req, layout: cold.layout })
    const t2 = performance.now()
    const file = join(out, `${theme}-${s.width}x${s.height}.jpg`)
    await Bun.write(file, warm.jpeg)
    console.log(
      `${theme.padEnd(10)} ${s.width}x${s.height} cold ${(t1 - t0).toFixed(0)}ms warm ${(t2 - t1).toFixed(0)}ms ` +
        `${(warm.jpeg.byteLength / 1024).toFixed(0)}KB anchor=${cold.layout?.clockAnchor} crop=${cold.layout?.crop ? 'yes' : 'none'} ` +
        `reject=${warm.occlusionRejectReason ?? '-'}`,
    )
  }
}

/** Edge cases worth eyeballing: fallbacks, contrast, overlays, panel options. */
const extras: { name: string; tweak: (r: ReturnType<typeof baseRequest>) => Promise<void> }[] = [
  { name: 'lockscreen-portrait-on-landscape', tweak: async (r) => void (r.photo = await loadPhoto('person-portrait')) },
  { name: 'lockscreen-bright', tweak: async (r) => void (r.photo = await loadPhoto('bright-landscape')) },
  { name: 'lockscreen-no-matte', tweak: async (r) => void (r.photo = await loadPhoto('person-landscape', { matte: false })) },
  {
    name: 'lockscreen-notification-12h',
    tweak: async (r) => {
      r.photo = await loadPhoto('person-landscape')
      r.options = { ...r.options, hour12: true }
      r.notification = {
        id: 'n1',
        title: '洗衣機',
        message: '衣服洗好了，記得在下雨前收進來。這是一段比較長的通知內容，用來測試換行。',
        icon: '洗',
        priority: 'high',
        tag: undefined,
        devices: [],
        expiresAt: 0,
        image: null,
      }
    },
  },
  {
    name: 'classic-identify-dither565-rot90',
    tweak: async (r) => {
      r.theme = 'classic'
      r.photo = await loadPhoto('person-portrait')
      r.rotation = 90
      r.identify = { name: '客廳相框' }
      r.calibration = { ...r.calibration, dither: '565', temperature: 30, contrast: 1.1, saturation: 1.2, gamma: 1.1 }
    },
  },
  { name: 'night-no-photo', tweak: async (r) => void (r.theme = 'night') },
]
for (const e of extras) {
  if (only && !only.includes(e.name)) continue
  const req = baseRequest('lockscreen', { width: 1920, height: 1080 })
  await e.tweak(req)
  const t0 = performance.now()
  const res = await renderFrame(req)
  const file = join(out, `extra-${e.name}.jpg`)
  await Bun.write(file, res.jpeg)
  console.log(
    `${e.name.padEnd(36)} ${(performance.now() - t0).toFixed(0)}ms ${(res.jpeg.byteLength / 1024).toFixed(0)}KB ` +
      `crop=${res.layout?.crop ? 'yes' : 'none'} anchor=${res.layout?.clockAnchor} reject=${res.occlusionRejectReason ?? '-'}`,
  )
}
