import { createApp } from './app'
import { configFromEnv } from './config'
import { createServices } from './services'

const config = configFromEnv()
console.log(`CookieFrame ${config.version} · settings source: ${config.settingsSource} · TZ ${config.timeZone}`)
const services = await createServices(config)
const app = createApp(services)

const server = Bun.serve({
  port: config.port,
  // §5.2: longer than the 70 s long-poll so idle connections are not cut first.
  idleTimeout: 120,
  fetch: app.fetch,
})
console.log(`Listening on http://localhost:${server.port}`)

// Not awaited: an unreachable Immich must not delay startup (the admin UI is needed to fix it).
void services.checkHealth().catch((e) => console.error(`Immich version check failed: ${(e as Error).message}`))

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    services.dispose()
    void server.stop(true)
    process.exit(0)
  })
}
