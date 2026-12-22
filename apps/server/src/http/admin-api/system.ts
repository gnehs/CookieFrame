import { Hono } from 'hono'
import { z } from 'zod'
import { CookieFrameSettings } from '@cookieframe/shared'
import { checkAccount } from '../../library/accounts'
import { AccountSettings, toAdminSettingsDto } from '../../settings/legacy'
import type { Services } from '../../services'
import { cacheUsage } from './cache'
import { jobsSnapshot } from './jobs'
import { zv } from './validate'

const parts = CookieFrameSettings.shape
export const SettingsPatch = z.object({
  Matting: parts.Matting.removeDefault().optional(),
  Cache: parts.Cache.removeDefault().optional(),
  Filters: parts.Filters.removeDefault().optional(),
  DeviceDefaults: parts.DeviceDefaults.removeDefault().optional(),
})

/** NotifyToken and the host whitelist live behind /Notify; they are never part of this view. */
function publicSettings(s: Services) {
  const { NotifyToken: _t, NotifyImageHosts: _h, ...rest } = s.settings.cookieFrame
  return rest
}

function accountsHealth(s: Services) {
  return s.accounts.all.map((a) => {
    const h = s.accounts.health.get(a.url)
    return { url: a.url, version: h?.version ?? null, support: h?.support ?? null, error: h?.error ?? null, checkedAt: h?.checkedAt.toISOString() ?? null }
  })
}

/** An account typed into the admin UI. An empty key means the stored one of account `index`. */
export const AccountTest = z.object({ url: z.url({ protocol: /^https?$/ }), apiKey: z.string(), index: z.number().int().min(0).nullable() })

/** §5.4 + §12 系統: Immich versions and permissions, matting health, queue, cache, settings. */
export function systemRoutes(s: Services) {
  return new Hono()
    .use('*', s.adminAuth.middleware())
    .get('/', (c) =>
      c.json({
        version: s.config.version,
        timeZone: s.config.timeZone,
        settingsSource: s.config.settingsSource,
        accounts: accountsHealth(s),
        matting: s.matting.status(),
        jobs: jobsSnapshot(s),
        cache: cacheUsage(s),
      }),
    )
    .post('/Check', async (c) => {
      await s.checkHealth()
      return c.json({ accounts: accountsHealth(s) })
    })
    .get('/Immich', async (c) => {
      const accounts = await Promise.all(
        s.accounts.all.map(async (a) => {
          try {
            const r = await a.client.checkPermissions()
            return { url: a.url, version: `${r.version.major}.${r.version.minor}.${r.version.patch}`, support: r.support, missing: r.missing as string[], error: null as string | null }
          } catch (e) {
            return { url: a.url, version: null, support: null, missing: [] as string[], error: (e as Error).message }
          }
        }),
      )
      return c.json({ accounts })
    })
    .post('/Immich/Test', zv('json', AccountTest), async (c) => {
      const { url, apiKey, index } = c.req.valid('json')
      const key = apiKey.trim() || (index === null ? '' : (s.settings.current.Accounts[index]?.ApiKey ?? ''))
      const failed = (error: string, version: string | null = null) => c.json({ version, missing: [] as string[], error: error as string | null })
      if (!key) return failed('請填入 API 金鑰')
      const immich = s.clientFor(AccountSettings.parse({ ImmichServerUrl: url, ApiKey: key }))
      const check = await checkAccount(immich, url)
      if (!check.success) return failed(check.message, check.version)
      try {
        const r = await immich.checkPermissions()
        return c.json({ version: check.version, missing: r.missing as string[], error: null as string | null })
      } catch (e) {
        return failed((e as Error).message, check.version)
      }
    })
    .get('/Matting', (c) => c.json(s.matting.status()))
    .get('/Settings', (c) => c.json(publicSettings(s)))
    .put('/Settings', zv('json', SettingsPatch), async (c) => {
      try {
        await s.settings.updateCookieFrame({ ...s.settings.cookieFrame, ...c.req.valid('json') })
      } catch (e) {
        return c.json({ error: (e as Error).message }, 400)
      }
      return c.json(publicSettings(s), 200)
    })
    .get('/Export', (c) => {
      const body = { exportedAt: new Date().toISOString(), version: s.config.version, ...toAdminSettingsDto(s.settings.snapshot.raw), CookieFrame: s.settings.cookieFrame, devices: s.devices.list().map((d) => ({ clientIdentifier: d.clientIdentifier, settings: d.settings })) }
      return new Response(JSON.stringify(body, null, 2), { headers: { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="cookieframe-settings.json"', 'cache-control': 'no-store' } })
    })
}
