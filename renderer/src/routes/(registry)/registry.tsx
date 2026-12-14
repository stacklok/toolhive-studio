import {
  getApiV1BetaRegistryByNameServersOptions,
  getApiV1BetaRegistryByNameOptions,
} from '@common/api/generated/@tanstack/react-query.gen'
import { createFileRoute } from '@tanstack/react-router'
import { RegistryError } from '@/common/components/error/registry-error'
import RegistryRouteComponent from './-registry.route'

const DEFAULT_REGISTRY_NAME = 'default'
const REGISTRY_LOADER_STALE_TIME_MS = 30_000

export const Route = createFileRoute('/(registry)/registry')({
  loader: async ({ context: { queryClient } }) => {
    const serversPromise = queryClient.ensureQueryData({
      ...getApiV1BetaRegistryByNameServersOptions({
        path: { name: DEFAULT_REGISTRY_NAME },
        throwOnError: true,
      }),
      staleTime: REGISTRY_LOADER_STALE_TIME_MS,
      revalidateIfStale: true,
    })
    const registryPromise = queryClient.ensureQueryData({
      ...getApiV1BetaRegistryByNameOptions({
        path: { name: DEFAULT_REGISTRY_NAME },
        throwOnError: true,
      }),
      staleTime: REGISTRY_LOADER_STALE_TIME_MS,
      revalidateIfStale: true,
    })
    return Promise.all([serversPromise, registryPromise])
  },
  component: RegistryRouteComponent,
  errorComponent: ({ error }) => <RegistryError error={error} />,
})
