import { join, resolve } from 'node:path'
import type { MatteDevicePreference } from './photos/matte-engine'

export type SettingsSource = 'database' | 'file'

export interface Timing {
  /** §5.2: Frame/Next answers 204 after this long without a new frame. */
  longPollMs: number
  /** §7.1: stop rendering for a device not seen for this long. */
  offlineMs: number
  /** How long before each minute boundary the next frame is pre-rendered. */
  preRenderLeadMs: number
  /** §8.1: a render waits this long for its matte, then goes on without. */
  matteWaitMs: number
  /** §8.1: a matting process silent for this long is killed. Generous, because a slow NAS CPU needs minutes. */
  matteTimeoutMs: number
  /** The process that decodes, renders and encodes ends after this long without work. */
  pixelsIdleMs: number
  /** §4.1 periodic Immich version check. */
  healthIntervalMs: number
}

export const DEFAULT_TIMING: Timing = {
  longPollMs: 70_000,
  offlineMs: 120_000,
  preRenderLeadMs: 5_000,
  matteWaitMs: 30_000,
  matteTimeoutMs: 300_000,
  pixelsIdleMs: 5_000,
  healthIntervalMs: 6 * 3600_000,
}

export interface ServerConfig {
  configDir: string
  cacheDir: string
  port: number
  timeZone: string
  settingsSource: SettingsSource
  /** IMMICHFRAME_ADMIN_PASSWORD; wins over the stored password. */
  adminPasswordEnv: string | null
  version: string
  frameDir: string
  adminDistDir: string
  matting: {
    modelPath: string
    device: MatteDevicePreference
    /** null uses every core. */
    threads: number | null
  }
  timing: Timing
}

const repoRoot = resolve(import.meta.dir, '../../..')

export function parseSettingsSource(raw: string | undefined): SettingsSource {
  if (!raw || !raw.trim() || raw.toLowerCase() === 'database') return 'database'
  if (raw.toLowerCase() === 'file') return 'file'
  throw new Error(`Unknown IMMICHFRAME_CONFIG_SOURCE value '${raw}'. Expected 'database' or 'file'.`)
}

export function parseMattingDevice(raw: string | undefined): MatteDevicePreference {
  const v = raw?.trim().toLowerCase() || 'auto'
  if (v === 'auto' || v === 'cpu' || v === 'cuda') return v
  throw new Error(`Unknown MATTING_DEVICE value '${raw}'. Expected 'auto', 'cpu' or 'cuda'.`)
}

function parseThreads(raw: string | undefined): number | null {
  if (!raw?.trim()) return null
  const n = Number(raw)
  if (Number.isInteger(n) && n > 0) return n
  throw new Error(`Invalid MATTING_THREADS value '${raw}'. Expected a positive integer.`)
}

export function configFromEnv(env: Record<string, string | undefined> = process.env): ServerConfig {
  return {
    configDir: resolve(env.CONFIG_DIR ?? env.IMMICHFRAME_CONFIG_PATH ?? './config'),
    cacheDir: resolve(env.CACHE_DIR ?? './cache'),
    port: Number(env.PORT ?? 8080),
    timeZone: env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone,
    settingsSource: parseSettingsSource(env.IMMICHFRAME_CONFIG_SOURCE),
    adminPasswordEnv: env.IMMICHFRAME_ADMIN_PASSWORD?.trim() || null,
    version: env.COOKIEFRAME_VERSION ?? '0.1.0',
    frameDir: resolve(env.FRAME_DIR ?? join(repoRoot, 'apps/frame')),
    adminDistDir: resolve(env.ADMIN_DIST_DIR ?? join(repoRoot, 'apps/admin/dist')),
    matting: {
      modelPath: resolve(env.MATTING_MODEL ?? join(repoRoot, 'models/birefnet-matting.onnx')),
      device: parseMattingDevice(env.MATTING_DEVICE),
      threads: parseThreads(env.MATTING_THREADS),
    },
    timing: DEFAULT_TIMING,
  }
}
