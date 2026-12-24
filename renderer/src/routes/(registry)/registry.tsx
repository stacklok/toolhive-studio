import { createFileRoute } from '@tanstack/react-router'
import { RegistryError } from '@/common/components/error/registry-error'
import RegistryRouteComponent from './-registry.route'
import {
  getRegistryInfoQueryOptions,
  getRegistryServersQueryOptions,
} from './-registry-queries'

export const Route = createFileRoute('/(registry)/registry')({
  loader: async ({ context: { queryClient } }) => {
    const serversPromise = queryClient.fetchQuery(
      getRegistryServersQueryOptions()
    )
    const registryPromise = queryClient.fetchQuery(
      getRegistryInfoQueryOptions()
    )
    return Promise.all([serversPromise, registryPromise])
  },
  component: RegistryRouteComponent,
  errorComponent: ({ error }) => <RegistryError error={error} />,
})
