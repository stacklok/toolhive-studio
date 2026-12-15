import { QueryClient } from '@tanstack/react-query'
import { HttpResponse } from 'msw'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { recordRequests } from '@/common/mocks/node'
import { mockedGetApiV1BetaRegistryByName } from '@/common/mocks/fixtures/registry_name/get'
import { mockedGetApiV1BetaRegistryByNameServers } from '@/common/mocks/fixtures/registry_name_servers/get'
import { Route } from '../(registry)/registry'

type RegistryLoaderFn = (args: {
  context: { queryClient: QueryClient }
}) => Promise<unknown>

function runRegistryLoader(queryClient: QueryClient) {
  return (Route.options.loader as unknown as RegistryLoaderFn)({
    context: { queryClient },
  })
}

describe('/registry route loader', () => {
  let queryClient: QueryClient

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
  })

  it('returns cached registry data within the 30s staleTime without refetching', async () => {
    vi.useFakeTimers()
    try {
      const rec = recordRequests()

      await runRegistryLoader(queryClient)
      const firstCount = rec.recordedRequests.filter((r) =>
        r.pathname.startsWith('/api/v1beta/registry/default')
      ).length
      expect(firstCount).toBe(2)

      vi.advanceTimersByTime(10_000)
      await runRegistryLoader(queryClient)
      const secondCount = rec.recordedRequests.filter((r) =>
        r.pathname.startsWith('/api/v1beta/registry/default')
      ).length
      expect(secondCount).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('refetches after the 30s staleTime and surfaces outages to errorComponent', async () => {
    vi.useFakeTimers()
    try {
      const rec = recordRequests()

      await runRegistryLoader(queryClient)
      expect(
        rec.recordedRequests.filter((r) =>
          r.pathname.startsWith('/api/v1beta/registry/default')
        )
      ).toHaveLength(2)

      vi.advanceTimersByTime(30_001)
      mockedGetApiV1BetaRegistryByName.overrideHandler(() =>
        HttpResponse.json({ error: 'registry unreachable' }, { status: 503 })
      )
      mockedGetApiV1BetaRegistryByNameServers.overrideHandler(() =>
        HttpResponse.json({ error: 'registry unreachable' }, { status: 503 })
      )

      await expect(runRegistryLoader(queryClient)).rejects.toEqual({
        error: 'registry unreachable',
      })
    } finally {
      vi.useRealTimers()
    }
  })
})
