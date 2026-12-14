import { Main } from '@/common/components/layout/main'
import { TopNav } from '@/common/components/layout/top-nav'
import { NotFound } from '@/common/components/not-found'
import { RootErrorComponent } from './root/root-error'
import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  Outlet,
  useMatches,
} from '@tanstack/react-router'
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'
import { Toaster } from '@/common/components/ui/sonner'
import { useRestartShutdownServers } from '@/common/hooks/use-restart-shutdown-servers'
import { useMcpOptimizerStartupCleanup } from '@/common/hooks/use-mcp-optimizer-startup-cleanup'
import '@fontsource/space-mono/400.css'
import '@fontsource/atkinson-hyperlegible/400.css'
import '@fontsource/atkinson-hyperlegible/700.css'
import '@fontsource/atkinson-hyperlegible/400-italic.css'
import '@fontsource/atkinson-hyperlegible/700-italic.css'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/merriweather/wght.css'
import log from 'electron-log/renderer'
import { CustomSocketBanner } from '@/common/components/custom-socket-banner'
import { NewsletterModal } from '@/common/components/newsletter-modal'
import { NewsletterModalProvider } from '@/common/contexts/newsletter-modal-provider'
import { ExpertConsultationBanner } from '@/common/components/expert-consultation-banner'
import { checkUpdateInProgress } from './root/guards/check-update-in-progress'
import { validateCliAlignment } from './root/guards/validate-cli-alignment'
import {
  ensureToolhiveRunning,
  TOOLHIVE_RUNNING_QUERY_KEY,
  TOOLHIVE_RUNNING_STALE_TIME_MS,
} from './root/guards/ensure-toolhive-running'
import { handleRegistryAuthRedirect } from './root/guards/handle-registry-auth-redirect'
import { checkHealth } from './root/guards/check-health'
import { setupSecretProvider } from './root/guards/setup-secret-provider'
import { useRegistryErrorToast } from './root/hooks/use-registry-error-toast'

function RootComponent() {
  const matches = useMatches()
  const isShutdownRoute = matches.some((match) => match.routeId === '/shutdown')
  const isCliIssueRoute = matches.some(
    (match) => match.routeId === '/cli-issue'
  )
  const hideNav = isShutdownRoute || isCliIssueRoute

  useRestartShutdownServers()
  useMcpOptimizerStartupCleanup()
  useRegistryErrorToast()

  return (
    <NewsletterModalProvider>
      <div
        className="app-region-drag pointer-events-none fixed top-0 right-0
          left-0 z-50 h-9"
      />
      {!hideNav && <TopNav />}
      {!hideNav && import.meta.env.DEV && <CustomSocketBanner />}
      <Main>
        <Outlet />
        <Toaster
          duration={2_000}
          position="bottom-right"
          offset={{ top: 50 }}
          closeButton
        />
        <TanStackRouterDevtools />
      </Main>
      {!hideNav && <NewsletterModal />}
      <ExpertConsultationBanner />
    </NewsletterModalProvider>
  )
}

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient
}>()({
  component: RootComponent,
  errorComponent: RootErrorComponent,
  notFoundComponent: () => <NotFound />,
  onError: (error) => {
    log.error(error)
  },
  beforeLoad: async ({ context: { queryClient }, location }) => {
    if (await checkUpdateInProgress(queryClient)) return
    await validateCliAlignment(location.pathname, queryClient)
    await ensureToolhiveRunning(queryClient)
    await checkHealth(queryClient)
    await handleRegistryAuthRedirect(queryClient, location.pathname)
  },
  loader: async ({ context: { queryClient } }) => {
    const cachedState = queryClient.getQueryState<boolean>(
      TOOLHIVE_RUNNING_QUERY_KEY
    )
    const hasFreshRunningState =
      cachedState?.data !== undefined &&
      Date.now() - cachedState.dataUpdatedAt < TOOLHIVE_RUNNING_STALE_TIME_MS
    const isRunning = hasFreshRunningState
      ? cachedState.data
      : await window.electronAPI.isToolhiveRunning()
    if (!isRunning) return
    await setupSecretProvider(queryClient)
  },
})
