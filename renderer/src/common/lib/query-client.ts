import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Execute queries even when it detects offline state
      networkMode: 'always',
      // Desktop app users frequently Cmd/Alt-Tab between IDEs and Studio;
      // avoid firing global IPC + backend refetch storms on every window focus.
      // Queries that specifically want focus refetch opt in explicitly.
      refetchOnWindowFocus: false,
    },
    mutations: {
      // Execute mutations (POST/PUT/DELETE) even when it detects offline state
      networkMode: 'always',
    },
  },
})
