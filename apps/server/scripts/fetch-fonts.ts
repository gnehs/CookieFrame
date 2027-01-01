import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const FONT_DIR = join(import.meta.dir, '..', 'assets', 'fonts')
const BASE = 'https://raw.githubusercontent.com/google/fonts/main/ofl'

/** Variable fonts, all SIL OFL 1.1: Inter for Latin and digits, Noto Sans TC for Chinese, Noto Serif TC for the themes set in Ming type. */
const FILES = [
  { url: `${BASE}/inter/Inter%5Bopsz,wght%5D.ttf`, name: 'Inter-VF.ttf', minBytes: 500_000 },
  { url: `${BASE}/inter/OFL.txt`, name: 'OFL-Inter.txt', minBytes: 1_000 },
  { url: `${BASE}/notosanstc/NotoSansTC%5Bwght%5D.ttf`, name: 'NotoSansTC-VF.ttf', minBytes: 5_000_000 },
  { url: `${BASE}/notosanstc/OFL.txt`, name: 'OFL.txt', minBytes: 1_000 },
  { url: `${BASE}/notoseriftc/NotoSerifTC%5Bwght%5D.ttf`, name: 'NotoSerifTC-VF.ttf', minBytes: 10_000_000 },
  { url: `${BASE}/notoseriftc/OFL.txt`, name: 'OFL-NotoSerifTC.txt', minBytes: 1_000 },
]

await mkdir(FONT_DIR, { recursive: true })
for (const file of FILES) {
  const target = join(FONT_DIR, file.name)
  if ((await Bun.file(target).exists()) && Bun.file(target).size >= file.minBytes) {
    console.log(`skip ${file.name}`)
    continue
  }
  const res = await fetch(file.url)
  if (!res.ok) throw new Error(`${file.url}: HTTP ${res.status}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (bytes.byteLength < file.minBytes) throw new Error(`${file.name}: only ${bytes.byteLength} bytes`)
  await Bun.write(target, bytes)
  console.log(`wrote ${file.name} (${bytes.byteLength} bytes)`)
}
