import { eq } from 'drizzle-orm'
import { DeviceSettings, physicalSize, toDeviceId, type CheckIn, type CookieFrameSettings, type DeviceId, type PixelSize } from '@cookieframe/shared'
import { schema, type Db } from '../db'

export interface Device {
  id: DeviceId
  clientIdentifier: string
  reported: { width: number; height: number; dpr: number } | null
  userAgent: string
  /** Whether an admin let this frame show photos. */
  approved: boolean
  settings: DeviceSettings
  lastSeenAt: Date | null
  createdAt: Date
}

type Row = typeof schema.devices.$inferSelect

/** Offline this long, a frame leaves the admin's lists until it connects again. */
export const ARCHIVE_AFTER_MS = 7 * 24 * 3600_000

export function isArchived(d: Device, now = Date.now()): boolean {
  return now - (d.lastSeenAt ?? d.createdAt).getTime() >= ARCHIVE_AFTER_MS
}

/** Shown on the frame and in the admin so that the two can be matched. Not a secret. */
export function deviceCode(id: DeviceId): string {
  const letters = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  const hash = Number(BigInt.asUintN(20, BigInt(Bun.hash(id))))
  return [15, 10, 5, 0].map((shift) => letters[(hash >> shift) & 31]).join('')
}

function fromRow(r: Row): Device {
  return {
    id: r.id as DeviceId,
    clientIdentifier: r.clientIdentifier,
    reported: r.reportedWidth && r.reportedHeight && r.dpr ? { width: r.reportedWidth, height: r.reportedHeight, dpr: r.dpr } : null,
    userAgent: r.userAgent,
    approved: r.approved,
    settings: DeviceSettings.parse(JSON.parse(r.settingsJson)),
    lastSeenAt: r.lastSeenAt,
    createdAt: r.createdAt,
  }
}

/** §6.1: admin overrides win; otherwise innerWidth × DPR rounded; null for a native app that never reported. */
export function renderSize(d: Device): PixelSize | null {
  const reported = d.reported ? physicalSize(d.reported) : null
  const width = d.settings.overrideWidth ?? reported?.width
  const height = d.settings.overrideHeight ?? reported?.height
  return width && height ? { width, height } : null
}

export type DeviceChange = 'checkin' | 'settings' | 'approved' | 'removed'
export type DeviceListener = (id: DeviceId, reason: DeviceChange) => void

export class DeviceService {
  private listeners = new Set<DeviceListener>()

  constructor(
    private readonly db: Db,
    private readonly defaults: () => CookieFrameSettings['DeviceDefaults'],
    /** False while the admin UI is off: nobody could approve a frame there. */
    private readonly canApprove: () => boolean,
  ) {}

  onChange(fn: DeviceListener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit(id: DeviceId, reason: DeviceChange): void {
    for (const l of this.listeners) l(id, reason)
  }

  private read(r: Row): Device {
    const d = fromRow(r)
    return d.approved || this.canApprove() ? d : { ...d, approved: true }
  }

  get(id: DeviceId): Device | null {
    const r = this.db.select().from(schema.devices).where(eq(schema.devices.id, id)).get()
    return r ? this.read(r) : null
  }

  find(clientIdentifier: string): Device | null {
    return clientIdentifier ? this.get(toDeviceId(clientIdentifier)) : null
  }

  list(): Device[] {
    return this.db.select().from(schema.devices).all().map((r) => this.read(r))
  }

  private initialSettings(): DeviceSettings {
    const d = this.defaults()
    return DeviceSettings.parse({ theme: d.Theme, nightTheme: d.NightTheme, nightStart: d.NightStart, nightEnd: d.NightEnd, calibration: { jpegQuality: d.JpegQuality } })
  }

  /** Creates the device on first contact. Idempotent. */
  ensure(clientIdentifier: string): Device {
    const id = toDeviceId(clientIdentifier)
    const existing = this.get(id)
    if (existing) return existing
    this.db
      .insert(schema.devices)
      .values({ id, clientIdentifier, approved: !this.canApprove(), settingsJson: JSON.stringify(this.initialSettings()), createdAt: new Date() })
      .onConflictDoNothing()
      .run()
    return this.get(id)!
  }

  checkIn(c: CheckIn): Device {
    const d = this.ensure(c.clientIdentifier)
    const before = d.reported ? physicalSize(d.reported) : null
    this.db
      .update(schema.devices)
      .set({ reportedWidth: Math.round(c.width), reportedHeight: Math.round(c.height), dpr: c.dpr, userAgent: c.userAgent, lastSeenAt: new Date() })
      .where(eq(schema.devices.id, d.id))
      .run()
    const after = this.get(d.id)!
    const size = physicalSize(c)
    if (!before || before.width !== size.width || before.height !== size.height) this.emit(d.id, 'checkin')
    return after
  }

  touch(id: DeviceId, at = new Date()): void {
    this.db.update(schema.devices).set({ lastSeenAt: at }).where(eq(schema.devices.id, id)).run()
  }

  /** For the §5.4 admin endpoints; triggers an immediate re-render. */
  updateSettings(id: DeviceId, patch: Partial<DeviceSettings>): Device {
    const d = this.get(id)
    if (!d) throw new Error(`Unknown device '${id}'`)
    const settings = DeviceSettings.parse({ ...d.settings, ...patch })
    this.db.update(schema.devices).set({ settingsJson: JSON.stringify(settings) }).where(eq(schema.devices.id, id)).run()
    this.emit(id, 'settings')
    return this.get(id)!
  }

  approve(id: DeviceId): Device {
    this.db.update(schema.devices).set({ approved: true }).where(eq(schema.devices.id, id)).run()
    this.emit(id, 'approved')
    return this.get(id)!
  }

  remove(id: DeviceId): void {
    this.db.delete(schema.devices).where(eq(schema.devices.id, id)).run()
    this.emit(id, 'removed')
  }
}
