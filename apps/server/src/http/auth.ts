import { timingSafeEqual } from 'node:crypto'
import type { MiddlewareHandler } from 'hono'
import type { SettingsService } from '../settings/service'

export type AdminUiState = 'setup' | 'login' | 'disabled' | 'file'

function bearer(header: string | undefined): string | null {
  if (!header || !/^bearer /i.test(header)) return null
  return header.slice(7).trim()
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/** §5.5 frame auth: `AuthenticationSecret` as Bearer; no secret configured means no auth. */
export function frameAuth(settings: SettingsService): MiddlewareHandler {
  return async (c, next) => {
    const secret = settings.current.General.AuthenticationSecret
    if (secret == null) return next()
    const header = c.req.header('authorization')
    if (!header) return c.text('Missing Authorization Header', 401)
    const token = bearer(header)
    if (token === null) return c.text('Invalid Authorization Header', 401)
    if (!safeEqual(token, secret)) return c.text('The AuthenticationSecret was not correct!', 401)
    return next()
  }
}

/** AdminAuthService.cs: env password wins; file mode disables the admin API entirely. */
export class AdminAuth {
  constructor(
    private readonly settings: SettingsService,
    private readonly envPassword: string | null,
  ) {}

  password(): string | null {
    if (this.settings.isFileManaged) return null
    if (this.envPassword) return this.envPassword
    const stored = this.settings.snapshot.raw.General.AdminPassword
    return stored?.trim() ? stored : null
  }

  get setupRequired(): boolean {
    return this.password() === null && this.settings.isUnconfigured
  }

  get state(): AdminUiState {
    if (this.settings.isFileManaged) return 'file'
    if (this.password() !== null) return 'login'
    return this.setupRequired ? 'setup' : 'disabled'
  }

  /** `anonymous` endpoints skip the password but are still off in file mode unless `allowWhenFileManaged`. */
  middleware(opts: { anonymous?: boolean; allowWhenFileManaged?: boolean } = {}): MiddlewareHandler {
    return async (c, next) => {
      if (this.state === 'file' && !opts.allowWhenFileManaged) {
        return c.text('Settings are managed by the configuration file. The admin UI is disabled.', 403)
      }
      if (opts.anonymous) return next()
      const password = this.password()
      if (password === null) {
        return c.text('CookieFrame is not set up yet. Open /admin to choose an admin password, or set the IMMICHFRAME_ADMIN_PASSWORD environment variable.', 401)
      }
      const token = bearer(c.req.header('authorization'))
      if (token === null) return c.text('Missing Authorization Header', 401)
      if (!safeEqual(token, password)) return c.text('The admin password was not correct!', 401)
      return next()
    }
  }
}

/** §5.3: `NotifyToken` as Bearer; endpoint disabled when no token is configured. */
export function notifyAuth(settings: SettingsService): MiddlewareHandler {
  return async (c, next) => {
    const token = settings.cookieFrame.NotifyToken
    if (!token) return c.text('Notifications are disabled: set CookieFrame.NotifyToken.', 403)
    const given = bearer(c.req.header('authorization'))
    if (given === null || !safeEqual(given, token)) return c.text('The notify token was not correct!', 401)
    return next()
  }
}
