import type { QueryClient } from '@tanstack/react-query'
import { REGISTRY_AUTH_REQUIRED } from '@common/types/toolhive-status'
import { redirect } from '@tanstack/react-router'
import log from 'electron-log/renderer'
import { getApiV1BetaRegistry } from '@common/api/generated/sdk.gen'
import {
  getRegistryErrorToastMessage,
  REGISTRY_AUTH_REQUIRED_TOAST_MESSAGE,
} from '@/common/components/settings/registry/registry-errors-message'

const REGISTRY_AUTH_REDIRECTED_KEY = ['registry-auth-redirected']
export const REGISTRY_AUTH_CHECKED_KEY = ['registry-auth-checked']
const REGISTRY_AUTH_STALE_TIME_MS = 15_000
export const REGISTRY_PENDING_TOAST_KEY = ['registry-pending-toast']

function shouldRedirect(queryClient: QueryClient, pathname: string): boolean {
  if (pathname === '/settings') return false
  return !queryClient.getQueryData<boolean>(REGISTRY_AUTH_REDIRECTED_KEY)
}

function performRedirect(queryClient: QueryClient, message: string): never {
  queryClient.setQueryData(REGISTRY_AUTH_REDIRECTED_KEY, true)
  queryClient.setQueryData(REGISTRY_PENDING_TOAST_KEY, message)
  log.info('[beforeLoad] Registry misconfigured, redirecting to settings')
  throw redirect({ to: '/settings', search: { tab: 'registry' } })
}

/**
 * Checks whether the configured registry is misconfigured (auth required or
 * unreachable).
 *
 * Two detection paths (first match wins):
 * 1. Process-level: thv wrote "registry authentication required" to stderr
 *    before the HTTP server was ready (caught by toolhive-manager).
 * 2. API-level: GET /api/v1beta/registry returns 503 with
 *    code "registry_auth_required" or "registry_unavailable".
 *
 * On first detection (not already notified, not already on /settings), shows
 * a persistent error toast and redirects to Settings > Registry.
 */
export async function handleRegistryAuthRedirect(
  queryClient: QueryClient,
  pathname: string
): Promise<void> {
  // Skip IPC + registry HTTP probe entirely when we wouldn't redirect anyway
  // (already on /settings or already notified).
  if (!shouldRedirect(queryClient, pathname)) return

  // Skip repeated IPC + GET /api/v1beta/registry calls while a recent healthy
  // check is still fresh in the query cache.
  const cachedState = queryClient.getQueryState<boolean>(
    REGISTRY_AUTH_CHECKED_KEY
  )
  if (
    cachedState?.data === true &&
    Date.now() - cachedState.dataUpdatedAt < REGISTRY_AUTH_STALE_TIME_MS
  ) {
    return
  }

  const toolhiveStatus = await window.electronAPI.getToolhiveStatus()

  if (toolhiveStatus.processError === REGISTRY_AUTH_REQUIRED) {
    if (!shouldRedirect(queryClient, pathname)) return
    performRedirect(queryClient, REGISTRY_AUTH_REQUIRED_TOAST_MESSAGE)
  }

  try {
    await getApiV1BetaRegistry({ throwOnError: true })
    queryClient.setQueryData(REGISTRY_AUTH_CHECKED_KEY, true)
  } catch (error) {
    const toastMessage = getRegistryErrorToastMessage(error)
    if (toastMessage) {
      if (!shouldRedirect(queryClient, pathname)) return
      performRedirect(queryClient, toastMessage)
    }
  }
}
