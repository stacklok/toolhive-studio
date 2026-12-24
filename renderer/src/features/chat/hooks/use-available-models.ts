import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { useMemo } from 'react'
import type { ChatProvider } from '../types'
import { hasValidCredentials } from '../lib/utils'

export const CHAT_PROVIDERS_QUERY_KEY = ['chat', 'providers'] as const
const CHAT_PROVIDERS_STALE_TIME_MS = 30 * 1000

/**
 * Shared raw provider discovery query so `useAvailableModels` and
 * `useChatSettings` coalesce cold-cache mounts into a single `getProviders()`
 * IPC call while still deriving their own distinct shapes.
 */
export function fetchChatProviders(
  queryClient: QueryClient
): Promise<ChatProvider[]> {
  return queryClient.fetchQuery({
    queryKey: CHAT_PROVIDERS_QUERY_KEY,
    queryFn: () => window.electronAPI.chat.getProviders(),
    staleTime: CHAT_PROVIDERS_STALE_TIME_MS,
  })
}

interface AvailableProvider extends ChatProvider {
  hasCredentials: boolean
}

export function useAvailableModels() {
  const queryClient = useQueryClient()
  const { data: availableProviders = [], isLoading } = useQuery<
    AvailableProvider[]
  >({
    queryKey: ['chat', 'availableModels'],
    queryFn: async () => {
      const providers = await fetchChatProviders(queryClient)

      const providersWithCredentials = await Promise.all(
        providers.map(async (provider) => {
          try {
            const settings = await window.electronAPI.chat.getSettings(
              provider.id
            )

            return {
              ...provider,
              hasCredentials: hasValidCredentials(settings),
            }
          } catch {
            return {
              ...provider,
              hasCredentials: false,
            }
          }
        })
      )

      return providersWithCredentials
    },
    staleTime: 30 * 1000,
    refetchOnWindowFocus: true,
  })

  const providersWithCredentials = useMemo(
    () => availableProviders.filter((provider) => provider.hasCredentials),
    [availableProviders]
  )

  return {
    availableProviders,
    providersWithCredentials,
    isLoading,
  }
}
