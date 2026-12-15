import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let tempDir = ''

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => tempDir),
  },
}))

vi.mock('../../logger', () => ({
  default: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('../telemetry', () => ({
  withDbSpan: (
    _name: string,
    _op: string,
    _attrs: unknown,
    cb: () => unknown
  ) => cb(),
  captureDbReadOnly: vi.fn(),
}))

import log from '../../logger'
import { closeDb, getDb } from '../database'
import { runMigrations } from '../migrator'

describe('getDb SQLite pragmas and startup migrations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thv-db-pragma-'))
  })

  afterEach(() => {
    closeDb()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('configures WAL, synchronous=NORMAL, foreign_keys=ON, busy_timeout=5000, and temp_store=MEMORY', () => {
    const db = getDb()

    expect(db.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(db.pragma('synchronous', { simple: true })).toBe(1) // NORMAL
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1) // ON
    expect(db.pragma('busy_timeout', { simple: true })).toBe(5000)
    expect(db.pragma('temp_store', { simple: true })).toBe(2) // MEMORY
  })

  it('logs and does not throw when dirty search index repair fails during runMigrations', () => {
    runMigrations()

    const db = getDb()
    db.prepare(
      "INSERT INTO threads (id, title, created_at, last_edit_timestamp) VALUES ('t1', 'Hello', 1000, 1000)"
    ).run()
    db.prepare(
      "INSERT INTO settings (key, value) VALUES ('search_index_dirty:t1', '1')"
    ).run()
    db.exec('DROP TABLE thread_search')

    expect(() => runMigrations()).not.toThrow()
    expect(log.error).toHaveBeenCalledWith(
      '[DB] Failed to repair dirty thread search indexes:',
      expect.any(Error)
    )
  })
})
