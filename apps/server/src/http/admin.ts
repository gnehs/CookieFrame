import { Hono } from 'hono'
import type { Services } from '../services'
import { checkAccount } from '../library/accounts'
import { AccountSettings, parseLegacyDocument, resolveAccount, SettingsInvalidError, toAdminSettingsDto } from '../settings/legacy'
import { problem } from './dto'

const problemJson = { 'content-type': 'application/problem+json' }

async function body(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    return undefined
  }
}

const isInvalid = (e: unknown) => e instanceof SettingsInvalidError || (e as Error).name === 'SyntaxError'

/** §5.1 admin endpoints, unchanged from ImmichFrame (AdminController.cs). */
export function adminCompatRoutes(s: Services): Hono {
  const app = new Hono()
  const auth = s.adminAuth

  app.get('/api/Admin/Status', auth.middleware({ anonymous: true, allowWhenFileManaged: true }), (c) => c.json({ state: auth.state }))

  app.post('/api/Admin/Setup', auth.middleware({ anonymous: true }), async (c) => {
    const b = (await body(c.req.raw)) as { adminPassword?: string; AdminPassword?: string } | undefined
    const password = b?.adminPassword ?? b?.AdminPassword ?? ''
    if (!password.trim()) return c.json(problem(400, 'An admin password is required.'), 400, problemJson)
    try {
      const result = await s.settings.claimSetup(password, () => auth.setupRequired)
      if (result === 'alreadyClaimed') return c.json(problem(409, 'CookieFrame is already configured.'), 409, problemJson)
    } catch (e) {
      if (isInvalid(e)) return c.json(problem(400, (e as Error).message), 400, problemJson)
      throw e
    }
    return c.json({ warnings: [] })
  })

  app.get('/api/Admin/Settings', auth.middleware(), (c) => {
    c.header('cache-control', 'no-store')
    return c.json(toAdminSettingsDto(s.settings.snapshot.raw))
  })

  app.put('/api/Admin/Settings', auth.middleware(), async (c) => {
    let snapshot
    try {
      snapshot = await s.settings.updateLegacy(await body(c.req.raw))
    } catch (e) {
      return c.json(problem(400, (e as Error).message), 400, problemJson)
    }
    const checks = await Promise.all(snapshot.current.Accounts.map((a) => checkAccount(s.clientFor(a), a.ImmichServerUrl)))
    return c.json({ warnings: checks.filter((r) => !r.success).map((r) => r.message) })
  })

  app.post('/api/Admin/Settings/TestAccount', auth.middleware(), async (c) => {
    let account
    try {
      const raw = await body(c.req.raw)
      account = resolveAccount(parseLegacyDocument({ Accounts: [raw ?? {}] }, false).legacy.Accounts[0] ?? AccountSettings.parse({}))
    } catch (e) {
      return c.json({ success: false, message: (e as Error).message, version: null })
    }
    const r = await checkAccount(s.clientFor(account), account.ImmichServerUrl)
    return c.json({ success: r.success, message: r.message, version: r.version })
  })

  return app
}
