import type { QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'
import log from 'electron-log/renderer'

const SKIP_ROUTES = ['/cli-issue', '/shutdown']

const ACTIONABLE_STATUSES = [
  'external-cli-found',
  'symlink-broken',
  'symlink-tampered',
]

const CLI_ALIGNMENT_VALID_KEY = ['cli-alignment-valid']

/**
 * Verifies that the bundled ToolHive CLI binary is correctly symlinked and
 * not shadowed by an external installation.
 * Redirects to /cli-issue when an actionable problem is detected
 * (external-cli-found, symlink-broken, symlink-tampered).
 * Skipped when the user is already on /cli-issue or /shutdown to avoid
 * redirect loops. Once validated as non-actionable, the result is cached
 * in the query client so subsequent navigations avoid redundant IPCs.
 */
export async function validateCliAlignment(
  pathname: string,
  queryClient?: QueryClient
): Promise<void> {
  if (SKIP_ROUTES.includes(pathname)) return
  if (queryClient?.getQueryData<boolean>(CLI_ALIGNMENT_VALID_KEY)) return

  const validationResult =
    await window.electronAPI.cliAlignment.getValidationResult()

  if (
    validationResult &&
    ACTIONABLE_STATUSES.includes(validationResult.status)
  ) {
    log.info(
      `[beforeLoad] CLI validation issue: ${validationResult.status}, redirecting to /cli-issue`
    )
    throw redirect({ to: '/cli-issue' })
  }

  if (validationResult) {
    queryClient?.setQueryData(CLI_ALIGNMENT_VALID_KEY, true)
  }
}
