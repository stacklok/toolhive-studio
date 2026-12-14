import {
  getApiV1BetaRegistryByNameOptions,
  getApiV1BetaRegistryByNameServersOptions,
} from '@common/api/generated/@tanstack/react-query.gen'

const DEFAULT_REGISTRY_NAME = 'default'
const REGISTRY_QUERY_STALE_TIME_MS = 30_000

export function getRegistryServersQueryOptions() {
  return {
    ...getApiV1BetaRegistryByNameServersOptions({
      path: { name: DEFAULT_REGISTRY_NAME },
      throwOnError: true,
    }),
    staleTime: REGISTRY_QUERY_STALE_TIME_MS,
  }
}

export function getRegistryInfoQueryOptions() {
  return {
    ...getApiV1BetaRegistryByNameOptions({
      path: { name: DEFAULT_REGISTRY_NAME },
      throwOnError: true,
    }),
    staleTime: REGISTRY_QUERY_STALE_TIME_MS,
  }
}
