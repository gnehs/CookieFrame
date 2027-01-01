import { describe, expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openDb, dbPath } from '../src/db'
import { SettingsService } from '../src/settings/service'
import { harness, tempDir, testConfig, writeSettings } from './helpers/harness'

const quiet = () => {}
const boot = (dir: string, source: 'database' | 'file' = 'database') => {
  const db = source === 'file' ? null : openDb(dbPath(dir)).db
  const s = new SettingsService(db, dir, source, quiet)
  s.initialize()
  return s
}

const YML = `General:
  Interval: 30
  Language: zh-TW
  Webcalendars:
    - https://example.com/a.ics
  AuthenticationSecret: secret
Accounts:
  - ImmichServerUrl: http://immich:2283
    ApiKey: "k1"
    ShowFavorites: true
    Albums:
      - 11111111-1111-4111-8111-111111111111
    ImagesUntilDate: '2020-01-02'
CookieFrame:
  NotifyToken: tok
  NotifyImageHosts: [ha.local]
  Cache:
    MaxGB: 5
`

describe('settings import (§11.1)', () => {
  test('first boot imports Settings.yml, later boots ignore the file', () => {
    const dir = tempDir()
    writeSettings(dir, YML, 'Settings.yml')
    const s = boot(dir)
    expect(s.current.General.Interval).toBe(30)
    expect(s.current.General.ShowClock).toBe(true)
    expect(s.current.Accounts[0]!.ImagesUntilDate).toBe('2020-01-02T00:00:00')
    expect(s.cookieFrame.NotifyToken).toBe('tok')
    expect(s.cookieFrame.Cache.MaxGB).toBe(5)
    expect(s.cookieFrame.Matting).toEqual({ Enabled: true, IdleUnloadSeconds: 10, Prefetch: true })

    writeSettings(dir, YML.replace('Interval: 30', 'Interval: 99'), 'Settings.yml')
    expect(boot(dir).current.General.Interval).toBe(30)
  })

  test('files written for the separate matting service still load, and its empty Url still means off', () => {
    for (const source of ['database', 'file'] as const) {
      const withUrl = tempDir()
      writeSettings(withUrl, `${YML}  Matting:\n    Url: http://matting:8000\n    IdleUnloadSeconds: 60\n`, 'Settings.yml')
      expect(boot(withUrl, source).cookieFrame.Matting).toEqual({ Enabled: true, IdleUnloadSeconds: 60, Prefetch: true })
      const off = tempDir()
      writeSettings(off, `${YML}  Matting:\n    Url: ''\n`, 'Settings.yml')
      expect(boot(off, source).cookieFrame.Matting.Enabled).toBe(false)
    }
  })

  test('json is preferred over yml and keys match case-insensitively', () => {
    const dir = tempDir()
    writeSettings(dir, YML, 'Settings.yml')
    writeSettings(dir, { general: { interval: 12 }, accounts: [{ immichServerUrl: 'http://x', apiKey: 'k' }] })
    const s = boot(dir)
    expect(s.current.General.Interval).toBe(12)
    expect(s.current.Accounts[0]!.ImmichServerUrl).toBe('http://x')
  })

  test('ApiKeyFile is resolved, but stays unresolved in the stored settings', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'key.txt'), 'from-file\n')
    writeSettings(dir, { Accounts: [{ ImmichServerUrl: 'http://x', ApiKeyFile: join(dir, 'key.txt') }] })
    const s = boot(dir)
    expect(s.current.Accounts[0]!.ApiKey).toBe('from-file')
    expect(s.snapshot.raw.Accounts[0]!.ApiKey).toBe('')
  })

  test('an invalid file is not imported and the instance is not claimable', () => {
    const dir = tempDir()
    writeSettings(dir, { Accounts: [{ ImmichServerUrl: 'http://x' }] })
    const s = boot(dir)
    expect(s.current.Accounts).toHaveLength(0)
    expect(s.isUnconfigured).toBe(false)
    writeSettings(dir, { Accounts: [{ ImmichServerUrl: 'http://x', ApiKey: 'fixed' }] })
    expect(boot(dir).current.Accounts[0]!.ApiKey).toBe('fixed')
  })

  test('file mode is read-only and strict', () => {
    const dir = tempDir()
    writeSettings(dir, YML, 'Settings.yml')
    const s = boot(dir, 'file')
    expect(s.current.General.Interval).toBe(30)
    expect(() => s.updateLegacy({})).toThrow()
    writeSettings(dir, YML.replace('Interval: 30', 'Intervall: 30'), 'Settings.yml')
    expect(() => boot(dir, 'file')).toThrow(/Unknown setting 'General.Intervall'/)
  })
})

describe('admin settings API', () => {
  test('GET omits the CookieFrame block and PUT keeps it', async () => {
    const config = testConfig({ adminPasswordEnv: 'pw' })
    writeSettings(config.configDir, YML, 'Settings.yml')
    const h = await harness(config)
    const auth = { authorization: 'Bearer pw', 'content-type': 'application/json' }
    const got = await (await h.request('/api/Admin/Settings', { headers: auth })).json()
    expect(Object.keys(got)).toEqual(['General', 'Accounts'])
    expect(got.General.interval).toBe(30)
    got.General.interval = 60
    const put = await h.request('/api/Admin/Settings', { method: 'PUT', headers: auth, body: JSON.stringify(got) })
    expect(put.status).toBe(200)
    expect(h.services.settings.current.General.Interval).toBe(60)
    expect(h.services.settings.cookieFrame.NotifyToken).toBe('tok')
    const bad = await h.request('/api/Admin/Settings', { method: 'PUT', headers: auth, body: JSON.stringify({ General: { interval: 'soon' } }) })
    expect(bad.status).toBe(400)
    expect((await bad.json()).title).toBe('Bad Request')
    h.close()
  })

  test('IMMICHFRAME_ADMIN_PASSWORD wins over the stored password', async () => {
    const config = testConfig({ adminPasswordEnv: 'env-pw' })
    writeSettings(config.configDir, { General: { AdminPassword: 'stored-pw' } })
    const h = await harness(config)
    expect((await h.request('/api/Admin/Settings', { headers: { authorization: 'Bearer stored-pw' } })).status).toBe(401)
    expect((await h.request('/api/Admin/Settings', { headers: { authorization: 'Bearer env-pw' } })).status).toBe(200)
    h.close()
  })

  test('fresh install: setup claims once, then login', async () => {
    const h = await harness(testConfig())
    expect(await (await h.request('/api/Admin/Status')).json()).toEqual({ state: 'setup' })
    const claim = () => h.request('/api/Admin/Setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adminPassword: 'new' }) })
    expect((await claim()).status).toBe(200)
    expect((await claim()).status).toBe(409)
    expect(await (await h.request('/api/Admin/Status')).json()).toEqual({ state: 'login' })
    h.close()
  })

  test('file mode: Status says file, everything else is 403', async () => {
    const config = testConfig({ settingsSource: 'file', adminPasswordEnv: 'pw' })
    writeSettings(config.configDir, YML, 'Settings.yml')
    const h = await harness(config)
    expect(await (await h.request('/api/Admin/Status')).json()).toEqual({ state: 'file' })
    expect((await h.request('/api/Admin/Settings', { headers: { authorization: 'Bearer pw' } })).status).toBe(403)
    expect((await h.request('/api/Admin/Setup', { method: 'POST', body: '{}' })).status).toBe(403)
    h.close()
  })
})

describe('frame auth (§5.5)', () => {
  test('AuthenticationSecret guards frame endpoints but not /api/Config or the page', async () => {
    const config = testConfig()
    writeSettings(config.configDir, YML, 'Settings.yml')
    const h = await harness(config)
    expect((await h.request('/api/Weather')).status).toBe(401)
    expect((await h.request('/api/Weather', { headers: { authorization: 'Bearer wrong' } })).status).toBe(401)
    expect((await h.request('/api/Weather', { headers: { authorization: 'Bearer secret' } })).status).toBe(204)
    expect((await h.request('/api/Config')).status).toBe(200)
    expect((await h.request('/')).status).toBe(200)
    expect((await h.request('/frame.js')).status).toBe(200)
    h.close()
  })

  test('/api/Config forces low-power values for low-power devices', async () => {
    const h = await harness(testConfig())
    const plain = await (await h.request('/api/Config?clientIdentifier=tv')).json()
    expect(plain.imageZoom).toBe(true)
    h.services.devices.ensure('t-v')
    const low = await (await h.request('/api/Config?clientIdentifier=tv')).json()
    expect(low).toMatchObject({ imageZoom: false, imagePan: false, showProgressBar: false, transitionDuration: 0, style: 'none' })
    h.close()
  })
})

describe('upgrade to the 10 s matting idle time', () => {
  /** Stores `seconds`, then opens the database again as if the last migration had not run yet. */
  const upgrade = async (seconds: number) => {
    const dir = tempDir()
    writeSettings(dir, YML, 'Settings.yml')
    const old = boot(dir)
    await old.updateCookieFrame({ ...old.cookieFrame, Matting: { Enabled: false, IdleUnloadSeconds: seconds, Prefetch: false } })
    const { sqlite } = openDb(dbPath(dir))
    sqlite.run('DELETE FROM __drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations)')
    sqlite.close()
    return { dir, before: old.cookieFrame, after: boot(dir) }
  }

  test('the old default becomes the new one and nothing else changes', async () => {
    const { before, after } = await upgrade(300)
    expect(after.cookieFrame).toEqual({ ...before, Matting: { ...before.Matting, IdleUnloadSeconds: 10 } })
    expect(after.current.Accounts[0]!.ApiKey).toBe('k1')
  })

  test('another value is kept', async () => {
    expect((await upgrade(60)).after.cookieFrame.Matting.IdleUnloadSeconds).toBe(60)
  })

  test('300 set after the upgrade stays', async () => {
    const { dir, after } = await upgrade(300)
    await after.updateCookieFrame({ ...after.cookieFrame, Matting: { ...after.cookieFrame.Matting, IdleUnloadSeconds: 300 } })
    expect(boot(dir).cookieFrame.Matting.IdleUnloadSeconds).toBe(300)
  })
})
