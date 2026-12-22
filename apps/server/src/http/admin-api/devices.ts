import { Hono } from 'hono'
import { z } from 'zod'
import { DeviceSettings, toDeviceId, type DeviceId } from '@cookieframe/shared'
import { deviceCode, isArchived, renderSize, type Device } from '../../devices/service'
import type { Services } from '../../services'
import { jpegResponse, issues, zv } from './validate'

export function deviceDto(s: Services, d: Device) {
  const st = s.scheduler.status(d.id)
  return {
    id: d.id,
    clientIdentifier: d.clientIdentifier,
    name: d.settings.name,
    reported: d.reported,
    userAgent: d.userAgent,
    settings: d.settings,
    renderSize: renderSize(d),
    lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
    online: s.scheduler.isRunning(d.id),
    approved: d.approved,
    code: deviceCode(d.id),
    archived: !s.scheduler.isRunning(d.id) && isArchived(d),
    paused: st?.paused ?? false,
    frameId: st?.frameId ?? null,
    assetId: st?.assetId ?? null,
  }
}
export type DeviceDto = ReturnType<typeof deviceDto>

export const DevicePatch = z.custom<Partial<DeviceSettings>>((v) => typeof v === 'object' && v !== null && !Array.isArray(v), 'expected an object')
export const DeviceCommand = z.object({ command: z.enum(['next', 'previous', 'pause', 'identify']), seconds: z.number().min(2).max(60).optional() })

/** §5.4 /api/Admin/Devices */
export function deviceRoutes(s: Services) {
  const find = (raw: string) => s.devices.get(toDeviceId(raw))
  return new Hono()
    .use('*', s.adminAuth.middleware())
    .get('/', (c) => c.json({ devices: s.devices.list().map((d) => deviceDto(s, d)) }))
    .get('/:id', (c) => {
      const d = find(c.req.param('id'))
      return d ? c.json(deviceDto(s, d), 200) : c.json({ error: 'Unknown device' }, 404)
    })
    .put('/:id/Settings', zv('json', DevicePatch), (c) => {
      const d = find(c.req.param('id'))
      if (!d) return c.json({ error: 'Unknown device' }, 404)
      const merged = DeviceSettings.safeParse({ ...d.settings, ...c.req.valid('json') })
      if (!merged.success) return c.json({ error: issues(merged.error) }, 400)
      return c.json(deviceDto(s, s.devices.updateSettings(d.id, merged.data)), 200)
    })
    .post('/:id/Approve', (c) => {
      const d = find(c.req.param('id'))
      return d ? c.json(deviceDto(s, s.devices.approve(d.id)), 200) : c.json({ error: 'Unknown device' }, 404)
    })
    .delete('/:id', (c) => {
      const d = find(c.req.param('id'))
      if (!d) return c.json({ error: 'Unknown device' }, 404)
      s.devices.remove(d.id)
      return c.body(null, 204)
    })
    .post('/:id/Command', zv('json', DeviceCommand), (c) => {
      const d = find(c.req.param('id'))
      if (!d) return c.json({ error: 'Unknown device' }, 404)
      if (!s.scheduler.isRunning(d.id)) return c.json({ error: '相框離線，連線後才能操作。' }, 409)
      const { command, seconds } = c.req.valid('json')
      if (command === 'identify') s.scheduler.identify(d.id as DeviceId, seconds ?? 10)
      else s.scheduler.input(d.id, command)
      return c.json({ ok: true }, 202)
    })
    .get('/:id/Frame', (c) => {
      const d = find(c.req.param('id'))
      const frame = d ? s.scheduler.currentFrame(d.id) : null
      return frame ? jpegResponse(frame.jpeg, { 'x-frame-id': frame.id }) : c.json({ error: 'No frame yet: the device is offline.' }, 404)
    })
}
