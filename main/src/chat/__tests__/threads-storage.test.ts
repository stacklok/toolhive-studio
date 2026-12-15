import '../runtime/__tests__/setup'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { installChatTestRuntimeHooks } from '../runtime/test-runtime'

const mockWriteThread = vi.hoisted(() => vi.fn())
const mockWriteActiveThread = vi.hoisted(() => vi.fn())
const mockReadThread = vi.hoisted(() => vi.fn())
const mockThreadExists = vi.hoisted(() => vi.fn())
const mockWriteThreadArchived = vi.hoisted(() => vi.fn(() => true))
const mockReadActiveThreadId = vi.hoisted(() => vi.fn())

vi.mock('../../db/writers/threads-writer', () => ({
  writeThread: mockWriteThread,
  writeThreadMessages: vi.fn(() => true),
  writeThreadMetadata: vi.fn(() => true),
  appendMessageToThread: vi.fn(() => true),
  deleteThreadFromDb: vi.fn(),
  clearAllThreadsFromDb: vi.fn(),
  writeActiveThread: mockWriteActiveThread,
  writeThreadSelectedModel: vi.fn(),
  writeThreadEnabledMcpTools: vi.fn(),
  writeThreadEnabledSkills: vi.fn(),
  writeThreadArchived: mockWriteThreadArchived,
}))

vi.mock('../../db/readers/threads-reader', () => ({
  threadExists: mockThreadExists,
  readThread: mockReadThread,
  readThreadSummaries: vi.fn(() => ({ threads: [], nextCursor: null })),
  readThreadSummary: vi.fn(() => null),
  searchThreads: vi.fn(() => []),
  readActiveThreadId: mockReadActiveThreadId,
  readThreadCount: vi.fn(() => 0),
  readThreadSelectedModel: vi.fn(() => null),
  readThreadEnabledMcpTools: vi.fn(() => ({})),
  readThreadEnabledSkills: vi.fn(() => []),
}))

vi.mock('../../db/readers/agents-reader', () => ({
  readThreadAgentId: vi.fn(() => null),
  readAgent: vi.fn(),
  readAllAgents: vi.fn(() => []),
}))

vi.mock('../../logger', () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

vi.mock('electron-store', () => ({
  default: class FakeStore {},
}))

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp'),
    on: vi.fn(),
    once: vi.fn(),
  },
  webContents: {
    getAllWebContents: vi.fn(() => []),
  },
}))

import { createThread, setThreadArchived } from '../threads-storage'

installChatTestRuntimeHooks()

beforeEach(() => {
  vi.clearAllMocks()
})

describe('createThread', () => {
  it('writes a row with a generated id when no explicit id is provided', () => {
    mockThreadExists.mockReturnValue(false)

    const result = createThread('Hello')

    expect(result.success).toBe(true)
    expect(result.threadId).toMatch(/^thread_/)
    expect(mockWriteThread).toHaveBeenCalledTimes(1)
    expect(mockWriteActiveThread).toHaveBeenCalledWith(result.threadId)
    expect(mockThreadExists).not.toHaveBeenCalled()
    expect(mockReadThread).not.toHaveBeenCalled()
  })

  it('writes a row with the explicit id when the row does not exist', () => {
    mockThreadExists.mockReturnValue(false)

    const result = createThread(undefined, [], 'thread_draft_42')

    expect(result).toEqual({ success: true, threadId: 'thread_draft_42' })
    expect(mockThreadExists).toHaveBeenCalledWith('thread_draft_42')
    expect(mockReadThread).not.toHaveBeenCalled()
    expect(mockWriteThread).toHaveBeenCalledTimes(1)
    const written = mockWriteThread.mock.calls[0]?.[0]
    expect(written.id).toBe('thread_draft_42')
  })

  it('refuses to overwrite an existing row when an explicit id collides', () => {
    mockThreadExists.mockReturnValue(true)

    const result = createThread(undefined, [], 'thread_draft_42')

    expect(result.success).toBe(false)
    expect(result.error).toContain('thread_draft_42')
    expect(mockWriteThread).not.toHaveBeenCalled()
    expect(mockWriteActiveThread).not.toHaveBeenCalled()
  })
})

describe('setThreadArchived', () => {
  it('stamps archived_at and clears the active thread when it is archived', () => {
    mockReadActiveThreadId.mockReturnValue('t1')

    const result = setThreadArchived('t1', true)

    expect(result).toEqual({ success: true })
    expect(mockWriteThreadArchived).toHaveBeenCalledWith(
      't1',
      expect.any(Number)
    )
    expect(mockWriteActiveThread).toHaveBeenCalledWith(undefined)
  })

  it('leaves the active thread alone when archiving another thread', () => {
    mockReadActiveThreadId.mockReturnValue('other')

    setThreadArchived('t1', true)

    expect(mockWriteActiveThread).not.toHaveBeenCalled()
  })

  it('clears archived_at when unarchiving', () => {
    const result = setThreadArchived('t1', false)

    expect(result).toEqual({ success: true })
    expect(mockWriteThreadArchived).toHaveBeenCalledWith('t1', null)
    expect(mockReadActiveThreadId).not.toHaveBeenCalled()
  })

  it('fails when the thread does not exist', () => {
    mockWriteThreadArchived.mockReturnValueOnce(false)

    const result = setThreadArchived('missing', true)

    expect(result.success).toBe(false)
    expect(result.error).toBe('Thread not found')
  })
})
