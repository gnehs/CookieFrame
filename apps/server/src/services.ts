import { join } from 'node:path'
import { createImmichClient, type ImmichClient } from '@cookieframe/immich'
import { DiskCache } from './cache/disk'
import { realClock, type Clock } from './clock'
import type { ServerConfig } from './config'
import { openDb, dbPath, type Db } from './db'
import { DeviceService } from './devices/service'
import { LayoutStore } from './frame/layouts'
import { FrameScheduler } from './frame/scheduler'
import { AdminAuth } from './http/auth'
import { JobService } from './jobs/service'
import { Accounts, type ClientFactory } from './library/accounts'
import { PhotoAnalyzer } from './library/filters'
import { History } from './library/history'
import { Selector } from './library/selector'
import { NotificationCenter } from './notify/service'
import { sendAssetRequested } from './notify/webhook'
import { ChildMatteEngine, type MatteEngine } from './photos/matte-engine'
import { MattingService } from './photos/matting'
import { PhotoPipeline } from './photos/pipeline'
import { ChildPixels } from './pixels/child'
import type { Pixels, RenderFn } from './pixels/operations'
import { CalendarProvider } from './providers/calendar'
import { WeatherProvider } from './providers/weather'
import type { AccountSettings } from './settings/legacy'
import { SettingsService } from './settings/service'

export interface ServiceOverrides {
  clientFactory?: ClientFactory
  render?: RenderFn
  clock?: Clock
  fetch?: typeof fetch
  matteEngine?: MatteEngine
  /** Defaults to a child process that ends when idle. */
  pixels?: Pixels
  /** Defaults to <configDir>/cookieframe.db; ':memory:' for tests. */
  dbPath?: string
  log?: (m: string) => void
}

/**
 * Everything the HTTP layer and the later §5.4 admin endpoints wrap: settings, devices, library
 * (accounts, selector, analyzer), jobs, cache, photos (pipeline, matting) and the frame scheduler.
 */
export interface Services {
  config: ServerConfig
  db: Db
  fetch: typeof fetch
  settings: SettingsService
  adminAuth: AdminAuth
  accounts: Accounts
  clientFor: (a: AccountSettings) => ImmichClient
  analyzer: PhotoAnalyzer
  history: History
  selector: Selector
  jobs: JobService
  cache: DiskCache
  matting: MattingService
  pipeline: PhotoPipeline
  weather: WeatherProvider
  calendar: CalendarProvider
  notifications: NotificationCenter
  devices: DeviceService
  layouts: LayoutStore
  pixels: Pixels
  render: RenderFn
  scheduler: FrameScheduler
  /** §4.1: on boot, after settings save, every 6 h. */
  checkHealth: () => Promise<void>
  dispose: () => void
}

export async function createServices(config: ServerConfig, o: ServiceOverrides = {}): Promise<Services> {
  const log = o.log ?? ((m: string) => console.log(m))
  const fetchImpl = o.fetch ?? fetch
  const clock = o.clock ?? realClock
  const { db, sqlite } = openDb(o.dbPath ?? dbPath(config.configDir))

  const settings = new SettingsService(config.settingsSource === 'file' ? null : db, config.configDir, config.settingsSource, log)
  settings.initialize()

  const clientFactory: ClientFactory = o.clientFactory ?? ((account) => createImmichClient(account, { fetch: fetchImpl }))
  const clientFor = (a: AccountSettings) => clientFactory({ url: a.ImmichServerUrl, apiKey: a.ApiKey })
  const accounts = new Accounts(clientFactory)
  accounts.rebuild(settings.current.Accounts)

  const child = o.pixels ? null : new ChildPixels({ idleMs: config.timing.pixelsIdleMs })
  const pixels = o.pixels ?? child!.pixels
  const render = o.render ?? pixels.render

  const analyzer = new PhotoAnalyzer(db, () => settings.cookieFrame.Filters, pixels)
  const history = new History(db)
  const selector = new Selector(accounts, analyzer, history, () => settings.current.General.RefreshAlbumPeopleInterval)
  const jobs = new JobService(db)
  jobs.register('analyze', async (payload) => {
    const { assetId } = payload as { assetId: string }
    const account = await accounts.forAsset(assetId)
    if (!account) throw new Error(`no account owns ${assetId}`)
    await analyzer.analyze(await account.client.getAsset(assetId), account)
  })

  const cache = new DiskCache(join(config.cacheDir), () => settings.cookieFrame.Cache.MaxGB * 1024 ** 3)
  const engine =
    o.matteEngine ??
    new ChildMatteEngine({ ...config.matting, idleMs: () => settings.cookieFrame.Matting.IdleUnloadSeconds * 1000, timeoutMs: config.timing.matteTimeoutMs, log })
  const matting = new MattingService(db, cache, engine, pixels, { enabled: () => settings.cookieFrame.Matting.Enabled, waitMs: config.timing.matteWaitMs })
  const pipeline = new PhotoPipeline(cache, matting, analyzer, pixels)
  const weather = new WeatherProvider(() => settings.current.General, () => settings.cookieFrame.Weather, fetchImpl)
  const calendar = new CalendarProvider(() => settings.current.General.Webcalendars, config.timeZone, fetchImpl)
  const adminAuth = new AdminAuth(settings, config.adminPasswordEnv)
  const devices = new DeviceService(db, () => settings.cookieFrame.DeviceDefaults, () => adminAuth.state === 'login' || adminAuth.state === 'setup')
  const layouts = new LayoutStore(db)

  let scheduler!: FrameScheduler
  const notifications = new NotificationCenter((ids) => scheduler.invalidate(ids))
  scheduler = new FrameScheduler({
    clock,
    timing: config.timing,
    timeZone: config.timeZone,
    devices,
    selector,
    pipeline,
    notifications,
    weather,
    calendar,
    layouts,
    render,
    pixels,
    interval: () => settings.current.General.Interval,
    onPhotoShown: (device, asset) => {
      history.add(device.id, asset.id)
      sendAssetRequested(settings.current.General.Webhook, asset.id, device.clientIdentifier, fetchImpl)
    },
    log,
  })
  devices.onChange((id, reason) => {
    if (reason === 'approved') scheduler.approved(id)
    else if (reason === 'removed') scheduler.forget(id)
    else scheduler.invalidate([id])
  })

  const checkHealth = async () => {
    await accounts.checkHealth(log)
  }
  settings.onChange(({ accountsChanged, intervalChanged }) => {
    if (accountsChanged) {
      accounts.rebuild(settings.current.Accounts)
      selector.reset()
      scheduler.resetPhotos()
    }
    if (intervalChanged) scheduler.restartInterval()
    if (!settings.cookieFrame.Matting.Enabled) matting.unload()
    void checkHealth()
    scheduler.invalidate(null)
  })

  jobs.resume()
  const healthTimer = setInterval(() => void checkHealth(), config.timing.healthIntervalMs)
  const pruneTimer = setInterval(() => jobs.prune(), 3600_000)

  return {
    config,
    db,
    fetch: fetchImpl,
    settings,
    adminAuth,
    accounts,
    clientFor,
    analyzer,
    history,
    selector,
    jobs,
    cache,
    matting,
    pipeline,
    weather,
    calendar,
    notifications,
    devices,
    layouts,
    pixels,
    render,
    scheduler,
    checkHealth,
    dispose: () => {
      clearInterval(healthTimer)
      clearInterval(pruneTimer)
      scheduler.stopAll()
      notifications.dispose()
      matting.dispose()
      child?.stop()
      jobs.stop()
      sqlite.close()
    },
  }
}
