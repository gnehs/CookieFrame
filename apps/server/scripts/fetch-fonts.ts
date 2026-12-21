import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const FONT_DIR = join(import.meta.dir, '..', 'assets', 'fonts')
const BASE = 'https://raw.githubusercontent.com/google/fonts/main/ofl/notosanstc'

/** Noto Sans TC (Source Han Sans TC), SIL OFL 1.1. One variable file covers weights 100–900. */
const FILES = [
  { url: `${BASE}/NotoSansTC%5Bwght%5D.ttf`, name: 'NotoSansTC-VF.ttf', minBytes: 5_000_000 },
  { url: `${BASE}/OFL.txt`, name: 'OFL.txt', minBytes: 1_000 },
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
