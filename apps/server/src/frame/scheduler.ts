import { ThemeOptions, type DeviceId, type FrameInput, type Layout, type PixelSize, type PreparedPhoto, type RenderRequest, type ThemeId } from '@cookieframe/shared'
import type { Clock, TimerHandle } from '../clock'
import type { Timing } from '../config'
import { deviceCode, renderSize, type Device, type DeviceService } from '../devices/service'
import type { Candidate, Selector } from '../library/selector'
import type { Asset } from '../library/types'
import type { NotificationCenter } from '../notify/service'
import type { PhotoPipeline } from '../photos/pipeline'
import type { Pixels, RenderFn } from '../pixels/operations'
import { designSize, hasRoomForPair } from '@cookieframe/render/geometry'
import type { CalendarProvider } from '../providers/calendar'
import type { WeatherProvider } from '../providers/weather'
import { isNight, nextMinute } from '../time'
import { layoutLook, type LayoutStore } from './layouts'

export interface Frame {
  id: string
  jpeg: Uint8Array
  /** Time the frame shows (the minute boundary for pre-rendered frames). */
  shows: number
}

interface PhotoSlot {
  candidate: Candidate
  prepared: PreparedPhoto
  paired: { candidate: Candidate; prepared: PreparedPhoto } | null
  /**
   * Layouts that must not outlive this showing: computed without a matte (matting was down, and the
   * crop would differ once it is back) or around this showing's paired photo.
   */
  layouts: Map<string, Layout>
}

/** How long the photo info card stays up after an `info` input. */
export const INFO_VISIBLE_MS = 15_000

interface Runtime {
  id: DeviceId
  running: boolean
  lastSeen: number
  frame: Frame | null
  waiter: { resolve: (f: Frame | null) => void } | null
  current: PhotoSlot | null
  next: Promise<PhotoSlot | null> | null
  back: PhotoSlot[]
  paused: boolean
  showInfo: boolean
  infoTimer: TimerHandle | null
  /** Bumped by every change that affects the picture; a pre-rendered frame from an older version is stale. */
  version: number
  pending: { frame: Frame; version: number } | null
  minuteTimer: TimerHandle | null
  publishTimer: TimerHandle | null
  photoTimer: TimerHandle | null
  /** Renders and state changes, one at a time. Never wait for a photo here: the clock would stop. */
  chain: Promise<unknown>
  /** Photo changes in the order they were asked for; each loads its photo before it joins `chain`. */
  photoChain: Promise<unknown>
  /** Admin "identify": the test pattern shows until this clock time. */
  identifyUntil: number
}

export interface SchedulerDeps {
  clock: Clock
  timing: Timing
  timeZone: string
  devices: DeviceService
  selector: Selector
  pipeline: PhotoPipeline
  notifications: NotificationCenter
  weather: WeatherProvider
  calendar: CalendarProvider
  layouts: LayoutStore
  render: RenderFn
  pixels: Pick<Pixels, 'coverFrame'>
  /** Seconds between photo changes (General.Interval). */
  interval: () => number
  onPhotoShown?: (device: Device, asset: Asset) => void
  log?: (m: string) => void
}

const DEFAULT_SIZE: PixelSize = { width: 1920, height: 1080 }
const BACK_STACK = 5

const isPortraitAsset = (a: Asset): boolean => {
  const w = a.width ?? a.exifInfo?.exifImageWidth
  const h = a.height ?? a.exifInfo?.exifImageHeight
  return !!w && !!h && h > w
}

/**
 * §7.1 per-device frame production. Each online device pre-renders the next minute ahead of the
 * boundary and publishes it exactly at :00, changes photo every Interval, re-renders immediately on
 * notifications/input/admin changes, and stops two minutes after the device was last seen.
 */
export class FrameScheduler {
  private runtimes = new Map<DeviceId, Runtime>()
  private seq = 0
  private readonly log: (m: string) => void

  constructor(private readonly d: SchedulerDeps) {
    this.log = d.log ?? console.error
  }

  private rt(id: DeviceId): Runtime {
    let rt = this.runtimes.get(id)
    if (!rt) {
      rt = {
        id,
        running: false,
        lastSeen: this.d.clock.now(),
        frame: null,
        waiter: null,
        current: null,
        next: null,
        back: [],
        paused: false,
        showInfo: false,
        infoTimer: null,
        version: 0,
        pending: null,
        minuteTimer: null,
        publishTimer: null,
        photoTimer: null,
        chain: Promise.resolve(),
        photoChain: Promise.resolve(),
        identifyUntil: 0,
      }
      this.runtimes.set(id, rt)
    }
    return rt
  }

  /** Marks the device as seen and starts its loop if it was stopped. */
  touch(id: DeviceId): void {
    const rt = this.rt(id)
    rt.lastSeen = this.d.clock.now()
    if (!rt.running) this.start(rt)
  }

  isRunning(id: DeviceId): boolean {
    return this.runtimes.get(id)?.running ?? false
  }

  status(id: DeviceId) {
    const rt = this.runtimes.get(id)
    if (!rt) return null
    return { running: rt.running, frameId: rt.frame?.id ?? null, assetId: rt.current?.candidate.asset.id ?? null, pairedAssetId: rt.current?.paired?.candidate.asset.id ?? null, paused: rt.paused, lastSeen: new Date(rt.lastSeen) }
  }

  private start(rt: Runtime): void {
    rt.running = true
    rt.version++
    // A frame from before the device went offline shows a stale time; wait for a fresh one.
    rt.frame = null
    this.scheduleMinute(rt)
    if (rt.current) {
      this.schedulePhoto(rt)
      void this.serial(rt, () => this.renderAndPublish(rt))
      return
    }
    // With no photo to keep showing, the first frame waits for one.
    void this.changePhoto(rt, () =>
      this.serial(rt, async () => {
        if (!rt.current) this.show(rt, await this.loadNext(rt))
        await this.renderAndPublish(rt)
      }),
    )
  }

  private stop(rt: Runtime): void {
    rt.running = false
    for (const t of [rt.minuteTimer, rt.publishTimer, rt.photoTimer, rt.infoTimer]) if (t) this.d.clock.clearTimeout(t)
    rt.minuteTimer = rt.publishTimer = rt.photoTimer = rt.infoTimer = null
    rt.showInfo = false
    rt.pending = null
    rt.next = null
  }

  /** Nothing is picked, loaded or rendered for a frame that is not there; `touch` starts it again. */
  private goOffline(rt: Runtime): void {
    this.log(`device ${rt.id} offline; rendering stopped`)
    this.stop(rt)
  }

  stopAll(): void {
    for (const rt of this.runtimes.values()) {
      this.stop(rt)
      rt.waiter?.resolve(null)
    }
  }

  private serial(rt: Runtime, fn: () => Promise<unknown>): Promise<unknown> {
    return (rt.chain = this.after(rt, rt.chain, fn))
  }

  private changePhoto(rt: Runtime, fn: () => Promise<unknown>): Promise<unknown> {
    return (rt.photoChain = this.after(rt, rt.photoChain, fn))
  }

  private after(rt: Runtime, previous: Promise<unknown>, fn: () => Promise<unknown>): Promise<unknown> {
    return previous.then(fn).catch((e) => this.log(`device ${rt.id}: ${(e as Error).stack ?? e}`))
  }

  private online(rt: Runtime): boolean {
    return rt.waiter !== null || this.d.clock.now() - rt.lastSeen <= this.d.timing.offlineMs
  }

  // ── minute boundary ────────────────────────────────────────────────────────────────

  private scheduleMinute(rt: Runtime): void {
    const now = this.d.clock.now()
    const boundary = nextMinute(now)
    const renderAt = boundary - this.d.timing.preRenderLeadMs
    rt.minuteTimer = this.d.clock.setTimeout(() => this.preRender(rt, boundary), Math.max(0, renderAt - now))
  }

  private preRender(rt: Runtime, boundary: number): void {
    rt.minuteTimer = null
    if (!rt.running) return
    if (!this.online(rt)) return this.goOffline(rt)
    const version = rt.version
    void this.serial(rt, async () => {
      const frame = await this.renderFrame(rt, boundary)
      if (frame) rt.pending = { frame, version }
    })
    rt.publishTimer = this.d.clock.setTimeout(() => this.publishBoundary(rt, boundary), Math.max(0, boundary - this.d.clock.now()))
  }

  private publishBoundary(rt: Runtime, boundary: number): void {
    rt.publishTimer = null
    if (!rt.running) return
    const pending = rt.pending
    rt.pending = null
    if (pending && pending.version === rt.version && pending.frame.shows === boundary) this.publish(rt, pending.frame)
    else void this.serial(rt, () => this.renderAndPublish(rt))
    this.scheduleMinute(rt)
  }

  // ── photos ─────────────────────────────────────────────────────────────────────────

  private schedulePhoto(rt: Runtime): void {
    if (rt.photoTimer) this.d.clock.clearTimeout(rt.photoTimer)
    rt.photoTimer = null
    if (rt.paused || !rt.running) return
    rt.photoTimer = this.d.clock.setTimeout(() => {
      rt.photoTimer = null
      if (!rt.running) return
      if (this.online(rt)) void this.advance(rt, true)
      else this.goOffline(rt)
    }, Math.max(1, this.d.interval()) * 1000)
  }

  private async prepareSlot(rt: Runtime, exclude: string | null): Promise<PhotoSlot | null> {
    const device = this.d.devices.get(rt.id)
    if (device && !device.approved) return null
    const size = (device && renderSize(device)) ?? DEFAULT_SIZE
    const canvas = designSize(size, device?.settings.rotation ?? 0)
    const candidate = await this.d.selector.pickNext(rt.id, { accept: (a) => a.id !== exclude })
    if (!candidate) return null
    const prepared = await this.d.pipeline.prepare(candidate, canvas)
    let paired: PhotoSlot['paired'] = null
    const { theme, options } = device
      ? { theme: this.themeFor(device, this.d.clock.now()), options: device.settings.themeOptions }
      : { theme: 'lockscreen' as const, options: ThemeOptions.parse({}) }
    if (hasRoomForPair(theme, canvas, options) && prepared.meta.height > prepared.meta.width) {
      const other = await this.d.selector.pickNext(rt.id, { accept: (a) => a.id !== candidate.asset.id && isPortraitAsset(a) })
      if (other) paired = { candidate: other, prepared: await this.d.pipeline.prepare(other, canvas) }
    }
    return { candidate, prepared, paired, layouts: new Map() }
  }

  /** Moves to the next photo once it has loaded; until then the current one stays up and keeps time. */
  private advance(rt: Runtime, automatic = false): Promise<unknown> {
    return this.changePhoto(rt, async () => {
      const slot = await this.loadNext(rt)
      await this.serial(rt, async () => {
        if (automatic && rt.paused) {
          // Paused while it loaded: keep it for when the viewer moves on.
          rt.next = Promise.resolve(slot)
          return
        }
        this.show(rt, slot)
        await this.renderAndPublish(rt)
      })
    })
  }

  /** The prefetched photo, or one prepared now. Null when there is none. */
  private async loadNext(rt: Runtime): Promise<PhotoSlot | null> {
    const pending = rt.next
    rt.next = null
    let slot = pending ? await pending.catch(() => null) : null
    if (!slot) slot = await this.prepareSlot(rt, rt.current?.candidate.asset.id ?? null).catch((e) => {
      this.log(`device ${rt.id}: no photo (${(e as Error).message})`)
      return null
    })
    return slot
  }

  /** Puts a loaded photo up and starts prefetching the one after (§2.1). Null keeps the current photo. */
  private show(rt: Runtime, slot: PhotoSlot | null): void {
    this.setInfo(rt, false)
    if (slot) {
      if (rt.current) rt.back = [...rt.back, rt.current].slice(-BACK_STACK)
      rt.current = slot
      rt.version++
      this.recordShown(rt, slot)
    }
    if (rt.running) {
      const exclude = rt.current?.candidate.asset.id ?? null
      rt.next = this.prepareSlot(rt, exclude).catch(() => null)
      this.schedulePhoto(rt)
    }
  }

  private recordShown(rt: Runtime, slot: PhotoSlot): void {
    const device = this.d.devices.get(rt.id)
    if (device) this.d.onPhotoShown?.(device, slot.candidate.asset)
    if (slot.paired && device) this.d.onPhotoShown?.(device, slot.paired.candidate.asset)
  }

  private previous(rt: Runtime): void {
    this.setInfo(rt, false)
    const prev = rt.back.pop()
    if (!prev) return
    if (rt.current) rt.next = Promise.resolve(rt.current)
    rt.current = prev
    rt.version++
    this.schedulePhoto(rt)
  }

  // ── rendering ──────────────────────────────────────────────────────────────────────

  private nightAt({ settings: s }: Device, at: number): boolean {
    return s.nightEnabled && isNight(new Date(at), s.nightStart, s.nightEnd, this.d.timeZone)
  }

  themeFor(device: Device, at: number): ThemeId {
    return this.nightAt(device, at) ? device.settings.nightTheme : device.settings.theme
  }

  private async renderFrame(rt: Runtime, at: number): Promise<Frame | null> {
    const device = this.d.devices.get(rt.id)
    if (!device) return null
    const size = renderSize(device) ?? DEFAULT_SIZE
    const theme = this.themeFor(device, at)
    const night = this.nightAt(device, at)
    const slot = device.approved ? rt.current : null
    const assetId = slot?.candidate.asset.id ?? null
    const [weather, events] = await Promise.all([this.d.weather.forRender().catch(() => null), this.d.calendar.forRender().catch(() => [])])
    const req: RenderRequest = {
      size,
      rotation: device.settings.rotation,
      theme,
      options: device.settings.themeOptions,
      calibration: device.settings.calibration,
      now: new Date(at),
      timeZone: this.d.timeZone,
      photo: slot?.prepared ?? null,
      pairedPhoto: slot?.paired?.prepared ?? null,
      layout: null,
      weather,
      events,
      notification: this.d.notifications.current(rt.id, night),
      awaitingApproval: device.approved ? null : { code: deviceCode(rt.id), name: device.settings.name || device.clientIdentifier },
      identify: rt.identifyUntil > this.d.clock.now() ? { name: device.settings.name || device.clientIdentifier } : null,
      showInfo: rt.showInfo,
    }
    const persist = !!slot?.prepared.matte && !slot.paired
    const look = layoutLook(theme, req.options)
    const localKey = `${size.width}x${size.height}|${look}`
    if (assetId) req.layout = persist ? this.d.layouts.get(assetId, size, look) : (slot!.layouts.get(localKey) ?? null)
    let jpeg: Uint8Array
    try {
      const result = await this.d.render(req)
      jpeg = result.jpeg
      if (assetId && result.layout && JSON.stringify(result.layout) !== JSON.stringify(req.layout)) {
        if (persist) this.d.layouts.put(assetId, size, look, result.layout)
        else slot!.layouts.set(localKey, result.layout)
      }
    } catch (e) {
      this.log(`device ${rt.id}: render failed: ${(e as Error).message}`)
      if (rt.frame) return null
      jpeg = await this.d.pixels.coverFrame(slot?.prepared.source ?? null, size, device.settings.calibration.jpegQuality)
    }
    return { id: `${at.toString(36)}-${(++this.seq).toString(36)}`, jpeg, shows: at }
  }

  private async renderAndPublish(rt: Runtime): Promise<void> {
    if (!rt.running) return
    const frame = await this.renderFrame(rt, this.d.clock.now())
    if (frame) this.publish(rt, frame)
  }

  private publish(rt: Runtime, frame: Frame): void {
    rt.frame = frame
    const w = rt.waiter
    rt.waiter = null
    w?.resolve(frame)
  }

  /** Immediate re-render (notification, admin change). `null` means every running device. */
  invalidate(ids: DeviceId[] | null): void {
    const targets = ids === null ? [...this.runtimes.values()] : ids.map((id) => this.runtimes.get(id)).filter((r): r is Runtime => !!r)
    for (const rt of targets) {
      if (!rt.running) continue
      rt.version++
      void this.serial(rt, () => this.renderAndPublish(rt))
    }
  }

  /** An admin let this frame in: replace the waiting screen with its first photo. */
  approved(id: DeviceId): void {
    const rt = this.runtimes.get(id)
    if (rt?.running) void this.advance(rt)
  }

  /** The frame was deleted: when it connects again it must not be handed its last photo. */
  forget(id: DeviceId): void {
    const rt = this.runtimes.get(id)
    if (!rt) return
    this.stop(rt)
    this.runtimes.delete(id)
    rt.waiter?.resolve(null)
  }

  /** §6.1 step 4: show the name, resolution and 1px line test pattern for `seconds`, then return to the normal frame. */
  identify(id: DeviceId, seconds = 10): void {
    const rt = this.rt(id)
    rt.lastSeen = this.d.clock.now()
    rt.identifyUntil = this.d.clock.now() + seconds * 1000
    if (!rt.running) this.start(rt)
    else this.invalidate([id])
    this.d.clock.setTimeout(() => this.invalidate([id]), seconds * 1000)
  }

  /** A photo's flags changed: re-pick what comes next, but leave the photo on screen alone. */
  dropPrefetched(): void {
    for (const rt of this.runtimes.values()) {
      rt.next = null
      rt.back = []
      if (!rt.running) rt.current = null
    }
  }

  /** The interval changed: the photo on screen gets the new one, counted from now. */
  restartInterval(): void {
    for (const rt of this.runtimes.values()) if (rt.photoTimer) this.schedulePhoto(rt)
  }

  /** Accounts changed: drop every photo of the old library and show one of the new library now. */
  resetPhotos(): void {
    for (const rt of this.runtimes.values()) {
      void this.changePhoto(rt, async () => {
        rt.next = null
        const slot = rt.running ? await this.loadNext(rt) : null
        await this.serial(rt, async () => {
          rt.back = []
          rt.current = null
          if (!rt.running) return
          rt.version++
          this.show(rt, slot)
          await this.renderAndPublish(rt)
        })
      })
    }
  }

  /** Shows or hides the info card; a shown card hides itself and re-renders after INFO_VISIBLE_MS. */
  private setInfo(rt: Runtime, on: boolean): void {
    if (rt.infoTimer) this.d.clock.clearTimeout(rt.infoTimer)
    rt.infoTimer = null
    rt.showInfo = on
    if (!on) return
    rt.infoTimer = this.d.clock.setTimeout(() => {
      rt.infoTimer = null
      rt.showInfo = false
      if (!rt.running) return
      rt.version++
      void this.serial(rt, () => this.renderAndPublish(rt))
    }, INFO_VISIBLE_MS)
  }

  input(id: DeviceId, kind: FrameInput['kind']): void {
    const rt = this.rt(id)
    rt.lastSeen = this.d.clock.now()
    if (!rt.running) return this.start(rt)
    if (!this.d.devices.get(id)?.approved) return
    if (kind === 'next') return void this.advance(rt)
    if (kind === 'previous') {
      return void this.changePhoto(rt, () =>
        this.serial(rt, async () => {
          this.previous(rt)
          await this.renderAndPublish(rt)
        }),
      )
    }
    rt.version++
    void this.serial(rt, async () => {
      if (kind === 'info') this.setInfo(rt, !rt.showInfo)
      else if (kind === 'pause') {
        rt.paused = !rt.paused
        this.schedulePhoto(rt)
      }
      await this.renderAndPublish(rt)
    })
  }

  /**
   * §5.2 long-poll: returns at once when the current frame differs from `after`, otherwise waits for
   * the next publish. Resolves null (→ 204) on timeout, when a newer request from the same device
   * arrives, or when the client goes away.
   */
  waitNext(id: DeviceId, after: string, signal?: AbortSignal): Promise<Frame | null> {
    this.touch(id)
    const rt = this.rt(id)
    if (rt.frame && rt.frame.id !== after) return Promise.resolve(rt.frame)
    rt.waiter?.resolve(null)
    return new Promise((resolve) => {
      let settled = false
      const timer = this.d.clock.setTimeout(() => done(null), this.d.timing.longPollMs)
      const done = (f: Frame | null) => {
        if (settled) return
        settled = true
        this.d.clock.clearTimeout(timer)
        if (rt.waiter === waiter) rt.waiter = null
        rt.lastSeen = this.d.clock.now()
        resolve(f)
      }
      const waiter = { resolve: done }
      rt.waiter = waiter
      signal?.addEventListener('abort', () => done(null), { once: true })
    })
  }

  currentFrame(id: DeviceId): Frame | null {
    return this.runtimes.get(id)?.frame ?? null
  }

  /** §6.3 fallback: the current photo filling the screen, no clock. */
  async fallback(device: Device): Promise<Uint8Array> {
    const rt = device.approved ? this.runtimes.get(device.id) : null
    return this.d.pixels.coverFrame(rt?.current?.prepared.source ?? null, renderSize(device) ?? DEFAULT_SIZE, device.settings.calibration.jpegQuality)
  }
}
