import Database from 'better-sqlite3'
import { app } from 'electron'
import path from 'path'
import log from '../logger'
import { withDbSpan } from './telemetry'

let db: Database.Database | null = null
let dbWritable = true

export function getDb(): Database.Database {
  if (!db) {
    withDbSpan('DB open', 'db.open', {}, () => {
      const dbPath = path.join(app.getPath('userData'), 'desktop.db')
      log.info({ dbPath })
      db = new Database(dbPath)
      db.pragma('journal_mode = WAL')
      db.pragma('synchronous = NORMAL')
      db.pragma('foreign_keys = ON')
      db.pragma('busy_timeout = 5000')
      db.pragma('temp_store = MEMORY')
      log.info(`[DB] Opened database at ${dbPath}`)
    })
  }
  return db!
}

export function closeDb(): void {
  if (db) {
    withDbSpan('DB close', 'db.close', {}, () => {
      db!.close()
      db = null
      log.info('[DB] Database closed')
    })
  }
}

export function isDbWritable(): boolean {
  return dbWritable
}

export function setDbWritable(writable: boolean): void {
  dbWritable = writable
}
