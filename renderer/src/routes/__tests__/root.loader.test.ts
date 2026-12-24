import { QueryClient } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  TOOLHIVE_RUNNING_QUERY_KEY,
  TOOLHIVE_RUNNING_STALE_TIME_MS,
} from '../root/guards/ensure-toolhive-running'

vi.mock('../root/guards/setup-secret-provider', () => ({
  setupSecretProvider: vi.fn().mockResolvedValue(undefined),
}))

const { setupSecretProvider } =
  await import('../root/guards/setup-secret-provider')
const { Route } = await import('../__root')

type RootLoaderFn = (args: {
  context: { queryClient: QueryClient }
}) => Promise<unknown>

function runRootLoader(queryClient: QueryClient) {
  return (Route.options.loader as unknown as RootLoaderFn)({
    context: { queryClient },
  })
}

describe('__root loader', () => {
  let queryClient: QueryClient

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
  })

  it('reuses a fresh cached ToolHive-running state without calling IPC', async () => {
    vi.useFakeTimers()
    try {
      const isToolhiveRunning = vi.fn().mockResolvedValue(true)
      window.electronAPI.isToolhiveRunning = isToolhiveRunning
      queryClient.setQueryData(TOOLHIVE_RUNNING_QUERY_KEY, true)

      await runRootLoader(queryClient)

      expect(isToolhiveRunning).not.toHaveBeenCalled()
      expect(setupSecretProvider).toHaveBeenCalledWith(queryClient)
    } finally {
      vi.useRealTimers()
    }
  })

  it('re-checks IPC when cached ToolHive-running state is stale', async () => {
    vi.useFakeTimers()
    try {
      const isToolhiveRunning = vi.fn().mockResolvedValue(true)
      window.electronAPI.isToolhiveRunning = isToolhiveRunning
      queryClient.setQueryData(TOOLHIVE_RUNNING_QUERY_KEY, true)

      vi.advanceTimersByTime(TOOLHIVE_RUNNING_STALE_TIME_MS + 1)

      await runRootLoader(queryClient)

      expect(isToolhiveRunning).toHaveBeenCalledTimes(1)
      expect(setupSecretProvider).toHaveBeenCalledWith(queryClient)
    } finally {
      vi.useRealTimers()
    }
  })

  it('skips setupSecretProvider when stale re-check reports ToolHive stopped', async () => {
    vi.useFakeTimers()
    try {
      const isToolhiveRunning = vi.fn().mockResolvedValue(false)
      window.electronAPI.isToolhiveRunning = isToolhiveRunning
      queryClient.setQueryData(TOOLHIVE_RUNNING_QUERY_KEY, true)

      vi.advanceTimersByTime(TOOLHIVE_RUNNING_STALE_TIME_MS + 1)

      await runRootLoader(queryClient)

      expect(isToolhiveRunning).toHaveBeenCalledTimes(1)
      expect(setupSecretProvider).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
