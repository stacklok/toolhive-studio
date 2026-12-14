import type { QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'
import log from 'electron-log/renderer'

const SKIP_ROUTES = ['/cli-issue', '/shutdown']

const ACTIONABLE_STATUSES = [
  'external-cli-found',
  'symlink-broken',
  'symlink-tampered',
]

export const CLI_VALIDATION_RESULT_KEY = ['cli-validation-result']

/**
 * Verifies that the bundled ToolHive CLI binary is correctly symlinked and
 * not shadowed by an external installation.
 * Redirects to /cli-issue when an actionable problem is detected
 * (external-cli-found, symlink-broken, symlink-tampered).
 * Skipped when the user is already on /cli-issue or /shutdown to avoid
 * redirect loops. Shares the `['cli-validation-result']` query entry with
 * Settings > CLI so re-running validation in Settings invalidates this guard.
 * Only non-actionable results are cached so repairing or re-checking on
 * /cli-issue never loops back on a stale failure.
 */
export async function validateCliAlignment(
  pathname: string,
  queryClient?: QueryClient
): Promise<void> {
  if (SKIP_ROUTES.includes(pathname)) return

  const validationResult = queryClient
    ? await queryClient.fetchQuery({
        queryKey: CLI_VALIDATION_RESULT_KEY,
        queryFn: () => window.electronAPI.cliAlignment.getValidationResult(),
        staleTime: Infinity,
      })
    : await window.electronAPI.cliAlignment.getValidationResult()

  if (validationResult === null) {
    // Startup validation has not completed yet — do not cache null.
    queryClient?.removeQueries({
      queryKey: CLI_VALIDATION_RESULT_KEY,
      exact: true,
    })
    return
  }

  if (ACTIONABLE_STATUSES.includes(validationResult.status)) {
    // Do not cache actionable failures so repairing or re-checking on
    // /cli-issue always sees fresh status when navigating back to /.
    queryClient?.removeQueries({
      queryKey: CLI_VALIDATION_RESULT_KEY,
      exact: true,
    })
    log.info(
      `[beforeLoad] CLI validation issue: ${validationResult.status}, redirecting to /cli-issue`
    )
    throw redirect({ to: '/cli-issue' })
  }
}
