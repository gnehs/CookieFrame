import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

/** Single row (id = 1): the ImmichFrame `General`/`Accounts` document plus the `CookieFrame` block. */
export const settings = sqliteTable('settings', {
  id: integer('id').primaryKey(),
  /** ImmichFrame-shaped JSON with PascalCase keys, exactly as Settings.json would hold it. */
  legacyJson: text('legacy_json').notNull(),
  cookieFrameJson: text('cookieframe_json').notNull(),
  importedFrom: text('imported_from'),
  version: integer('version').notNull().default(1),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export const devices = sqliteTable('devices', {
  id: text('id').primaryKey(),
  clientIdentifier: text('client_identifier').notNull(),
  reportedWidth: integer('reported_width'),
  reportedHeight: integer('reported_height'),
  dpr: real('dpr'),
  userAgent: text('user_agent').notNull().default(''),
  /** Frames known before approval existed keep playing; new ones are inserted as false. */
  approved: integer('approved', { mode: 'boolean' }).notNull().default(true),
  /** DeviceSettings JSON (name, overrides, theme, calibration...). */
  settingsJson: text('settings_json').notNull(),
  lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
})

export const photos = sqliteTable(
  'photos',
  {
    assetId: text('asset_id').primaryKey(),
    accountUrl: text('account_url').notNull(),
    checksum: text('checksum').notNull(),
    isFavorite: integer('is_favorite', { mode: 'boolean' }).notNull().default(false),
    takenAt: integer('taken_at', { mode: 'timestamp_ms' }),
    screenshot: integer('screenshot', { mode: 'boolean' }),
    document: integer('document', { mode: 'boolean' }),
    blurScore: real('blur_score'),
    dhash: text('dhash'),
    /** Set when another, sharper shot of the same burst exists. */
    burstOf: text('burst_of'),
    /** Manual override from the admin UI: 'allow' bypasses filters, 'hide' never shows. */
    manual: text('manual', { enum: ['allow', 'hide'] }),
    depthDisabled: integer('depth_disabled', { mode: 'boolean' }).notNull().default(false),
    analyzedAt: integer('analyzed_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('photos_taken_at').on(t.accountUrl, t.takenAt)],
)

export const mattes = sqliteTable('mattes', {
  /** checksum|edited|modelVersion */
  key: text('key').primaryKey(),
  checksum: text('checksum').notNull(),
  edited: integer('edited', { mode: 'boolean' }).notNull(),
  modelVersion: text('model_version').notNull(),
  path: text('path'),
  status: text('status', { enum: ['ready', 'failed'] }).notNull(),
  error: text('error'),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export const layouts = sqliteTable(
  'layouts',
  {
    assetId: text('asset_id').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    theme: text('theme').notNull(),
    layoutJson: text('layout_json').notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.assetId, t.width, t.height, t.theme] })],
)

export const history = sqliteTable(
  'history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    deviceId: text('device_id').notNull(),
    assetId: text('asset_id').notNull(),
    shownAt: integer('shown_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('history_device').on(t.deviceId, t.id)],
)

export const jobs = sqliteTable(
  'jobs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind', { enum: ['analyze', 'matte'] }).notNull(),
    key: text('key').notNull(),
    payloadJson: text('payload_json').notNull(),
    status: text('status', { enum: ['queued', 'running', 'done', 'failed'] }).notNull(),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [uniqueIndex('jobs_kind_key').on(t.kind, t.key), index('jobs_status').on(t.status)],
)
