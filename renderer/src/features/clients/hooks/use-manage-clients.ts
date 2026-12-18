import { useToastMutation } from '@/common/hooks/use-toast-mutation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { trackEvent } from '@/common/lib/analytics'
import {
  getApiV1BetaDiscoveryClientsOptions,
  getApiV1BetaDiscoveryClientsQueryKey,
  getApiV1BetaClientsQueryKey,
  postApiV1BetaClientsMutation,
  getApiV1BetaGroupsQueryKey,
  getApiV1BetaGroupsOptions,
} from '@common/api/generated/@tanstack/react-query.gen'
import {
  getApiV1BetaClients,
  deleteApiV1BetaClientsByNameGroupsByGroup,
} from '@common/api/generated/sdk.gen'

const DISCOVERY_CLIENTS_STALE_TIME_MS = 30_000

interface UseManageClientsOptions {
  enabled?: boolean
}

export function useManageClients(
  groupName: string,
  options?: UseManageClientsOptions
) {
  const enabled = options?.enabled ?? true
  const queryClient = useQueryClient()

  const { data: groupsData } = useQuery({
    ...getApiV1BetaGroupsOptions(),
    enabled,
  })
  const { data: clientsData } = useQuery({
    ...getApiV1BetaDiscoveryClientsOptions(),
    enabled,
    staleTime: DISCOVERY_CLIENTS_STALE_TIME_MS,
  })

  const buildInstalledClients = (discovery: typeof clientsData | undefined) =>
    (
      discovery?.clients?.filter(
        (client) => client.installed && client.client_type
      ) ?? []
    ).toSorted((a, b) => a.client_type!.localeCompare(b.client_type!))

  const installedClients = buildInstalledClients(clientsData)

  const getClientFieldName = (clientType: string): string =>
    `enable${clientType
      .charAt(0)
      .toUpperCase()}${clientType.slice(1).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())}`

  const buildDefaultValues = (
    clients: typeof installedClients,
    groups: typeof groupsData | undefined
  ): Record<string, boolean> => {
    const registeredInGroup =
      groups?.groups?.find((g) => g.name === groupName)?.registered_clients ||
      []
    return clients.reduce(
      (acc, client) => {
        const fieldName = getClientFieldName(client.client_type!)
        acc[fieldName] = registeredInGroup.includes(client.client_type!)
        return acc
      },
      {} as Record<string, boolean>
    )
  }

  const defaultValues = buildDefaultValues(installedClients, groupsData)

  const loadClientsSnapshot = async () => {
    const [freshGroups, freshDiscovery] = await Promise.all([
      queryClient.fetchQuery(getApiV1BetaGroupsOptions()),
      queryClient.fetchQuery({
        ...getApiV1BetaDiscoveryClientsOptions(),
        staleTime: DISCOVERY_CLIENTS_STALE_TIME_MS,
      }),
    ])
    const targetGroupName = groupName
    const clients = buildInstalledClients(freshDiscovery)
    const values = buildDefaultValues(clients, freshGroups)
    return {
      groupName: targetGroupName,
      installedClients: clients,
      defaultValues: values,
    }
  }

  const { mutateAsync: registerClient } = useToastMutation({
    ...postApiV1BetaClientsMutation(),
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: getApiV1BetaDiscoveryClientsQueryKey(),
      })
      queryClient.invalidateQueries({
        queryKey: getApiV1BetaGroupsQueryKey(),
      })
      queryClient.invalidateQueries({
        queryKey: getApiV1BetaClientsQueryKey(),
      })
    },
  })

  const { mutateAsync: unregisterClient } = useToastMutation({
    mutationFn: async ({
      clientType,
      groupName,
    }: {
      clientType: string
      groupName: string
    }) => {
      return await deleteApiV1BetaClientsByNameGroupsByGroup({
        path: {
          name: clientType,
          group: groupName,
        },
        throwOnError: true,
      })
    },
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: getApiV1BetaDiscoveryClientsQueryKey(),
      })
      queryClient.invalidateQueries({
        queryKey: getApiV1BetaGroupsQueryKey(),
      })
    },
  })

  const addClientToGroup = async (
    clientType: string,
    groupName: string,
    options?: {
      installedClients?: typeof installedClients
      availableClients?: Array<{ name?: string; groups?: string[] }>
    }
  ) => {
    const clientsList = options?.installedClients ?? installedClients
    const client = clientsList.find((c) => c.client_type === clientType)

    if (!client) {
      throw new Error(`Client ${clientType} is not installed or available`)
    }

    const availableClients =
      options?.availableClients ?? (await getApiV1BetaClients()).data ?? []

    const currentClient = [...availableClients].find(
      (clientItem) => clientItem.name === clientType
    )
    const existingGroups = currentClient?.groups || []

    const newGroups = existingGroups.includes(groupName)
      ? existingGroups
      : [...existingGroups, groupName]

    await registerClient({
      body: {
        name: client.client_type,
        groups: newGroups,
      },
    })

    trackEvent(`Client ${clientType} registered`, {
      client: clientType,
      groups: newGroups,
      is_default_group: String(groupName === 'default'),
    })
  }

  const removeClientFromGroup = async (
    clientType: string,
    groupName: string,
    options?: {
      installedClients?: typeof installedClients
    }
  ) => {
    const clientsList = options?.installedClients ?? installedClients
    const client = clientsList.find((c) => c.client_type === clientType)

    if (!client) {
      throw new Error(`Client ${clientType} is not installed or available`)
    }

    await unregisterClient({ clientType, groupName })
    trackEvent(`Client ${clientType} unregistered`, {
      client: clientType,
      is_default_group: String(groupName === 'default'),
    })
  }

  const reconcileGroupClients = async (
    desiredValues: Record<string, boolean>,
    snapshot?: {
      groupName?: string
      installedClients: typeof installedClients
      defaultValues: Record<string, boolean>
    }
  ) => {
    const targetGroupName = snapshot?.groupName ?? groupName
    const clientsList = snapshot?.installedClients ?? installedClients
    const originalValues = snapshot?.defaultValues ?? defaultValues
    const changes = clientsList.reduce(
      (acc, client) => {
        const fieldName = getClientFieldName(client.client_type!)
        acc[client.client_type!] =
          desiredValues[fieldName] !== originalValues[fieldName]
        return acc
      },
      {} as Record<string, boolean>
    )

    const hasAdditions = clientsList.some((client) => {
      const clientType = client.client_type!
      return (
        changes[clientType] && desiredValues[getClientFieldName(clientType)]
      )
    })
    const availableClients = hasAdditions
      ? ((await getApiV1BetaClients()).data ?? [])
      : undefined

    let addedCount = 0
    let removedCount = 0

    for (const client of clientsList) {
      const clientType = client.client_type!
      if (!changes[clientType]) continue
      const fieldName = getClientFieldName(clientType)
      const isEnabled = desiredValues[fieldName]
      if (isEnabled) {
        await addClientToGroup(clientType, targetGroupName, {
          installedClients: clientsList,
          availableClients,
        })
        addedCount++
      } else {
        await removeClientFromGroup(clientType, targetGroupName, {
          installedClients: clientsList,
        })
        removedCount++
      }
    }

    const changesCount = addedCount + removedCount
    if (changesCount > 0) {
      trackEvent('Group clients updated', {
        is_default_group: String(targetGroupName === 'default'),
        changes_count: changesCount,
        added_count: addedCount,
        removed_count: removedCount,
      })
    }
  }

  return {
    installedClients,
    defaultValues,
    loadClientsSnapshot,
    reconcileGroupClients,
    addClientToGroup,
    removeClientFromGroup,
    getClientFieldName,
  }
}
