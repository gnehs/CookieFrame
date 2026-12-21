import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { drizzle, type BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'
import * as schema from './schema'

export type Db = BunSQLiteDatabase<typeof schema>

const migrationsFolder = resolve(import.meta.dir, '../../drizzle')

/** Opens (or creates) the database and applies pending migrations. `:memory:` is accepted for tests. */
export function openDb(path: string): { db: Db; sqlite: Database } {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const sqlite = new Database(path, { create: true })
  sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
  const db = drizzle(sqlite, { schema })
  migrate(db, { migrationsFolder })
  return { db, sqlite }
}

export function dbPath(configDir: string): string {
  return join(configDir, 'cookieframe.db')
}

export { schema }
