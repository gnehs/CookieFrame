import { Hono } from 'hono'
import type { Services } from '../../services'
import { cacheUsage } from './cache'
import { deviceDto } from './devices'
import { jobsSnapshot } from './jobs'

export type WarningCode = 'no-accounts' | 'immich-error' | 'immich-rejected' | 'immich-unverified' | 'matting-down' | 'matting-on-cpu' | 'device-offline' | 'device-waiting'

/** 總覽: device state plus the problems an operator should see first. */
export function overviewRoutes(s: Services) {
  return new Hono().use('*', s.adminAuth.middleware()).get('/', (c) => {
    const devices = s.devices.list().map((d) => deviceDto(s, d)).filter((d) => !d.archived)
    const warnings: { code: WarningCode; detail: string }[] = []
    if (s.accounts.all.length === 0) warnings.push({ code: 'no-accounts', detail: '' })
    for (const a of s.accounts.all) {
      const h = s.accounts.health.get(a.url)
      if (h?.error) warnings.push({ code: h.support?.kind === 'rejected' ? 'immich-rejected' : 'immich-error', detail: h.error })
      else if (h?.support?.kind === 'unverified') warnings.push({ code: 'immich-unverified', detail: `${a.url} ${h.version ?? ''}` })
    }
    const matting = s.matting.status()
    if (matting.enabled && matting.lastError) warnings.push({ code: 'matting-down', detail: matting.lastError })
    if (matting.enabled && matting.cudaError) warnings.push({ code: 'matting-on-cpu', detail: matting.cudaError })
    for (const d of devices) {
      if (!d.approved) warnings.push({ code: 'device-waiting', detail: `${d.code} · ${d.name || d.clientIdentifier}` })
      else if (!d.online) warnings.push({ code: 'device-offline', detail: d.name || d.clientIdentifier })
    }
    return c.json({
      devices,
      warnings,
      accounts: s.accounts.all.map((a) => ({ url: a.url, version: s.accounts.health.get(a.url)?.version ?? null })),
      matting,
      jobs: jobsSnapshot(s),
      cache: cacheUsage(s),
      notifications: s.notifications.list().length,
    })
  })
}
