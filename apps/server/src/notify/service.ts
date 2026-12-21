import type { ActiveNotification, NotifyRequest } from '@cookieframe/shared'
import { toDeviceId, type DeviceId } from '@cookieframe/shared'

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_REDIRECTS = 3

export class NotifyImageError extends Error {
  override name = 'NotifyImageError'
  /** True when the URL itself is not allowed (→ 400), false when fetching it failed. */
  constructor(message: string, readonly rejected = false) {
    super(message)
  }
}

/** `host` or `host:port` entries; a bare host allows any port. */
export function hostAllowed(url: URL, whitelist: string[]): boolean {
  return whitelist.some((entry) => {
    const e = entry.trim().toLowerCase()
    return e === url.host.toLowerCase() || e === url.hostname.toLowerCase()
  })
}

/** Fetches a notification image server-side; redirects are followed only within the same host. */
export async function fetchNotifyImage(raw: string, whitelist: string[], fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  let url = new URL(raw)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new NotifyImageError('imageUrl must be http(s)', true)
  if (!hostAllowed(url, whitelist)) throw new NotifyImageError(`imageUrl host '${url.host}' is not in CookieFrame.NotifyImageHosts`, true)
  const origin = url.host
  for (let hop = 0; ; hop++) {
    const res = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {})
      const loc = res.headers.get('location')
      if (!loc || hop >= MAX_REDIRECTS) throw new NotifyImageError('imageUrl redirected too often')
      const next = new URL(loc, url)
      if (next.host !== origin) throw new NotifyImageError(`imageUrl redirected to another host (${next.host})`)
      url = next
      continue
    }
    if (!res.ok) throw new NotifyImageError(`imageUrl answered ${res.status}`)
    if (!(res.headers.get('content-type') ?? '').toLowerCase().startsWith('image/')) throw new NotifyImageError('imageUrl is not an image')
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new NotifyImageError('imageUrl image is larger than 5 MB')
    return bytes
  }
}

interface Stored extends ActiveNotification {
  targets: DeviceId[] | null
  createdAt: number
}

/** Active notifications; a timer removes each when it expires. `onChange` receives the affected devices (null = all). */
export class NotificationCenter {
  private items: Stored[] = []
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private seq = 0

  constructor(
    private readonly onChange: (devices: DeviceId[] | null) => void,
    private readonly now: () => number = Date.now,
  ) {}

  add(req: NotifyRequest, image: Uint8Array | null): ActiveNotification {
    const targets = req.devices.length ? req.devices.map(toDeviceId) : null
    const affected: (DeviceId[] | null)[] = [targets]
    if (req.tag) {
      for (const old of this.items.filter((n) => n.tag === req.tag)) {
        affected.push(old.targets)
        this.drop(old.id)
      }
    }
    const id = `n${++this.seq}`
    const { durationSec, imageUrl: _imageUrl, devices: _devices, ...rest } = req
    const n: Stored = { ...rest, devices: req.devices, id, expiresAt: this.now() + durationSec * 1000, image, targets, createdAt: this.now() }
    this.items.push(n)
    this.timers.set(id, setTimeout(() => this.expire(id), durationSec * 1000))
    this.emit(affected)
    return this.publicView(n)
  }

  removeTag(tag: string): number {
    const hits = this.items.filter((n) => n.tag === tag)
    for (const n of hits) this.drop(n.id)
    if (hits.length) this.emit(hits.map((n) => n.targets))
    return hits.length
  }

  private expire(id: string): void {
    const n = this.items.find((x) => x.id === id)
    if (!n) return
    this.drop(id)
    this.emit([n.targets])
  }

  private drop(id: string): void {
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    this.items = this.items.filter((n) => n.id !== id)
  }

  private emit(groups: (DeviceId[] | null)[]): void {
    if (groups.some((g) => g === null)) return this.onChange(null)
    this.onChange([...new Set(groups.flat() as DeviceId[])])
  }

  private publicView(n: Stored): ActiveNotification {
    const { targets: _t, createdAt: _c, ...rest } = n
    return rest
  }

  /** The notification a device shows now: high priority first, then newest. At night only high priority (§5.3). */
  current(device: DeviceId, night: boolean): ActiveNotification | null {
    const now = this.now()
    const visible = this.items
      .filter((n) => n.expiresAt > now && (n.targets === null || n.targets.includes(device)))
      .filter((n) => !night || n.priority === 'high')
      .sort((a, b) => (a.priority === b.priority ? b.createdAt - a.createdAt : a.priority === 'high' ? -1 : 1))
    return visible[0] ? this.publicView(visible[0]) : null
  }

  list(): ActiveNotification[] {
    return this.items.map((n) => this.publicView(n))
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
  }
}
