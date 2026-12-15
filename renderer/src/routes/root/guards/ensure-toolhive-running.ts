import type { QueryClient } from '@tanstack/react-query'
import log from 'electron-log/renderer'

export const TOOLHIVE_RUNNING_QUERY_KEY = ['is-toolhive-running'] as const
export const TOOLHIVE_RUNNING_STALE_TIME_MS = 5_000

/**
 * Polls the main process (with retries) to confirm that the ToolHive backend
 * process is running and accepting connections.
 * Caches the result briefly in the query client so rapid navigations and
 * redirects do not re-poll while still re-checking after the stale window.
 */
export async function ensureToolhiveRunning(
  queryClient: QueryClient
): Promise<void> {
  await queryClient.fetchQuery({
    queryKey: TOOLHIVE_RUNNING_QUERY_KEY,
    queryFn: async () => {
      const res = await window.electronAPI.isToolhiveRunning()
      if (!res) {
        // eslint-disable-next-line no-restricted-syntax -- TODO: decide on branding in logs
        log.error('ToolHive is not running')
      }
      return res
    },
    retry: 5,
    retryDelay: 500,
    staleTime: TOOLHIVE_RUNNING_STALE_TIME_MS,
  })
}
