import { describe, expect, test } from 'bun:test'
import { DeviceSettings, toDeviceId, type Layout, type PreparedPhoto, type RenderRequest, type RenderResult } from '@cookieframe/shared'
import { DEFAULT_TIMING } from '../src/config'
import { operations } from '../src/pixels/operations'
import type { Device, DeviceService } from '../src/devices/service'
import type { LayoutStore } from '../src/frame/layouts'
import { FrameScheduler, INFO_VISIBLE_MS } from '../src/frame/scheduler'
import type { Accounts } from '../src/library/accounts'
import type { PhotoAnalyzer } from '../src/library/filters'
import type { History } from '../src/library/history'
import { Selector, type Candidate } from '../src/library/selector'
import type { Asset } from '../src/library/types'
import { NotificationCenter } from '../src/notify/service'
import type { PhotoPipeline } from '../src/photos/pipeline'
import type { CalendarProvider } from '../src/providers/calendar'
import type { WeatherProvider } from '../src/providers/weather'
import { AccountSettings } from '../src/settings/legacy'
import { FakeClock } from './helpers/harness'

const ID = toDeviceId('frame')
// 2026-12-21 21:59:30 in Asia/Taipei (13:59:30Z).
const START = Date.UTC(2026, 11, 21, 13, 59, 30)

function setup(settings: Partial<DeviceSettings> = {}, seconds: number | (() => number) = 45, matte: Uint8Array | null = null, loaded: (assetId: string) => Promise<void> = async () => {}, library: Selector | null = null) {
  const clock = new FakeClock(START)
  const renders: { at: number; req: RenderRequest }[] = []
  const device: Device = {
    id: ID,
    clientIdentifier: 'frame',
    reported: { width: 800, height: 480, dpr: 1 },
    userAgent: '',
    approved: true,
    settings: DeviceSettings.parse({ nightStart: '22:00', nightEnd: '07:00', ...settings }),
    lastSeenAt: null,
    createdAt: new Date(START),
  }
  let n = 0
  const loads: string[] = []
  const stored = new Map<string, Layout>()
  const selector = library ?? {
    pickNext: async () => ({ asset: { id: `asset-${++n}` }, account: {} }) as unknown as Candidate,
  } as unknown as Selector
  const pipeline = {
    prepare: async (c: Candidate): Promise<PreparedPhoto> => {
      loads.push(c.asset.id)
      await loaded(c.asset.id)
      return {
        meta: { assetId: c.asset.id, width: c.asset.width ?? 4, height: c.asset.height ?? 3, takenAt: null, city: '', country: '', description: '', faces: [] },
        source: new Uint8Array(),
        matte,
      }
    },
  } as unknown as PhotoPipeline
  let scheduler!: FrameScheduler
  const notifications = new NotificationCenter((ids) => scheduler.invalidate(ids), () => clock.now())
  scheduler = new FrameScheduler({
    clock,
    timing: DEFAULT_TIMING,
    timeZone: 'Asia/Taipei',
    devices: { get: () => device } as unknown as DeviceService,
    selector,
    pipeline,
    notifications,
    weather: { forRender: async () => null } as unknown as WeatherProvider,
    calendar: { forRender: async () => [] } as unknown as CalendarProvider,
    layouts: { get: (assetId: string) => stored.get(assetId) ?? null, put: (assetId: string, _s: unknown, _t: unknown, l: Layout) => stored.set(assetId, l) } as unknown as LayoutStore,
    pixels: operations,
    render: async (req): Promise<RenderResult> => {
      renders.push({ at: clock.now(), req })
      const layout: Layout | null = req.photo ? (req.layout ?? { crop: null, pairedAssetId: null, clockAnchor: 'top-left', occlusionAllowed: true }) : null
      return { jpeg: new Uint8Array([renders.length]), layout, occlusionRejectReason: null }
    },
    interval: () => (typeof seconds === 'number' ? seconds : seconds()),
    log: () => {},
  })
  return { clock, renders, scheduler, notifications, stored, loads }
}

/** The real selector over a library that hands out `assets` in order, over and over. */
function libraryOf(assets: Asset[]): Selector {
  let at = 0
  const client = {
    countAssets: async () => assets.length,
    searchRandom: async (_q: unknown, n: number) => Array.from({ length: n }, () => assets[at++ % assets.length]!),
  }
  const accounts = { usable: [{ client, settings: AccountSettings.parse({ ImmichServerUrl: 'http://one', ApiKey: 'k' }) }], record: () => {} }
  const analyzer = { analyze: async () => null, verdict: () => ({ allowed: true }) }
  return new Selector(accounts as unknown as Accounts, analyzer as unknown as PhotoAnalyzer, { recent: () => [] } as unknown as History, () => 12)
}

const shot = (id: string, width: number, height: number) => ({ id, type: 'IMAGE', width, height }) as unknown as Asset

describe('portrait pairs (§7.2)', () => {
  const show = async (assets: Asset[]) => {
    const { clock, renders, scheduler } = setup({}, 45, null, undefined, libraryOf(assets))
    scheduler.touch(ID)
    await clock.advance(0)
    const { photo, pairedPhoto } = renders[0]!.req
    return [photo?.meta.assetId, pairedPhoto?.meta.assetId]
  }
  const landscapes = Array.from({ length: 19 }, (_, i) => shot(`wide-${i}`, 1600, 1200))

  test('a portrait finds its partner in a library that is mostly landscape', async () => {
    expect(await show([shot('tall-1', 1200, 1600), ...landscapes, shot('tall-2', 1200, 1600)])).toEqual(['tall-1', 'tall-2'])
  })

  test('the only portrait is shown alone', async () => {
    expect(await show([shot('tall-1', 1200, 1600), ...landscapes])).toEqual(['tall-1', undefined])
  })
})

describe('scheduler (§7.1)', () => {
  test('pre-renders before the minute and publishes exactly at :00', async () => {
    const { clock, renders, scheduler } = setup()
    scheduler.touch(ID)
    await clock.advance(0)
    expect(renders).toHaveLength(1)
    const first = scheduler.currentFrame(ID)!
    const boundary = Date.UTC(2026, 11, 21, 14, 0, 0)

    await clock.advance(boundary - DEFAULT_TIMING.preRenderLeadMs - clock.now())
    expect(renders).toHaveLength(2)
    expect(renders[1]!.at).toBe(boundary - DEFAULT_TIMING.preRenderLeadMs)
    expect(renders[1]!.req.now.getTime()).toBe(boundary)
    expect(scheduler.currentFrame(ID)!.id).toBe(first.id)

    const waiter = scheduler.waitNext(ID, first.id)
    await clock.advance(boundary - 1 - clock.now())
    expect(scheduler.currentFrame(ID)!.id).toBe(first.id)
    await clock.advance(1)
    const published = await waiter
    expect(published!.shows).toBe(boundary)
    expect(clock.now()).toBe(boundary)
  })

  test('a change after the pre-render makes the boundary re-render instead of publishing a stale frame', async () => {
    const { clock, renders, scheduler, notifications } = setup()
    scheduler.touch(ID)
    await clock.advance(25_000)
    const before = renders.length
    notifications.add({ title: 'Doorbell', durationSec: 30, priority: 'high', devices: [] }, null)
    await clock.advance(0)
    expect(renders.at(-1)!.req.notification?.title).toBe('Doorbell')
    await clock.advance(5_000)
    expect(renders.length).toBe(before + 2)
    expect(renders.at(-1)!.at).toBe(Date.UTC(2026, 11, 21, 14, 0, 0))
    expect(renders.at(-1)!.req.notification?.title).toBe('Doorbell')
  })

  test('changes photo every Interval seconds', async () => {
    const { clock, renders, scheduler } = setup({}, 20)
    scheduler.touch(ID)
    await clock.advance(0)
    const photo = () => renders.at(-1)!.req.photo!.meta.assetId
    expect(photo()).toBe('asset-1')
    await clock.advance(20_000)
    expect(photo()).toBe('asset-2')
    await clock.advance(20_000)
    expect(photo()).toBe('asset-3')
  })

  test('a new Interval applies to the photo already on screen', async () => {
    let interval = 3600
    const { clock, renders, scheduler } = setup({}, () => interval)
    scheduler.touch(ID)
    await clock.advance(10_000)
    interval = 15
    scheduler.restartInterval()
    await clock.advance(14_000)
    expect(renders.at(-1)!.req.photo!.meta.assetId).toBe('asset-1')
    await clock.advance(1_000)
    expect(renders.at(-1)!.req.photo!.meta.assetId).toBe('asset-2')
  })

  test('an offline frame gets no new photos until it is back', async () => {
    const { clock, renders, scheduler, loads } = setup({}, 20)
    scheduler.touch(ID)
    await clock.advance(200_000)
    expect(scheduler.isRunning(ID)).toBe(false)
    const before = { loads: loads.length, renders: renders.length }
    await clock.advance(3600_000)
    expect({ loads: loads.length, renders: renders.length }).toEqual(before)
    scheduler.touch(ID)
    await clock.advance(20_000)
    expect(loads.length).toBeGreaterThan(before.loads)
  })

  test('pause stops photo changes but the clock keeps updating', async () => {
    const { clock, renders, scheduler } = setup({}, 20)
    scheduler.touch(ID)
    await clock.advance(0)
    scheduler.input(ID, 'pause')
    await clock.advance(90_000)
    expect(new Set(renders.map((r) => r.req.photo?.meta.assetId))).toEqual(new Set(['asset-1']))
    expect(renders.filter((r) => r.req.now.getUTCSeconds() === 0).length).toBeGreaterThanOrEqual(1)
  })

  describe('while the next photo is still loading', () => {
    const slow = () => {
      const gate = Promise.withResolvers<void>()
      const s = setup({}, 20, null, (id) => (id === 'asset-2' ? gate.promise : Promise.resolve()))
      const photo = () => s.renders.at(-1)!.req.photo!.meta.assetId
      return { ...s, photo, finish: gate.resolve }
    }

    test('the current photo stays up and the clock keeps updating', async () => {
      const { clock, scheduler, photo, finish } = slow()
      scheduler.touch(ID)
      await clock.advance(30_000)
      for (const minute of [0, 1]) {
        expect(scheduler.currentFrame(ID)!.shows).toBe(Date.UTC(2026, 11, 21, 14, minute, 0))
        expect(photo()).toBe('asset-1')
        scheduler.touch(ID)
        await clock.advance(60_000)
      }
      finish()
      await clock.advance(0)
      expect(photo()).toBe('asset-2')
      expect(scheduler.currentFrame(ID)!.shows).toBe(clock.now())
      await clock.advance(20_000)
      expect(photo()).toBe('asset-3')
    })

    test('inputs keep their order', async () => {
      const { clock, scheduler, photo, finish } = slow()
      scheduler.touch(ID)
      await clock.advance(0)
      for (const kind of ['next', 'next', 'previous'] as const) scheduler.input(ID, kind)
      await clock.advance(0)
      expect(photo()).toBe('asset-1')
      finish()
      await clock.advance(0)
      expect(photo()).toBe('asset-2')
    })

    test('pausing holds the current photo, and next then shows the loaded one', async () => {
      const { clock, scheduler, photo, finish } = slow()
      scheduler.touch(ID)
      await clock.advance(25_000)
      scheduler.input(ID, 'pause')
      finish()
      await clock.advance(60_000)
      expect(photo()).toBe('asset-1')
      scheduler.input(ID, 'next')
      await clock.advance(0)
      expect(photo()).toBe('asset-2')
    })
  })

  test('info input shows the card, auto-hides after 15 s with a re-render, and a new photo hides it', async () => {
    const { clock, renders, scheduler } = setup({}, 3600)
    scheduler.touch(ID)
    await clock.advance(0)
    expect(renders.at(-1)!.req.showInfo).toBe(false)
    scheduler.input(ID, 'info')
    await clock.advance(0)
    expect(renders.at(-1)!.req.showInfo).toBe(true)
    const shown = renders.length
    await clock.advance(INFO_VISIBLE_MS - 1)
    expect(renders.slice(shown).every((r) => r.req.showInfo)).toBe(true)
    await clock.advance(1)
    expect(renders.at(-1)!.req.showInfo).toBe(false)

    scheduler.input(ID, 'info')
    await clock.advance(0)
    scheduler.input(ID, 'info')
    await clock.advance(0)
    expect(renders.at(-1)!.req.showInfo).toBe(false)

    scheduler.input(ID, 'info')
    await clock.advance(0)
    scheduler.input(ID, 'next')
    await clock.advance(0)
    expect(renders.at(-1)!.req.showInfo).toBe(false)
    expect(renders.at(-1)!.req.photo!.meta.assetId).toBe('asset-2')
  })

  test('switches to the night theme at NightStart', async () => {
    const { clock, renders, scheduler } = setup({ theme: 'lockscreen', nightTheme: 'night' })
    scheduler.touch(ID)
    await clock.advance(0)
    expect(renders.at(-1)!.req.theme).toBe('lockscreen')
    await clock.advance(30_000)
    expect(renders.at(-1)!.req.theme).toBe('night')
  })

  test('without a night, the day theme stays on and normal notifications show', async () => {
    const { clock, renders, scheduler, notifications } = setup({ nightEnabled: false, nightStart: '21:00', theme: 'lockscreen', nightTheme: 'night' })
    scheduler.touch(ID)
    await clock.advance(0)
    notifications.add({ title: 'Laundry', durationSec: 30, priority: 'normal', devices: [] }, null)
    await clock.advance(0)
    expect(renders.at(-1)!.req.theme).toBe('lockscreen')
    expect(renders.at(-1)!.req.notification?.title).toBe('Laundry')
  })

  test('stops rendering two minutes after the device was last seen, resumes on the next request', async () => {
    const { clock, renders, scheduler } = setup({}, 3600)
    scheduler.touch(ID)
    await clock.advance(DEFAULT_TIMING.offlineMs + 60_000)
    expect(scheduler.isRunning(ID)).toBe(false)
    const count = renders.length
    await clock.advance(10 * 60_000)
    expect(renders.length).toBe(count)
    const frame = scheduler.waitNext(ID, 'old')
    await clock.advance(0)
    expect((await frame)!.shows).toBe(clock.now())
    expect(scheduler.isRunning(ID)).toBe(true)
  })

  test('normal notifications are hidden at night, high priority ones show', async () => {
    const { clock, renders, scheduler, notifications } = setup({ nightStart: '21:00' })
    scheduler.touch(ID)
    await clock.advance(0)
    notifications.add({ title: 'Laundry', durationSec: 30, priority: 'normal', devices: [] }, null)
    await clock.advance(0)
    expect(renders.at(-1)!.req.notification).toBeNull()
    notifications.add({ title: 'Smoke', durationSec: 30, priority: 'high', devices: [] }, null)
    await clock.advance(0)
    expect(renders.at(-1)!.req.notification?.title).toBe('Smoke')
  })

  test('a layout computed without a matte is reused for that showing only, never persisted', async () => {
    const plain = setup({ nightStart: '23:00' })
    plain.scheduler.touch(ID)
    await plain.clock.advance(30_000)
    const [first, preRender] = plain.renders
    expect(preRender!.req.photo!.meta.assetId).toBe(first!.req.photo!.meta.assetId)
    expect(first!.req.layout).toBeNull()
    expect(preRender!.req.layout).not.toBeNull()
    expect(plain.stored.size).toBe(0)

    const matted = setup({}, 45, new Uint8Array([1]))
    matted.scheduler.touch(ID)
    await matted.clock.advance(0)
    expect([...matted.stored.keys()]).toEqual(['asset-1'])
  })
})
