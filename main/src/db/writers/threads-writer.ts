import type Database from 'better-sqlite3'
import { getDb, isDbWritable } from '../database'
import { withDbSpan } from '../telemetry'
import {
  readSelectedModel,
  readEnabledMcpTools,
  readEnabledSkills,
} from '../readers/chat-settings-reader'
import type { ChatSettingsThread } from '../../chat/threads-storage'
import type { ThreadMessage, ThreadUpdates } from '../../chat/threads/types'
import { extractSearchText } from '../thread-search-text'

export interface WriteThreadMessagesOptions {
  /** Skip full-thread FTS5 re-tokenization during intermediate streaming snapshots. */
  skipSearchIndex?: boolean
  /**
   * Fast path for streaming snapshots where historical messages are immutable
   * and only the tail message changes (or is appended).
   */
  streamingTailOnly?: boolean
}

interface ExistingThreadColumns {
  agent_id: string | null
  selected_provider: string | null
  selected_model: string | null
  enabled_mcp_tools: string | null
  enabled_skills: string | null
  archived_at: number | null
}

export function writeThread(thread: ChatSettingsThread): void {
  if (!isDbWritable()) return
  withDbSpan(
    'DB write thread',
    'db.write',
    {
      'db.thread_id': thread.id,
      'db.message_count': thread.messages.length,
    },
    () => {
      const db = getDb()
      db.transaction(() => {
        // Preserve existing per-thread columns when the caller didn't provide
        // them (e.g. message-only updates). If the thread is brand new,
        // previous will be undefined.
        const previous = db
          .prepare(
            `SELECT agent_id, selected_provider, selected_model,
                    enabled_mcp_tools, enabled_skills, archived_at
             FROM threads WHERE id = ?`
          )
          .get(thread.id) as ExistingThreadColumns | undefined

        // For brand-new rows where the caller didn't supply per-thread
        // settings, snapshot the current globals so the thread inherits the
        // last-used selection and stays isolated when globals later change.
        // For existing rows we just preserve what's already there.
        const isNewRow = !previous
        const globalSnapshot = isNewRow
          ? {
              selectedModel: readSelectedModel(),
              enabledMcpTools: readEnabledMcpTools(),
              enabledSkills: readEnabledSkills(),
            }
          : null

        const nextAgentId =
          thread.agentId !== undefined
            ? thread.agentId
            : (previous?.agent_id ?? null)

        const nextSelectedProvider =
          thread.selectedProvider !== undefined
            ? thread.selectedProvider
            : previous
              ? (previous.selected_provider ?? null)
              : globalSnapshot!.selectedModel.provider || null

        const nextSelectedModel =
          thread.selectedModel !== undefined
            ? thread.selectedModel
            : previous
              ? (previous.selected_model ?? null)
              : globalSnapshot!.selectedModel.model || null

        const nextEnabledMcpTools =
          thread.enabledMcpTools !== undefined
            ? thread.enabledMcpTools === null
              ? null
              : JSON.stringify(thread.enabledMcpTools)
            : previous
              ? (previous.enabled_mcp_tools ?? null)
              : JSON.stringify(globalSnapshot!.enabledMcpTools)

        const nextEnabledSkills =
          thread.enabledSkills !== undefined
            ? thread.enabledSkills === null
              ? null
              : JSON.stringify(thread.enabledSkills)
            : previous
              ? (previous.enabled_skills ?? null)
              : JSON.stringify(globalSnapshot!.enabledSkills)

        // INSERT OR REPLACE rewrites the whole row, so archived_at must be
        // carried over explicitly or every message write would unarchive.
        const nextArchivedAt =
          thread.archivedAt !== undefined
            ? thread.archivedAt
            : (previous?.archived_at ?? null)

        db.prepare(
          `INSERT INTO threads (
             id, title, created_at, last_edit_timestamp,
             title_edited_by_user, starred, agent_id,
             selected_provider, selected_model,
             enabled_mcp_tools, enabled_skills, archived_at
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             title = excluded.title,
             created_at = excluded.created_at,
             last_edit_timestamp = excluded.last_edit_timestamp,
             title_edited_by_user = excluded.title_edited_by_user,
             starred = excluded.starred,
             agent_id = excluded.agent_id,
             selected_provider = excluded.selected_provider,
             selected_model = excluded.selected_model,
             enabled_mcp_tools = excluded.enabled_mcp_tools,
             enabled_skills = excluded.enabled_skills,
             archived_at = excluded.archived_at`
        ).run(
          thread.id,
          thread.title ?? null,
          thread.createdAt,
          thread.lastEditTimestamp,
          thread.titleEditedByUser ? 1 : 0,
          thread.starred ? 1 : 0,
          nextAgentId,
          nextSelectedProvider,
          nextSelectedModel,
          nextEnabledMcpTools,
          nextEnabledSkills,
          nextArchivedAt
        )

        db.prepare('DELETE FROM thread_messages WHERE thread_id = ?').run(
          thread.id
        )

        const insert = db.prepare(
          `INSERT INTO thread_messages (id, thread_id, role, parts, metadata, position)
         VALUES (?, ?, ?, ?, ?, ?)`
        )

        for (let i = 0; i < thread.messages.length; i++) {
          const msg = thread.messages[i]!
          const { id, role, parts, ...rest } = msg
          insert.run(
            id,
            thread.id,
            role,
            JSON.stringify(parts),
            JSON.stringify(rest),
            i
          )
        }

        // Keep the search index in the same transaction as the messages.
        reindexThread(
          db,
          thread.id,
          thread.title ?? '',
          extractSearchText(thread.messages.map((m) => m.parts))
        )
        clearSearchIndexDirty(db, thread.id)
      })()
    }
  )
}

function serializeMessage(msg: ThreadMessage): {
  id: string
  role: string
  parts: string
  metadata: string
} {
  const { id, role, parts, ...rest } = msg
  return {
    id,
    role,
    parts: JSON.stringify(parts),
    metadata: JSON.stringify(rest),
  }
}

/**
 * Updates only the messages of an existing thread without hydrating or
 * re-parsing existing JSON rows. Returns false when the thread doesn't exist.
 */
export function writeThreadMessages(
  threadId: string,
  messages: ThreadMessage[],
  options: WriteThreadMessagesOptions = {}
): boolean {
  if (!isDbWritable()) return true
  return withDbSpan(
    'DB write thread messages',
    'db.write',
    {
      'db.thread_id': threadId,
      'db.message_count': messages.length,
    },
    () => {
      const db = getDb()
      return db.transaction(() => {
        const updated = db
          .prepare('UPDATE threads SET last_edit_timestamp = ? WHERE id = ?')
          .run(Date.now(), threadId)
        if (updated.changes === 0) return false

        if (options.streamingTailOnly) {
          // Bounded O(log N) lookup on the (thread_id, position) primary key:
          // only fall back to scanning all message IDs on structural changes.
          const tailRows = db
            .prepare(
              'SELECT id, position FROM thread_messages WHERE thread_id = ? ORDER BY position DESC LIMIT 2'
            )
            .all(threadId) as Array<{ id: string; position: number }>

          const tailIdx = messages.length - 1
          const latestRow = tailRows[0]
          const prevRow = tailRows[1]

          const isTailUpdate =
            messages.length > 0 &&
            latestRow?.position === tailIdx &&
            latestRow.id === messages[tailIdx]!.id &&
            (messages.length === 1 ||
              (prevRow?.position === tailIdx - 1 &&
                prevRow.id === messages[tailIdx - 1]!.id))

          const isTailAppend =
            messages.length > 0 &&
            ((messages.length === 1 && !latestRow) ||
              (messages.length > 1 &&
                latestRow?.position === tailIdx - 1 &&
                latestRow.id === messages[tailIdx - 1]!.id))

          if (isTailUpdate) {
            // Common mid-stream case: only the tail message content changed.
            const serialized = serializeMessage(messages[tailIdx]!)
            db.prepare(
              `UPDATE thread_messages
               SET role = ?, parts = ?, metadata = ?
               WHERE thread_id = ? AND position = ?`
            ).run(
              serialized.role,
              serialized.parts,
              serialized.metadata,
              threadId,
              tailIdx
            )
          } else if (isTailAppend) {
            // Common first-chunk case: a single tail message was appended.
            const serialized = serializeMessage(messages[tailIdx]!)
            db.prepare(
              `INSERT INTO thread_messages (id, thread_id, role, parts, metadata, position)
               VALUES (?, ?, ?, ?, ?, ?)`
            ).run(
              serialized.id,
              threadId,
              serialized.role,
              serialized.parts,
              serialized.metadata,
              tailIdx
            )
          } else {
            // Structural change (e.g. hollow-assistant healing or truncation):
            // fall back to full prefix diff and replace from first divergence.
            const existing = db
              .prepare(
                'SELECT id, position FROM thread_messages WHERE thread_id = ? ORDER BY position'
              )
              .all(threadId) as Array<{ id: string; position: number }>

            let prefixLen = 0
            const minLen = Math.min(existing.length, messages.length)
            while (
              prefixLen < minLen &&
              existing[prefixLen]!.id === messages[prefixLen]!.id &&
              existing[prefixLen]!.position === prefixLen
            ) {
              prefixLen++
            }

            const startIdx =
              prefixLen > 0 && prefixLen === messages.length
                ? prefixLen - 1
                : prefixLen
            db.prepare(
              'DELETE FROM thread_messages WHERE thread_id = ? AND position >= ?'
            ).run(threadId, startIdx)
            const insert = db.prepare(
              `INSERT INTO thread_messages (id, thread_id, role, parts, metadata, position)
               VALUES (?, ?, ?, ?, ?, ?)`
            )
            for (let i = startIdx; i < messages.length; i++) {
              const serialized = serializeMessage(messages[i]!)
              insert.run(
                serialized.id,
                threadId,
                serialized.role,
                serialized.parts,
                serialized.metadata,
                i
              )
            }
          }
        } else {
          db.prepare('DELETE FROM thread_messages WHERE thread_id = ?').run(
            threadId
          )
          const insert = db.prepare(
            `INSERT INTO thread_messages (id, thread_id, role, parts, metadata, position)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          for (let i = 0; i < messages.length; i++) {
            const serialized = serializeMessage(messages[i]!)
            insert.run(
              serialized.id,
              threadId,
              serialized.role,
              serialized.parts,
              serialized.metadata,
              i
            )
          }
        }

        if (options.skipSearchIndex) {
          markSearchIndexDirty(db, threadId)
        } else {
          const row = db
            .prepare('SELECT title FROM threads WHERE id = ?')
            .get(threadId) as { title: string | null } | undefined
          reindexThread(
            db,
            threadId,
            row?.title ?? '',
            extractSearchText(messages.map((m) => m.parts))
          )
          clearSearchIndexDirty(db, threadId)
        }

        return true
      })()
    }
  )
}

/**
 * Appends a single message to an existing thread without hydrating or
 * rewriting prior messages. Returns false when the thread doesn't exist.
 */
export function appendMessageToThread(
  threadId: string,
  message: ThreadMessage
): boolean {
  if (!isDbWritable()) return true
  return withDbSpan(
    'DB append thread message',
    'db.write',
    { 'db.thread_id': threadId },
    () => {
      const db = getDb()
      return db.transaction(() => {
        const updated = db
          .prepare('UPDATE threads SET last_edit_timestamp = ? WHERE id = ?')
          .run(Date.now(), threadId)
        if (updated.changes === 0) return false

        const posRow = db
          .prepare(
            'SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM thread_messages WHERE thread_id = ?'
          )
          .get(threadId) as { next_pos: number }

        const serialized = serializeMessage(message)
        db.prepare(
          `INSERT INTO thread_messages (id, thread_id, role, parts, metadata, position)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          serialized.id,
          threadId,
          serialized.role,
          serialized.parts,
          serialized.metadata,
          posRow.next_pos
        )

        const addedText = extractSearchText([message.parts])
        const existingSearch = db
          .prepare(
            `SELECT ts.rowid, ts.title, ts.body
             FROM thread_search_ids tsi
             JOIN thread_search ts ON ts.rowid = tsi.rowid
             WHERE tsi.thread_id = ?`
          )
          .get(threadId) as
          { rowid: number; title: string; body: string } | undefined

        if (existingSearch) {
          if (addedText) {
            const nextBody = existingSearch.body
              ? `${existingSearch.body}\n${addedText}`
              : addedText
            reindexThread(db, threadId, existingSearch.title, nextBody)
          }
        } else {
          const row = db
            .prepare('SELECT title FROM threads WHERE id = ?')
            .get(threadId) as { title: string | null } | undefined
          const allParts = db
            .prepare(
              'SELECT parts FROM thread_messages WHERE thread_id = ? ORDER BY position'
            )
            .all(threadId) as Array<{ parts: string }>
          reindexThread(
            db,
            threadId,
            row?.title ?? '',
            extractSearchText(allParts.map((m) => JSON.parse(m.parts)))
          )
        }

        return true
      })()
    }
  )
}

/**
 * Updates thread metadata columns directly without reading or rewriting
 * `thread_messages`. Returns false when the thread doesn't exist.
 */
export function writeThreadMetadata(
  threadId: string,
  updates: Omit<ThreadUpdates, 'messages'>
): boolean {
  if (!isDbWritable()) return true
  return withDbSpan(
    'DB write thread metadata',
    'db.write',
    { 'db.thread_id': threadId },
    () => {
      const db = getDb()
      return db.transaction(() => {
        const setClauses: string[] = ['last_edit_timestamp = ?']
        const params: unknown[] = [updates.lastEditTimestamp ?? Date.now()]

        if (updates.title !== undefined) {
          setClauses.push('title = ?')
          params.push(updates.title ?? null)
        }
        if (updates.titleEditedByUser !== undefined) {
          setClauses.push('title_edited_by_user = ?')
          params.push(updates.titleEditedByUser ? 1 : 0)
        }
        if (updates.starred !== undefined) {
          setClauses.push('starred = ?')
          params.push(updates.starred ? 1 : 0)
        }
        if (updates.archivedAt !== undefined) {
          setClauses.push('archived_at = ?')
          params.push(updates.archivedAt)
        }
        if (updates.agentId !== undefined) {
          setClauses.push('agent_id = ?')
          params.push(updates.agentId)
        }
        if (updates.selectedProvider !== undefined) {
          setClauses.push('selected_provider = ?')
          params.push(updates.selectedProvider)
        }
        if (updates.selectedModel !== undefined) {
          setClauses.push('selected_model = ?')
          params.push(updates.selectedModel)
        }
        if (updates.enabledMcpTools !== undefined) {
          setClauses.push('enabled_mcp_tools = ?')
          params.push(
            updates.enabledMcpTools === null
              ? null
              : JSON.stringify(updates.enabledMcpTools)
          )
        }
        if (updates.enabledSkills !== undefined) {
          setClauses.push('enabled_skills = ?')
          params.push(
            updates.enabledSkills === null
              ? null
              : JSON.stringify(updates.enabledSkills)
          )
        }

        params.push(threadId)
        const result = db
          .prepare(`UPDATE threads SET ${setClauses.join(', ')} WHERE id = ?`)
          .run(...params)
        if (result.changes === 0) return false

        if (updates.title !== undefined) {
          const nextTitle = updates.title ?? ''
          const existingSearch = db
            .prepare(
              `SELECT ts.body
               FROM thread_search_ids tsi
               JOIN thread_search ts ON ts.rowid = tsi.rowid
               WHERE tsi.thread_id = ?`
            )
            .get(threadId) as { body: string } | undefined
          if (existingSearch) {
            reindexThread(db, threadId, nextTitle, existingSearch.body)
          } else {
            const allParts = db
              .prepare(
                'SELECT parts FROM thread_messages WHERE thread_id = ? ORDER BY position'
              )
              .all(threadId) as Array<{ parts: string }>
            reindexThread(
              db,
              threadId,
              nextTitle,
              extractSearchText(allParts.map((m) => JSON.parse(m.parts)))
            )
          }
        }

        return true
      })()
    }
  )
}

/**
 * Replaces a thread's search row. Goes through `thread_search_ids` so the
 * delete is a rowid lookup: FTS5 can't index `thread_id`, and filtering on
 * it scans the whole index on every streaming snapshot.
 */
function reindexThread(
  db: Database.Database,
  threadId: string,
  title: string,
  body: string
): void {
  const existing = db
    .prepare('SELECT rowid FROM thread_search_ids WHERE thread_id = ?')
    .get(threadId) as { rowid: number } | undefined
  let rowid: number | bigint
  if (existing) {
    rowid = existing.rowid
    // Streaming snapshots often change no indexed text (tool calls,
    // reasoning, metadata). Comparing strings is far cheaper than
    // re-tokenizing the whole chat.
    const indexed = db
      .prepare('SELECT title, body FROM thread_search WHERE rowid = ?')
      .get(rowid) as { title: string; body: string } | undefined
    if (indexed && indexed.title === title && indexed.body === body) return
    db.prepare('DELETE FROM thread_search WHERE rowid = ?').run(rowid)
  } else {
    rowid = db
      .prepare('INSERT INTO thread_search_ids (thread_id) VALUES (?)')
      .run(threadId).lastInsertRowid
  }
  db.prepare(
    'INSERT INTO thread_search (rowid, thread_id, title, body) VALUES (?, ?, ?, ?)'
  ).run(rowid, threadId, title, body)
}

const SEARCH_INDEX_DIRTY_PREFIX = 'search_index_dirty:'

function markSearchIndexDirty(db: Database.Database, threadId: string): void {
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(
    `${SEARCH_INDEX_DIRTY_PREFIX}${threadId}`,
    '1'
  )
}

function clearSearchIndexDirty(db: Database.Database, threadId: string): void {
  db.prepare('DELETE FROM settings WHERE key = ?').run(
    `${SEARCH_INDEX_DIRTY_PREFIX}${threadId}`
  )
}

function unindexThread(db: Database.Database, threadId: string): void {
  db.prepare(
    'DELETE FROM thread_search WHERE rowid = (SELECT rowid FROM thread_search_ids WHERE thread_id = ?)'
  ).run(threadId)
  db.prepare('DELETE FROM thread_search_ids WHERE thread_id = ?').run(threadId)
  clearSearchIndexDirty(db, threadId)
}

/**
 * Rebuilds FTS5 search entries for any threads whose intermediate streaming
 * writes skipped indexing and never reached finalization (e.g. crash or
 * force-quit), then clears their durable dirty markers.
 */
export function repairDirtySearchIndexes(): number {
  if (!isDbWritable()) return 0
  return withDbSpan('DB repair dirty search indexes', 'db.write', {}, () => {
    const db = getDb()
    const dirtyRows = db
      .prepare('SELECT key FROM settings WHERE key LIKE ?')
      .all(`${SEARCH_INDEX_DIRTY_PREFIX}%`) as Array<{ key: string }>

    if (dirtyRows.length === 0) return 0

    let repaired = 0
    db.transaction(() => {
      const selectThread = db.prepare('SELECT title FROM threads WHERE id = ?')
      const selectParts = db.prepare(
        'SELECT parts FROM thread_messages WHERE thread_id = ? ORDER BY position'
      )

      for (const { key } of dirtyRows) {
        const threadId = key.slice(SEARCH_INDEX_DIRTY_PREFIX.length)
        const thread = selectThread.get(threadId) as
          { title: string | null } | undefined
        if (!thread) {
          clearSearchIndexDirty(db, threadId)
          continue
        }
        const rows = selectParts.all(threadId) as Array<{ parts: string }>
        const partsList = rows.map((row) => {
          try {
            return JSON.parse(row.parts) as unknown
          } catch {
            return null
          }
        })
        reindexThread(
          db,
          threadId,
          thread.title ?? '',
          extractSearchText(partsList)
        )
        clearSearchIndexDirty(db, threadId)
        repaired++
      }
    })()

    return repaired
  })
}

export function deleteThreadFromDb(threadId: string): void {
  if (!isDbWritable()) return
  withDbSpan(
    'DB delete thread',
    'db.write',
    { 'db.thread_id': threadId },
    () => {
      const db = getDb()
      db.transaction(() => {
        unindexThread(db, threadId)
        db.prepare('DELETE FROM threads WHERE id = ?').run(threadId)
      })()
    }
  )
}

/**
 * Sets or clears `archived_at` without touching `last_edit_timestamp`:
 * archiving isn't an edit, so unarchiving puts the thread back in its
 * original place. Returns false when the thread doesn't exist.
 */
export function writeThreadArchived(
  threadId: string,
  archivedAt: number | null
): boolean {
  if (!isDbWritable()) return false
  return withDbSpan(
    'DB write thread archived',
    'db.write',
    { 'db.thread_id': threadId },
    () => {
      const db = getDb()
      const result = db
        .prepare('UPDATE threads SET archived_at = ? WHERE id = ?')
        .run(archivedAt, threadId)
      return result.changes > 0
    }
  )
}

export function clearAllThreadsFromDb(): void {
  if (!isDbWritable()) return
  withDbSpan('DB clear all threads', 'db.write', {}, () => {
    const db = getDb()
    db.transaction(() => {
      db.prepare('DELETE FROM thread_messages').run()
      db.prepare('DELETE FROM thread_search').run()
      db.prepare('DELETE FROM thread_search_ids').run()
      db.prepare('DELETE FROM settings WHERE key LIKE ?').run(
        `${SEARCH_INDEX_DIRTY_PREFIX}%`
      )
      db.prepare('DELETE FROM threads').run()
      db.prepare('DELETE FROM active_thread').run()
    })()
  })
}

export function writeActiveThread(threadId: string | undefined): void {
  if (!isDbWritable()) return
  withDbSpan('DB write active thread', 'db.write', {}, () => {
    const db = getDb()
    if (threadId) {
      db.prepare(
        'INSERT OR REPLACE INTO active_thread (id, thread_id) VALUES (1, ?)'
      ).run(threadId)
    } else {
      db.prepare('DELETE FROM active_thread WHERE id = 1').run()
    }
  })
}

export function writeThreadSelectedModel(
  threadId: string,
  provider: string | null,
  model: string | null
): void {
  if (!isDbWritable()) return
  withDbSpan(
    'DB write thread selected model',
    'db.write',
    { 'db.thread_id': threadId },
    () => {
      const db = getDb()
      db.prepare(
        `UPDATE threads
         SET selected_provider = ?, selected_model = ?, last_edit_timestamp = ?
         WHERE id = ?`
      ).run(provider, model, Date.now(), threadId)
    }
  )
}

export function writeThreadEnabledMcpTools(
  threadId: string,
  tools: Record<string, string[]> | null
): void {
  if (!isDbWritable()) return
  withDbSpan(
    'DB write thread enabled MCP tools',
    'db.write',
    { 'db.thread_id': threadId },
    () => {
      const db = getDb()
      db.prepare(
        `UPDATE threads
         SET enabled_mcp_tools = ?, last_edit_timestamp = ?
         WHERE id = ?`
      ).run(tools === null ? null : JSON.stringify(tools), Date.now(), threadId)
    }
  )
}

export function writeThreadEnabledSkills(
  threadId: string,
  skills: string[] | null
): void {
  if (!isDbWritable()) return
  withDbSpan(
    'DB write thread enabled skills',
    'db.write',
    { 'db.thread_id': threadId },
    () => {
      const db = getDb()
      db.prepare(
        `UPDATE threads
         SET enabled_skills = ?, last_edit_timestamp = ?
         WHERE id = ?`
      ).run(
        skills === null ? null : JSON.stringify(skills),
        Date.now(),
        threadId
      )
    }
  )
}
