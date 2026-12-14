import type { QueryClient } from '@tanstack/react-query'
import log from 'electron-log/renderer'

const UPDATE_CHECK_STALE_TIME_MS = 5_000
const UPDATE_CHECK_GC_TIME_MS = 60_000

async function fetchUpdateInProgress(): Promise<boolean> {
  try {
    const inProgress = await window.electronAPI.isUpdateInProgress()
    if (inProgress) {
      log.info('[beforeLoad] Skipping health API check - update in progress')
    }
    return inProgress
  } catch (e) {
    log.debug(`[beforeLoad] Update check API not available: ${e}`)
    return false
  }
}

/**
 * Checks whether the Electron auto-updater is currently applying an update.
 * When true the caller should skip all health/API checks because the backend
 * is restarting and temporarily unreachable.
 * Returns false if the IPC call is unavailable (e.g. dev mode without Electron).
 */
export async function checkUpdateInProgress(
  queryClient?: QueryClient
): Promise<boolean> {
  if (!queryClient) {
    return fetchUpdateInProgress()
  }

  return queryClient.fetchQuery({
    queryKey: ['is-update-in-progress'],
    queryFn: fetchUpdateInProgress,
    staleTime: UPDATE_CHECK_STALE_TIME_MS,
    gcTime: UPDATE_CHECK_GC_TIME_MS,
  })
}
