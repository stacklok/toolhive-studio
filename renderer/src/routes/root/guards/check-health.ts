import type { QueryClient } from '@tanstack/react-query'
import type {
  ToolhiveProcessError,
  ToolhiveStatus,
} from '@common/types/toolhive-status'

interface HealthCheckErrorCause {
  isToolhiveRunning: boolean
  containerEngineAvailable: boolean
  processError?: ToolhiveProcessError
}

export interface HealthCheckError extends Error {
  healthCheck: HealthCheckErrorCause
}

function createHealthCheckError(
  cause: unknown,
  healthCheck: HealthCheckErrorCause
): HealthCheckError {
  return Object.assign(new Error('Health check failed', { cause }), {
    healthCheck,
  })
}
import { getHealth } from '@common/api/generated/sdk.gen'
import { client } from '@common/api/generated/client.gen'
import * as Sentry from '@sentry/electron/renderer'
import log from 'electron-log/renderer'

const HEALTH_CHECK_STALE_TIME_MS = 30_000
const HEALTH_CHECK_GC_TIME_MS = 5 * 60_000

/**
 * Calls GET /health to verify the backend API is responsive.
 * Caches healthy responses briefly in the query client so normal in-app
 * navigation does not block on a fresh IPC + UNIX socket round-trip on every
 * route transition; failures are not cached.
 * On failure, collects diagnostic context (container engine status, client
 * config, process state) and reports to Sentry when the failure is caused by
 * infrastructure issues (ToolHive not running, container engine unavailable,
 * or missing client base URL).
 * Always throws a descriptive Error with a structured cause so the root
 * errorComponent can render the appropriate fallback (StartingToolHive or
 * generic error).
 */
export async function checkHealth(queryClient: QueryClient): Promise<void> {
  try {
    await queryClient.fetchQuery({
      queryKey: ['health'],
      queryFn: () => getHealth({ throwOnError: true }),
      retry: 2,
      retryDelay: 200,
      staleTime: HEALTH_CHECK_STALE_TIME_MS,
      gcTime: HEALTH_CHECK_GC_TIME_MS,
    })
  } catch (error) {
    // Re-fetch status to capture errors that occurred after the initial check
    // (e.g. "already running" detected via stderr after process was spawned)
    const [freshStatus, containerEngineStatus] = await Promise.all([
      window.electronAPI.getToolhiveStatus(),
      window.electronAPI.checkContainerEngine(),
    ])
    const clientConfig = client.getConfig()

    log.error(
      `[beforeLoad] Client baseUrl: ${clientConfig.baseUrl || 'NOT SET'}`
    )
    log.error(
      // eslint-disable-next-line no-restricted-syntax -- TODO: decide on branding in logs
      `[beforeLoad] ToolHive status: running=${freshStatus.isRunning}, processError=${freshStatus.processError ?? 'none'}`
    )

    reportToSentryIfInfraFailure(
      error,
      freshStatus,
      containerEngineStatus,
      clientConfig
    )

    const healthCheck: HealthCheckErrorCause = {
      isToolhiveRunning: freshStatus.isRunning,
      containerEngineAvailable: containerEngineStatus.available,
      processError: freshStatus.processError,
    }

    throw createHealthCheckError(error, healthCheck)
  }
}

function reportToSentryIfInfraFailure(
  error: unknown,
  toolhiveStatus: ToolhiveStatus,
  containerEngineStatus: { available: boolean },
  clientConfig: { baseUrl?: string }
) {
  const isInfraFailure =
    !toolhiveStatus.isRunning ||
    !containerEngineStatus.available ||
    !clientConfig.baseUrl

  if (!isInfraFailure) return

  Sentry.captureException(error, {
    level: 'error',
    tags: {
      component: 'root-route',
      phase: 'beforeLoad',
    },
    extra: {
      toolhive_running: `${toolhiveStatus.isRunning}`,
      toolhive_process_error: toolhiveStatus.processError,
      client_base_url: clientConfig.baseUrl,
      client_configured: `${!!clientConfig.baseUrl}`,
      container_engine: {
        available: `${containerEngineStatus.available}`,
      },
      error_message:
        error instanceof Error ? error.message : JSON.stringify(error),
    },
    fingerprint: [
      'toolhive-not-running',
      'container-engine-not-available',
      'client-base-url-not-set',
      toolhiveStatus.isRunning ? 'process-running' : 'process-not-running',
    ],
  })
}
