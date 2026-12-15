import type Database from 'better-sqlite3'
import { getDb, setDbWritable } from './database'
import { repairDirtySearchIndexes } from './writers/threads-writer'
import log from '../logger'
import { withDbSpan, captureDbReadOnly } from './telemetry'

interface Migration {
  id: number
  name: string
  up: (db: Database.Database) => void
}

import * as m001 from './migrations/001-initial-schema'
import * as m002 from './migrations/002-thread-title-flag'
import * as m003 from './migrations/003-thread-starred'
import * as m004 from './migrations/004-mcp-app-ui-metadata'
import * as m005 from './migrations/005-agents'
import * as m006 from './migrations/006-enabled-skills'
import * as m007 from './migrations/007-per-thread-settings'
import * as m008 from './migrations/008-thread-archived'
import * as m009 from './migrations/009-thread-search'

const migrations: Migration[] = [
  { id: 1, name: '001-initial-schema', up: m001.up },
  { id: 2, name: '002-thread-title-flag', up: m002.up },
  { id: 3, name: '003-thread-starred', up: m003.up },
  { id: 4, name: '004-mcp-app-ui-metadata', up: m004.up },
  { id: 5, name: '005-agents', up: m005.up },
  { id: 6, name: '006-enabled-skills', up: m006.up },
  { id: 7, name: '007-per-thread-settings', up: m007.up },
  { id: 8, name: '008-thread-archived', up: m008.up },
  { id: 9, name: '009-thread-search', up: m009.up },
]

export function runMigrations(): void {
  withDbSpan(
    'DB migrations',
    'db.migrate',
    { 'db.migration_count': migrations.length },
    () => {
      const db = getDb()

      db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)

      const applied = new Set(
        (db.prepare('SELECT id FROM migrations').all() as { id: number }[]).map(
          (row) => row.id
        )
      )

      const highestApplied = Math.max(0, ...applied)
      const highestKnown =
        migrations.length > 0 ? migrations[migrations.length - 1]!.id : 0

      if (highestApplied > highestKnown) {
        log.warn(
          `[DB] Database schema (v${highestApplied}) is newer than app (v${highestKnown}). ` +
            'Skipping SQLite writes to avoid corruption.'
        )
        captureDbReadOnly(highestApplied, highestKnown)
        setDbWritable(false)
        return
      }

      for (const migration of migrations) {
        if (applied.has(migration.id)) continue

        log.info(`[DB] Running migration: ${migration.name}`)
        db.transaction(() => {
          migration.up(db)
          db.prepare('INSERT INTO migrations (id, name) VALUES (?, ?)').run(
            migration.id,
            migration.name
          )
        })()
        log.info(`[DB] Migration applied: ${migration.name}`)
      }

      try {
        const repairedIndexes = repairDirtySearchIndexes()
        if (repairedIndexes > 0) {
          log.info(
            `[DB] Repaired ${repairedIndexes} dirty thread search index(es)`
          )
        }
      } catch (err) {
        log.error('[DB] Failed to repair dirty thread search indexes:', err)
      }
    }
  )
}
