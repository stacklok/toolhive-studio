import { act, renderHook, waitFor } from '@testing-library/react'
import { vi, describe, it, expect, beforeEach } from 'vitest'
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import React, { type ReactNode } from 'react'
import { useAppVersion } from '../use-app-version'

const mockGetAppVersion = vi.fn()
const mockIsOfficialReleaseBuild = vi.fn()
const mockGetCliStatus = vi.fn()

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })

  return function Wrapper({ children }: { children: ReactNode }) {
    return React.createElement(
      QueryClientProvider,
      { client: queryClient },
      children
    )
  }
}

function mockCliStatus(cliVersion: string | null) {
  return {
    isManaged: true,
    cliPath: '/home/user/.toolhive/bin/thv',
    cliVersion,
    installMethod: 'symlink' as const,
    symlinkTarget: '/app/resources/bin/thv',
    isValid: true,
    lastValidated: new Date().toISOString(),
  }
}

describe('useAppVersion', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    window.electronAPI.getAppVersion = mockGetAppVersion
    window.electronAPI.isOfficialReleaseBuild = mockIsOfficialReleaseBuild
    window.electronAPI.cliAlignment = {
      getStatus: mockGetCliStatus,
    } as unknown as typeof window.electronAPI.cliAlignment

    mockGetAppVersion.mockResolvedValue({
      currentVersion: '1.0.0',
      latestVersion: '1.0.0',
      isNewVersionAvailable: false,
    })
    mockIsOfficialReleaseBuild.mockResolvedValue(true)
  })

  it('sources toolhiveVersion from the detected CLI version', async () => {
    mockGetCliStatus.mockResolvedValue(mockCliStatus('0.1.39'))

    const { result } = renderHook(() => useAppVersion(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.toolhiveVersion).toBe('0.1.39')
  })

  it('falls back to "Unknown" when the CLI version cannot be detected', async () => {
    mockGetCliStatus.mockResolvedValue(mockCliStatus(null))

    const { result } = renderHook(() => useAppVersion(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.toolhiveVersion).toBe('Unknown')
  })

  it('falls back to "Unknown" when the CLI status query fails', async () => {
    mockGetCliStatus.mockRejectedValue(new Error('IPC failure'))

    const { result } = renderHook(() => useAppVersion(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.toolhiveVersion).toBe('Unknown')
  })

  it('skips focus refetch within 5 minutes and refreshes update badge on focus once stale', async () => {
    vi.useFakeTimers()
    try {
      mockGetCliStatus.mockResolvedValue(mockCliStatus('0.1.39'))
      mockGetAppVersion
        .mockResolvedValueOnce({
          currentVersion: '1.0.0',
          latestVersion: '1.0.0',
          isNewVersionAvailable: false,
        })
        .mockResolvedValueOnce({
          currentVersion: '1.0.0',
          latestVersion: '1.1.0',
          isNewVersionAvailable: true,
        })

      const { result } = renderHook(() => useAppVersion(), {
        wrapper: createWrapper(),
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(result.current.data?.isNewVersionAvailable).toBe(false)
      expect(mockGetAppVersion).toHaveBeenCalledTimes(1)

      // Focusing within the 5-minute staleTime does not refetch
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000)
        focusManager.setFocused(false)
        focusManager.setFocused(true)
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(mockGetAppVersion).toHaveBeenCalledTimes(1)

      // Focusing after the 5-minute staleTime refreshes the update badge
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5 * 60_000)
        focusManager.setFocused(false)
        focusManager.setFocused(true)
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(mockGetAppVersion).toHaveBeenCalledTimes(2)
      expect(result.current.data?.isNewVersionAvailable).toBe(true)
    } finally {
      focusManager.setFocused(undefined)
      vi.useRealTimers()
    }
  })
})
