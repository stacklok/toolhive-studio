import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { createTestDb } from './test-helpers'

let testDb: Database.Database

vi.mock('@sentry/electron/main', () => ({
  startSpan: vi.fn((_opts: unknown, cb: (span: unknown) => unknown) =>
    cb({ setStatus: vi.fn(), setAttribute: vi.fn(), setAttributes: vi.fn() })
  ),
}))

vi.mock('../database', () => ({
  getDb: () => testDb,
  isDbWritable: () => true,
  setDbWritable: vi.fn(),
}))

vi.mock('../encryption', () => ({
  encryptSecret: (plaintext: string) => Buffer.from(plaintext, 'utf-8'),
  decryptSecret: (encrypted: Buffer) => encrypted.toString('utf-8'),
}))

vi.mock('../../logger', () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => ':memory:') },
}))

import { writeSetting, deleteSetting } from '../writers/settings-writer'
import { readSetting } from '../readers/settings-reader'
import {
  writeFeatureFlag,
  deleteFeatureFlag,
} from '../writers/feature-flags-writer'
import { readFeatureFlag } from '../readers/feature-flags-reader'
import {
  writeProvider,
  deleteProvider,
  clearAllProviders,
  writeSelectedModel,
  writeEnabledMcpTools,
  deleteEnabledMcpTools,
  writeEnabledSkill,
  deleteEnabledSkill,
  deleteEnabledSkillsNotIn,
} from '../writers/chat-settings-writer'
import {
  readChatProvider,
  readAllProviders,
  readSelectedModel,
  readEnabledMcpTools,
  readEnabledSkills,
} from '../readers/chat-settings-reader'
import {
  writeThread,
  writeThreadMessages,
  writeThreadMetadata,
  appendMessageToThread,
  repairDirtySearchIndexes,
  deleteThreadFromDb,
  clearAllThreadsFromDb,
  writeActiveThread,
  writeThreadArchived,
} from '../writers/threads-writer'
import { runMigrations } from '../migrator'
import {
  threadExists,
  readThread,
  readThreadSummaries,
  readThreadSummary,
  searchThreads,
  toFtsQuery,
  readActiveThreadId,
  readThreadCount,
} from '../readers/threads-reader'
import {
  writeShutdownServers,
  clearShutdownServersFromDb,
} from '../writers/shutdown-writer'
import { readShutdownServers } from '../readers/shutdown-reader'
import {
  replaceAllMcpAppUiMetadata,
  clearAllMcpAppUiMetadata,
} from '../writers/mcp-app-ui-metadata-writer'
import { readAllMcpAppUiMetadata } from '../readers/mcp-app-ui-metadata-reader'

beforeEach(() => {
  testDb = createTestDb()
})

afterEach(() => {
  testDb.close()
})

describe('settings writer/reader', () => {
  it('writes and reads a setting', () => {
    writeSetting('foo', 'bar')
    expect(readSetting('foo')).toBe('bar')
  })

  it('overwrites an existing setting', () => {
    writeSetting('foo', 'bar')
    writeSetting('foo', 'baz')
    expect(readSetting('foo')).toBe('baz')
  })

  it('returns undefined for a missing setting', () => {
    expect(readSetting('nonexistent')).toBeUndefined()
  })

  it('deletes a setting', () => {
    writeSetting('foo', 'bar')
    deleteSetting('foo')
    expect(readSetting('foo')).toBeUndefined()
  })
})

describe('feature flags writer/reader', () => {
  it('writes and reads a feature flag', () => {
    writeFeatureFlag('test_flag', true)
    expect(readFeatureFlag('test_flag')).toBe(true)
  })

  it('writes a false flag', () => {
    writeFeatureFlag('test_flag', false)
    expect(readFeatureFlag('test_flag')).toBe(false)
  })

  it('returns undefined for a missing flag', () => {
    expect(readFeatureFlag('nonexistent')).toBeUndefined()
  })

  it('deletes a feature flag', () => {
    writeFeatureFlag('test_flag', true)
    deleteFeatureFlag('test_flag')
    expect(readFeatureFlag('test_flag')).toBeUndefined()
  })
})

describe('chat settings writer/reader', () => {
  it('writes and reads a provider with apiKey', () => {
    writeProvider('openai', { apiKey: 'sk-test' })
    const provider = readChatProvider('openai')
    expect(provider).not.toBeNull()
    expect(provider!.apiKey).toBe('sk-test')
  })

  it('writes and reads a provider with endpointURL', () => {
    writeProvider('ollama', { endpointURL: 'http://localhost:11434' })
    const provider = readChatProvider('ollama')
    expect(provider).not.toBeNull()
    expect(provider!.endpointURL).toBe('http://localhost:11434')
  })

  it('returns null for a missing provider', () => {
    expect(readChatProvider('nonexistent')).toBeNull()
  })

  it('reads all providers', () => {
    writeProvider('openai', { apiKey: 'sk-1' })
    writeProvider('ollama', { endpointURL: 'http://localhost' })
    const all = readAllProviders()
    expect(all.size).toBe(2)
    expect(all.has('openai')).toBe(true)
    expect(all.has('ollama')).toBe(true)
  })

  it('deletes a provider', () => {
    writeProvider('openai', { apiKey: 'sk-1' })
    deleteProvider('openai')
    expect(readChatProvider('openai')).toBeNull()
  })

  it('clears all providers', () => {
    writeProvider('openai', { apiKey: 'sk-1' })
    writeProvider('ollama', { endpointURL: 'url' })
    clearAllProviders()
    const all = readAllProviders()
    expect(all.size).toBe(0)
  })

  it('writes and reads selected model', () => {
    writeSelectedModel('openai', 'gpt-4')
    const model = readSelectedModel()
    expect(model.provider).toBe('openai')
    expect(model.model).toBe('gpt-4')
  })

  it('returns empty strings for unset selected model', () => {
    const model = readSelectedModel()
    expect(model.provider).toBe('')
    expect(model.model).toBe('')
  })

  it('writes and reads enabled MCP tools', () => {
    writeEnabledMcpTools('server1', ['tool1', 'tool2'])
    writeEnabledMcpTools('server2', ['tool3'])
    const tools = readEnabledMcpTools()
    expect(tools['server1']).toEqual(['tool1', 'tool2'])
    expect(tools['server2']).toEqual(['tool3'])
  })

  it('deletes enabled MCP tools', () => {
    writeEnabledMcpTools('server1', ['tool1'])
    deleteEnabledMcpTools('server1')
    const tools = readEnabledMcpTools()
    expect(tools['server1']).toBeUndefined()
  })
})

describe('enabled skills writer/reader', () => {
  it('returns an empty list when nothing is enabled', () => {
    expect(readEnabledSkills()).toEqual([])
  })

  it('writes and reads a skill', () => {
    writeEnabledSkill('algorithmic-art')
    expect(readEnabledSkills()).toEqual(['algorithmic-art'])
  })

  it('deduplicates repeated writes for the same name', () => {
    writeEnabledSkill('foo')
    writeEnabledSkill('foo')
    expect(readEnabledSkills()).toEqual(['foo'])
  })

  it('returns the enabled set sorted by name', () => {
    writeEnabledSkill('beta')
    writeEnabledSkill('alpha')
    writeEnabledSkill('gamma')
    expect(readEnabledSkills()).toEqual(['alpha', 'beta', 'gamma'])
  })

  it('deletes a single skill', () => {
    writeEnabledSkill('alpha')
    writeEnabledSkill('beta')
    deleteEnabledSkill('alpha')
    expect(readEnabledSkills()).toEqual(['beta'])
  })

  it('prunes skills whose names are not in the keep-list', () => {
    writeEnabledSkill('alpha')
    writeEnabledSkill('beta')
    writeEnabledSkill('gamma')
    const pruned = deleteEnabledSkillsNotIn(['beta', 'gamma', 'unknown'])
    expect(pruned).toBe(1)
    expect(readEnabledSkills()).toEqual(['beta', 'gamma'])
  })

  it('prunes everything when the keep-list is empty', () => {
    writeEnabledSkill('alpha')
    writeEnabledSkill('beta')
    const pruned = deleteEnabledSkillsNotIn([])
    expect(pruned).toBe(2)
    expect(readEnabledSkills()).toEqual([])
  })
})

describe('threads writer/reader', () => {
  const sampleThread = {
    id: 'thread-1',
    title: 'Test Thread',
    createdAt: 1000,
    lastEditTimestamp: 2000,
    messages: [
      {
        id: 'msg-1',
        role: 'user' as const,
        parts: [{ type: 'text' as const, text: 'Hello' }],
      },
      {
        id: 'msg-2',
        role: 'assistant' as const,
        parts: [{ type: 'text' as const, text: 'Hi there' }],
      },
    ],
  }

  it('writes and reads a thread with messages', () => {
    writeThread(sampleThread)
    const thread = readThread('thread-1')
    expect(thread).not.toBeNull()
    expect(thread!.id).toBe('thread-1')
    expect(thread!.title).toBe('Test Thread')
    expect(thread!.messages).toHaveLength(2)
    expect(thread!.messages[0]!.role).toBe('user')
  })

  it('returns null for a missing thread', () => {
    expect(readThread('nonexistent')).toBeNull()
  })

  it('reads thread summaries ordered by last_edit_timestamp DESC', () => {
    writeThread({ ...sampleThread, id: 'old', lastEditTimestamp: 1000 })
    writeThread({ ...sampleThread, id: 'new', lastEditTimestamp: 3000 })
    const { threads, nextCursor } = readThreadSummaries()
    expect(threads.map((t) => t.id)).toEqual(['new', 'old'])
    expect(nextCursor).toBeNull()
  })

  it('reads thread summaries without messages', () => {
    writeThread({ ...sampleThread, starred: true })
    expect(readThreadSummaries().threads).toEqual([
      {
        id: 'thread-1',
        title: 'Test Thread',
        starred: true,
        createdAt: 1000,
        lastEditTimestamp: 2000,
        archivedAt: null,
      },
    ])
    expect(readThreadSummary('thread-1')?.title).toBe('Test Thread')
    expect(readThreadSummary('missing')).toBeNull()
  })

  it('pages summaries with a keyset cursor, breaking timestamp ties by id', () => {
    for (const [id, ts] of [
      ['a', 1000],
      ['b', 2000],
      ['c', 2000],
      ['d', 3000],
      ['e', 4000],
    ] as const) {
      writeThread({ ...sampleThread, id, lastEditTimestamp: ts })
    }

    const first = readThreadSummaries({ limit: 2 })
    expect(first.threads.map((t) => t.id)).toEqual(['e', 'd'])
    expect(first.nextCursor).toEqual({ ts: 3000, id: 'd' })

    const second = readThreadSummaries({ limit: 2, cursor: first.nextCursor })
    expect(second.threads.map((t) => t.id)).toEqual(['c', 'b'])

    const third = readThreadSummaries({ limit: 2, cursor: second.nextCursor })
    expect(third.threads.map((t) => t.id)).toEqual(['a'])
    expect(third.nextCursor).toBeNull()
  })

  it('filters summaries by starred', () => {
    writeThread({ ...sampleThread, id: 'fav', starred: true })
    writeThread({ ...sampleThread, id: 'plain' })
    expect(
      readThreadSummaries({ starred: true }).threads.map((t) => t.id)
    ).toEqual(['fav'])
    expect(
      readThreadSummaries({ starred: false }).threads.map((t) => t.id)
    ).toEqual(['plain'])
  })

  it('separates archived threads and orders them by archived_at', () => {
    writeThread({ ...sampleThread, id: 'live', lastEditTimestamp: 1000 })
    writeThread({ ...sampleThread, id: 'arch-old', lastEditTimestamp: 9000 })
    writeThread({ ...sampleThread, id: 'arch-new', lastEditTimestamp: 1 })
    writeThreadArchived('arch-old', 100)
    writeThreadArchived('arch-new', 200)

    expect(readThreadSummaries().threads.map((t) => t.id)).toEqual(['live'])
    const archived = readThreadSummaries({ archived: true, limit: 1 })
    expect(archived.threads.map((t) => t.id)).toEqual(['arch-new'])
    expect(archived.nextCursor).toEqual({ ts: 200, id: 'arch-new' })
  })

  it('archives without touching last_edit_timestamp and survives rewrites', () => {
    writeThread(sampleThread)
    expect(writeThreadArchived('thread-1', 5000)).toBe(true)
    expect(writeThreadArchived('missing', 5000)).toBe(false)

    // A message-only rewrite (no archivedAt on the input) must not unarchive.
    writeThread({ ...sampleThread, lastEditTimestamp: 6000 })
    const thread = readThread('thread-1')
    expect(thread!.archivedAt).toBe(5000)

    writeThreadArchived('thread-1', null)
    const summary = readThreadSummary('thread-1')
    expect(summary!.archivedAt).toBeNull()
    expect(summary!.lastEditTimestamp).toBe(6000)
  })

  describe('search', () => {
    const withText = (id: string, title: string, text: string, ts = 1000) => ({
      ...sampleThread,
      id,
      title,
      lastEditTimestamp: ts,
      messages: [
        {
          id: `${id}-m1`,
          role: 'user' as const,
          parts: [{ type: 'text' as const, text }],
        },
        {
          id: `${id}-m2`,
          role: 'assistant' as const,
          parts: [
            {
              type: 'dynamic-tool' as const,
              toolName: 'search',
              toolCallId: 'c1',
              state: 'output-available' as const,
              input: {},
              output: { note: 'kubernetes appears only in tool output' },
            },
          ],
        },
      ],
    })

    it('builds quoted prefix queries and ignores punctuation-only input', () => {
      expect(toFtsQuery('oauth flow')).toBe('"oauth"* "flow"*')
      expect(toFtsQuery('say "hi"')).toBe('"say"* """hi"""*')
      expect(toFtsQuery('NEAR(a b) -x')).toBe('"NEAR(a"* "b)"* "-x"*')
      expect(toFtsQuery('  ---  ')).toBeNull()
    })

    it('matches message text by prefix and returns a highlighted snippet', () => {
      writeThread(withText('t1', 'Auth', 'we debugged the callback url'))
      const [hit] = searchThreads('callb')
      expect(hit!.id).toBe('t1')
      expect(hit!.snippet).toContain('\u0002callback\u0003')
    })

    it('ranks title matches above body matches and nulls title-only snippets', () => {
      writeThread(withText('body', 'Something else', 'notes about postgres'))
      writeThread(withText('title', 'Postgres migration', 'unrelated words'))
      const results = searchThreads('postgres')
      expect(results.map((r) => r.id)).toEqual(['title', 'body'])
      expect(results[0]!.snippet).toBeNull()
    })

    it('does not index tool output', () => {
      writeThread(withText('t1', 'Infra', 'hello'))
      expect(searchThreads('kubernetes')).toEqual([])
    })

    it('includes archived threads, flagged with archivedAt', () => {
      writeThread(withText('t1', 'Old chat', 'archived content'))
      writeThreadArchived('t1', 42)
      expect(searchThreads('archived')[0]).toMatchObject({
        id: 't1',
        archivedAt: 42,
      })
    })

    it('reindexes on rewrite and drops deleted threads', () => {
      writeThread(withText('t1', 'First', 'alpha'))
      writeThread(withText('t1', 'First', 'bravo'))
      expect(searchThreads('alpha')).toEqual([])
      expect(searchThreads('bravo')).toHaveLength(1)
      deleteThreadFromDb('t1')
      expect(searchThreads('bravo')).toEqual([])
    })

    it('skips the reindex when the indexed text did not change', () => {
      // Every FTS delete+insert writes new segment rows; a skipped reindex
      // leaves the index storage untouched.
      const segments = () =>
        testDb.prepare('SELECT count(*) AS n FROM thread_search_data').get()
      writeThread(withText('t1', 'First', 'alpha'))
      const before = segments()
      writeThread({
        ...withText('t1', 'First', 'alpha'),
        lastEditTimestamp: 2000,
      })
      expect(segments()).toEqual(before)

      writeThread(withText('t1', 'First', 'bravo'))
      expect(segments()).not.toEqual(before)
      expect(searchThreads('bravo')).toHaveLength(1)
    })

    it('keeps one index row per thread, keyed by a stable rowid', () => {
      const indexRows = () =>
        testDb
          .prepare(
            `SELECT i.thread_id, i.rowid AS idRowid, s.rowid AS ftsRowid
             FROM thread_search_ids i JOIN thread_search s ON s.rowid = i.rowid`
          )
          .all() as { thread_id: string; idRowid: number; ftsRowid: number }[]
      writeThread(withText('t1', 'First', 'alpha'))
      writeThread(withText('t2', 'Second', 'charlie'))
      const before = indexRows()
      writeThread(withText('t1', 'First', 'bravo'))
      expect(indexRows()).toEqual(before)
      expect(
        testDb.prepare('SELECT count(*) AS n FROM thread_search').get()
      ).toEqual({ n: 2 })

      deleteThreadFromDb('t1')
      expect(indexRows()).toEqual([before.find((r) => r.thread_id === 't2')])
      clearAllThreadsFromDb()
      expect(indexRows()).toEqual([])
    })

    it('treats FTS syntax in user input as plain text', () => {
      writeThread(withText('t1', 'Chat', 'plain text'))
      expect(() => searchThreads('title: OR AND "')).not.toThrow()
    })
  })

  it('deletes a thread and its messages', () => {
    writeThread(sampleThread)
    deleteThreadFromDb('thread-1')
    expect(readThread('thread-1')).toBeNull()
    expect(readThreadCount()).toBe(0)
  })

  it('clears all threads', () => {
    writeThread(sampleThread)
    writeThread({ ...sampleThread, id: 'thread-2' })
    clearAllThreadsFromDb()
    expect(readThreadSummaries().threads).toHaveLength(0)
  })

  it('writes and reads active thread', () => {
    writeThread(sampleThread)
    writeActiveThread('thread-1')
    expect(readActiveThreadId()).toBe('thread-1')
  })

  it('clears active thread', () => {
    writeThread(sampleThread)
    writeActiveThread('thread-1')
    writeActiveThread(undefined)
    expect(readActiveThreadId()).toBeUndefined()
  })

  it('counts threads', () => {
    expect(readThreadCount()).toBe(0)
    writeThread(sampleThread)
    expect(readThreadCount()).toBe(1)
  })

  it('updates thread by overwriting', () => {
    writeThread(sampleThread)
    const updated = {
      ...sampleThread,
      title: 'Updated Title',
      lastEditTimestamp: 5000,
    }
    writeThread(updated)
    const thread = readThread('thread-1')
    expect(thread!.title).toBe('Updated Title')
    expect(thread!.lastEditTimestamp).toBe(5000)
  })

  it('writes and reads titleEditedByUser: true', () => {
    writeThread({ ...sampleThread, titleEditedByUser: true })
    const thread = readThread('thread-1')
    expect(thread!.titleEditedByUser).toBe(true)
  })

  it('defaults titleEditedByUser to false when not set', () => {
    writeThread(sampleThread)
    const thread = readThread('thread-1')
    expect(thread!.titleEditedByUser).toBe(false)
  })

  it('writes and reads starred: true', () => {
    writeThread({ ...sampleThread, starred: true })
    const thread = readThread('thread-1')
    expect(thread!.starred).toBe(true)
  })

  it('defaults starred to false when not set', () => {
    writeThread(sampleThread)
    const thread = readThread('thread-1')
    expect(thread!.starred).toBe(false)
  })

  it('preserves starred and titleEditedByUser through an overwrite', () => {
    writeThread({ ...sampleThread, starred: true, titleEditedByUser: true })
    // Overwrite with updated title but keep flags
    writeThread({
      ...sampleThread,
      title: 'New title',
      lastEditTimestamp: 9000,
      starred: true,
      titleEditedByUser: true,
    })
    const thread = readThread('thread-1')
    expect(thread!.title).toBe('New title')
    expect(thread!.starred).toBe(true)
    expect(thread!.titleEditedByUser).toBe(true)
  })
})

describe('shutdown writer/reader', () => {
  it('writes and reads shutdown servers', () => {
    const servers = [
      { name: 'server1', status: 'running' },
      { name: 'server2', status: 'running' },
    ]
    writeShutdownServers(servers as never[])
    const result = readShutdownServers()
    expect(result).toHaveLength(2)
    expect(result[0]!.name).toBe('server1')
    expect(result[1]!.name).toBe('server2')
  })

  it('returns empty array when no servers are stored', () => {
    expect(readShutdownServers()).toHaveLength(0)
  })

  it('clears shutdown servers', () => {
    const servers = [{ name: 'server1', status: 'running' }]
    writeShutdownServers(servers as never[])
    clearShutdownServersFromDb()
    expect(readShutdownServers()).toHaveLength(0)
  })

  it('replaces all servers on write', () => {
    writeShutdownServers([{ name: 's1', status: 'running' }] as never[])
    writeShutdownServers([
      { name: 's2', status: 'running' },
      { name: 's3', status: 'stopped' },
    ] as never[])
    const result = readShutdownServers()
    expect(result).toHaveLength(2)
    expect(result[0]!.name).toBe('s2')
  })
})

describe('mcp app ui metadata writer/reader', () => {
  it('returns an empty object when the table is empty', () => {
    expect(readAllMcpAppUiMetadata()).toEqual({})
  })

  it('round-trips a map of tool UI metadata entries', () => {
    replaceAllMcpAppUiMetadata({
      server1_toolA: {
        serverName: 'server1',
        resourceUri: 'ui://server1/toolA',
      },
      server2_toolB: {
        serverName: 'server2',
        resourceUri: 'ui://server2/toolB',
      },
    })
    const result = readAllMcpAppUiMetadata()
    expect(result).toEqual({
      server1_toolA: {
        serverName: 'server1',
        resourceUri: 'ui://server1/toolA',
      },
      server2_toolB: {
        serverName: 'server2',
        resourceUri: 'ui://server2/toolB',
      },
    })
  })

  it('replaces existing entries on each write (no accumulation)', () => {
    replaceAllMcpAppUiMetadata({
      server1_toolA: {
        serverName: 'server1',
        resourceUri: 'ui://server1/toolA',
      },
      server1_toolB: {
        serverName: 'server1',
        resourceUri: 'ui://server1/toolB',
      },
    })
    replaceAllMcpAppUiMetadata({
      server1_toolA: {
        serverName: 'server1',
        resourceUri: 'ui://server1/toolA-v2',
      },
    })
    const result = readAllMcpAppUiMetadata()
    expect(Object.keys(result)).toEqual(['server1_toolA'])
    expect(result['server1_toolA']!.resourceUri).toBe('ui://server1/toolA-v2')
  })

  it('clears the table when replace is called with an empty map', () => {
    replaceAllMcpAppUiMetadata({
      server1_toolA: {
        serverName: 'server1',
        resourceUri: 'ui://server1/toolA',
      },
    })
    replaceAllMcpAppUiMetadata({})
    expect(readAllMcpAppUiMetadata()).toEqual({})
  })

  it('clearAllMcpAppUiMetadata removes every entry', () => {
    replaceAllMcpAppUiMetadata({
      server1_toolA: {
        serverName: 'server1',
        resourceUri: 'ui://server1/toolA',
      },
      server2_toolB: {
        serverName: 'server2',
        resourceUri: 'ui://server2/toolB',
      },
    })
    clearAllMcpAppUiMetadata()
    expect(readAllMcpAppUiMetadata()).toEqual({})
  })

  it('skips DELETE and INSERT when metadata entries are unchanged', () => {
    const entries = {
      server1_toolA: {
        serverName: 'server1',
        resourceUri: 'ui://server1/toolA',
      },
    }
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    try {
      replaceAllMcpAppUiMetadata(entries)
      const firstUpdatedAt = (
        testDb
          .prepare(
            'SELECT updated_at FROM mcp_app_ui_metadata WHERE tool_name = ?'
          )
          .get('server1_toolA') as { updated_at: number }
      ).updated_at

      nowSpy.mockReturnValue(20_000)
      const prepareSpy = vi.spyOn(testDb, 'prepare')
      replaceAllMcpAppUiMetadata(entries)

      const preparedSql = prepareSpy.mock.calls.map(([sql]) => String(sql))
      expect(preparedSql.some((sql) => /DELETE|INSERT/i.test(sql))).toBe(false)
      prepareSpy.mockRestore()

      const secondUpdatedAt = (
        testDb
          .prepare(
            'SELECT updated_at FROM mcp_app_ui_metadata WHERE tool_name = ?'
          )
          .get('server1_toolA') as { updated_at: number }
      ).updated_at
      expect(secondUpdatedAt).toBe(firstUpdatedAt)
    } finally {
      nowSpy.mockRestore()
    }
  })
})

describe('incremental thread writers and existence check', () => {
  it('threadExists checks existence without reading messages', () => {
    expect(threadExists('missing')).toBe(false)
    writeThread({
      id: 't1',
      title: 'Initial',
      messages: [],
      createdAt: 100,
      lastEditTimestamp: 100,
    })
    expect(threadExists('t1')).toBe(true)
  })

  it('writeThread updates in place without nulling active_thread via FK cascade', () => {
    writeThread({
      id: 't1',
      title: 'Initial',
      messages: [],
      createdAt: 100,
      lastEditTimestamp: 100,
    })
    writeActiveThread('t1')
    expect(readActiveThreadId()).toBe('t1')

    writeThread({
      id: 't1',
      title: 'Updated',
      messages: [],
      createdAt: 100,
      lastEditTimestamp: 200,
    })
    expect(readActiveThreadId()).toBe('t1')
  })

  it('writeThreadMessages updates tail incrementally and supports deferred FTS indexing', () => {
    writeThread({
      id: 't1',
      title: 'Chat',
      messages: [
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
      ],
      createdAt: 100,
      lastEditTimestamp: 100,
    })

    const getRowId = (id: string) =>
      (
        testDb
          .prepare(
            'SELECT rowid FROM thread_messages WHERE thread_id = ? AND id = ?'
          )
          .get('t1', id) as { rowid: number } | undefined
      )?.rowid

    const initialUserRowId = getRowId('u1')
    expect(initialUserRowId).toBeTypeOf('number')

    // Insert a higher-rowid sentinel in another thread so SQLite cannot reuse
    // u1's rowid if writeThreadMessages regresses to DELETE + INSERT.
    writeThread({
      id: 't-sentinel',
      title: 'Sentinel',
      messages: [
        { id: 's1', role: 'user', parts: [{ type: 'text', text: 'sentinel' }] },
      ],
      createdAt: 101,
      lastEditTimestamp: 101,
    })

    // Append streaming assistant message with deferred search index
    expect(
      writeThreadMessages(
        't1',
        [
          { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
          {
            id: 'a1',
            role: 'assistant',
            parts: [{ type: 'text', text: 'streaming token' }],
          },
        ],
        { skipSearchIndex: true, streamingTailOnly: true }
      )
    ).toBe(true)

    // Untouched historical row keeps its rowid (proves O(1) tail append, no rewrite)
    expect(getRowId('u1')).toBe(initialUserRowId)
    const appendedAssistantRowId = getRowId('a1')
    expect(appendedAssistantRowId).toBeTypeOf('number')
    expect(searchThreads('streaming')).toEqual([])

    // Bump max(rowid) above a1 as well so a tail DELETE + INSERT would get a new rowid
    writeThreadMessages('t-sentinel', [
      { id: 's1', role: 'user', parts: [{ type: 'text', text: 'sentinel' }] },
      { id: 's2', role: 'user', parts: [{ type: 'text', text: 'sentinel 2' }] },
    ])

    // Update streaming assistant tail in place and finalize search index
    expect(
      writeThreadMessages(
        't1',
        [
          { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
          {
            id: 'a1',
            role: 'assistant',
            parts: [{ type: 'text', text: 'streaming complete answer' }],
          },
        ],
        { skipSearchIndex: false, streamingTailOnly: true }
      )
    ).toBe(true)

    // Both historical and in-place updated tail rows preserve their rowids
    expect(getRowId('u1')).toBe(initialUserRowId)
    expect(getRowId('a1')).toBe(appendedAssistantRowId)

    const loaded = readThread('t1')
    expect(loaded?.messages).toHaveLength(2)
    expect(loaded?.messages[1]?.parts).toEqual([
      { type: 'text', text: 'streaming complete answer' },
    ])
    expect(searchThreads('complete').map((r) => r.id)).toEqual(['t1'])
    expect(writeThreadMessages('nonexistent', [])).toBe(false)
  })

  it('writeThreadMetadata updates columns and FTS title without rewriting messages', () => {
    writeThread({
      id: 't1',
      title: 'Old Title',
      messages: [
        {
          id: 'u1',
          role: 'user',
          parts: [{ type: 'text', text: 'important body keyword' }],
        },
      ],
      createdAt: 100,
      lastEditTimestamp: 100,
    })

    expect(
      writeThreadMetadata('t1', {
        title: 'Renamed Title',
        starred: true,
        titleEditedByUser: true,
      })
    ).toBe(true)

    const loaded = readThread('t1')
    expect(loaded?.title).toBe('Renamed Title')
    expect(loaded?.starred).toBe(true)
    expect(loaded?.titleEditedByUser).toBe(true)
    expect(loaded?.messages).toHaveLength(1)
    expect(searchThreads('Renamed').map((r) => r.id)).toEqual(['t1'])
    expect(searchThreads('important').map((r) => r.id)).toEqual(['t1'])
    expect(writeThreadMetadata('missing', { starred: true })).toBe(false)
  })

  it('appendMessageToThread appends a single message and updates FTS', () => {
    writeThread({
      id: 't1',
      title: 'Append Test',
      messages: [
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'first' }] },
      ],
      createdAt: 100,
      lastEditTimestamp: 100,
    })

    expect(
      appendMessageToThread('t1', {
        id: 'a1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'second appended response' }],
      })
    ).toBe(true)

    const loaded = readThread('t1')
    expect(loaded?.messages.map((m) => m.id)).toEqual(['u1', 'a1'])
    expect(searchThreads('appended').map((r) => r.id)).toEqual(['t1'])
    expect(
      appendMessageToThread('missing', {
        id: 'x',
        role: 'user',
        parts: [],
      })
    ).toBe(false)
  })

  it('persists durable dirty-FTS marker on skipped-index writes and repairs on startup', () => {
    writeThread({
      id: 't1',
      title: 'Crash Recovery',
      messages: [
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'initial' }] },
      ],
      createdAt: 100,
      lastEditTimestamp: 100,
    })

    // Intermediate streaming flush skips FTS5 and records durable dirty marker
    writeThreadMessages(
      't1',
      [
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'initial' }] },
        {
          id: 'a1',
          role: 'assistant',
          parts: [{ type: 'text', text: 'unfinalized crash token' }],
        },
      ],
      { skipSearchIndex: true, streamingTailOnly: true }
    )

    expect(readSetting('search_index_dirty:t1')).toBe('1')
    expect(searchThreads('unfinalized')).toEqual([])

    // Also add an orphaned dirty marker for a missing thread
    writeSetting('search_index_dirty:deleted-thread', '1')

    // Simulate app restart repairing dirty FTS indexes
    expect(repairDirtySearchIndexes()).toBe(1)

    expect(readSetting('search_index_dirty:t1')).toBeUndefined()
    expect(readSetting('search_index_dirty:deleted-thread')).toBeUndefined()
    expect(searchThreads('unfinalized').map((r) => r.id)).toEqual(['t1'])
    expect(repairDirtySearchIndexes()).toBe(0)
  })

  it('runMigrations repairs dirty FTS search indexes on startup', () => {
    // Use a fresh unmigrated DB so runMigrations applies the schema and then
    // runs again on a simulated restart after a skipped-index streaming write.
    testDb.close()
    testDb = new Database(':memory:')
    testDb.pragma('foreign_keys = ON')

    runMigrations()
    writeThread({
      id: 't-crash',
      title: 'Restart Test',
      messages: [
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'before' }] },
      ],
      createdAt: 100,
      lastEditTimestamp: 100,
    })
    writeThreadMessages(
      't-crash',
      [
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'before' }] },
        {
          id: 'a1',
          role: 'assistant',
          parts: [{ type: 'text', text: 'survived crash token' }],
        },
      ],
      { skipSearchIndex: true, streamingTailOnly: true }
    )
    expect(searchThreads('survived')).toEqual([])

    runMigrations()

    expect(readSetting('search_index_dirty:t-crash')).toBeUndefined()
    expect(searchThreads('survived').map((r) => r.id)).toEqual(['t-crash'])
  })

  it('clears durable dirty-FTS marker on delete and clearAllThreadsFromDb', () => {
    writeThread({
      id: 't1',
      title: 'Delete Dirty',
      messages: [],
      createdAt: 100,
      lastEditTimestamp: 100,
    })
    writeThread({
      id: 't2',
      title: 'Clear Dirty',
      messages: [],
      createdAt: 100,
      lastEditTimestamp: 100,
    })

    writeThreadMessages(
      't1',
      [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'alpha' }] }],
      { skipSearchIndex: true, streamingTailOnly: true }
    )
    writeThreadMessages(
      't2',
      [{ id: 'u2', role: 'user', parts: [{ type: 'text', text: 'beta' }] }],
      { skipSearchIndex: true, streamingTailOnly: true }
    )

    expect(readSetting('search_index_dirty:t1')).toBe('1')
    deleteThreadFromDb('t1')
    expect(readSetting('search_index_dirty:t1')).toBeUndefined()

    expect(readSetting('search_index_dirty:t2')).toBe('1')
    clearAllThreadsFromDb()
    expect(readSetting('search_index_dirty:t2')).toBeUndefined()
  })

  it('writeThreadMessages handles empty-thread append, single-message update, and structural fallback', () => {
    writeThread({
      id: 't1',
      title: 'Structural',
      messages: [],
      createdAt: 100,
      lastEditTimestamp: 100,
    })

    // Append first message to empty thread (streamingTailOnly fast path)
    writeThreadMessages(
      't1',
      [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'first' }] }],
      { streamingTailOnly: true }
    )
    expect(readThread('t1')?.messages.map((m) => m.id)).toEqual(['u1'])

    // Single-message tail update in place
    writeThreadMessages(
      't1',
      [
        {
          id: 'u1',
          role: 'user',
          parts: [{ type: 'text', text: 'first edited' }],
        },
      ],
      { streamingTailOnly: true }
    )
    expect(readThread('t1')?.messages[0]?.parts).toEqual([
      { type: 'text', text: 'first edited' },
    ])

    // Populate [u1, hollow, u2] then simulate hollow-assistant healing -> [u1, u2, a1]
    writeThreadMessages('t1', [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'one' }] },
      { id: 'hollow', role: 'assistant', parts: [] },
      { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'two' }] },
    ])
    writeThreadMessages(
      't1',
      [
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'one' }] },
        { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'two' }] },
        {
          id: 'a1',
          role: 'assistant',
          parts: [{ type: 'text', text: 'healed reply' }],
        },
      ],
      { streamingTailOnly: true }
    )
    expect(readThread('t1')?.messages.map((m) => m.id)).toEqual([
      'u1',
      'u2',
      'a1',
    ])

    // Truncation fallback when messages shrink
    writeThreadMessages(
      't1',
      [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'one' }] }],
      { streamingTailOnly: true }
    )
    expect(readThread('t1')?.messages.map((m) => m.id)).toEqual(['u1'])
  })

  it('writeThreadMetadata updates per-thread settings and handles missing FTS row', () => {
    writeThread({
      id: 't1',
      title: 'Settings Thread',
      messages: [
        {
          id: 'u1',
          role: 'user',
          parts: [{ type: 'text', text: 'searchable' }],
        },
      ],
      createdAt: 100,
      lastEditTimestamp: 100,
    })

    // Remove search row to exercise fallback reindex in writeThreadMetadata & appendMessageToThread
    testDb.prepare('DELETE FROM thread_search').run()
    testDb.prepare('DELETE FROM thread_search_ids').run()

    expect(
      writeThreadMetadata('t1', {
        title: 'Freshly Indexed Title',
        archivedAt: 555,
        agentId: 'agent-1',
        selectedProvider: 'openai',
        selectedModel: 'gpt-5',
        enabledMcpTools: { fetch: ['fetch'] },
        enabledSkills: ['skill-a'],
      })
    ).toBe(true)

    const loaded = readThread('t1')
    expect(loaded?.archivedAt).toBe(555)
    expect(loaded?.agentId).toBe('agent-1')
    expect(loaded?.selectedProvider).toBe('openai')
    expect(loaded?.selectedModel).toBe('gpt-5')
    expect(loaded?.enabledMcpTools).toEqual({ fetch: ['fetch'] })
    expect(loaded?.enabledSkills).toEqual(['skill-a'])
    expect(searchThreads('Freshly').map((r) => r.id)).toEqual(['t1'])

    // Clear per-thread overrides back to null and test appendMessageToThread without FTS row
    testDb.prepare('DELETE FROM thread_search').run()
    testDb.prepare('DELETE FROM thread_search_ids').run()
    writeThreadMetadata('t1', {
      enabledMcpTools: null,
      enabledSkills: null,
    })
    appendMessageToThread('t1', {
      id: 'a2',
      role: 'assistant',
      parts: [{ type: 'text', text: 'rebuilt index text' }],
    })
    expect(searchThreads('rebuilt').map((r) => r.id)).toEqual(['t1'])
  })
})
