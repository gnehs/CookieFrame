import { mkdirSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

interface Entry {
  size: number
  usedAt: number
}

/**
 * §11.4 /cache: source images, mattes, crops. Least recently used files are deleted once the
 * total passes `maxBytes()`. Access time is tracked in memory and mirrored to mtime so it
 * survives restarts.
 */
export class DiskCache {
  private entries = new Map<string, Entry>()
  private total = 0

  constructor(
    readonly root: string,
    private readonly maxBytes: () => number,
  ) {
    mkdirSync(root, { recursive: true })
    this.scan(root)
  }

  private scan(dir: string): void {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, d.name)
      if (d.isDirectory()) this.scan(p)
      else if (d.isFile()) {
        const st = statSync(p)
        this.entries.set(relative(this.root, p), { size: st.size, usedAt: st.mtimeMs })
        this.total += st.size
      }
    }
  }

  get usedBytes(): number {
    return this.total
  }
  get fileCount(): number {
    return this.entries.size
  }

  async get(key: string): Promise<Uint8Array | null> {
    const e = this.entries.get(key)
    if (!e) return null
    const file = Bun.file(join(this.root, key))
    if (!(await file.exists())) {
      this.forget(key)
      return null
    }
    e.usedAt = Date.now()
    try {
      const now = new Date()
      utimesSync(join(this.root, key), now, now)
    } catch {}
    return new Uint8Array(await file.arrayBuffer())
  }

  has(key: string): boolean {
    return this.entries.has(key)
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const path = join(this.root, key)
    mkdirSync(dirname(path), { recursive: true })
    await Bun.write(path, bytes)
    this.forget(key)
    this.entries.set(key, { size: bytes.byteLength, usedAt: Date.now() })
    this.total += bytes.byteLength
    this.evict()
  }

  private forget(key: string): void {
    const e = this.entries.get(key)
    if (!e) return
    this.total -= e.size
    this.entries.delete(key)
  }

  delete(key: string): void {
    this.forget(key)
    rmSync(join(this.root, key), { force: true })
  }

  evict(): void {
    const max = this.maxBytes()
    if (this.total <= max) return
    const oldest = [...this.entries].sort((a, b) => a[1].usedAt - b[1].usedAt)
    for (const [key] of oldest) {
      if (this.total <= max) break
      this.delete(key)
    }
  }

  clear(): void {
    for (const key of [...this.entries.keys()]) this.delete(key)
  }
}
