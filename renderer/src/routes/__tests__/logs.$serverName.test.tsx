import { screen, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { LogsPage } from '@/features/mcp-servers/sub-pages/logs-page'
import { createTestRouter } from '@/common/test/create-test-router'
import { renderRoute } from '@/common/test/render-route'
import userEvent from '@testing-library/user-event'
import { getMockLogs } from '@/common/mocks/customHandlers'

describe('Logs Route', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  const testCases = [
    {
      serverName: 'postgres-db',
      groupName: 'default',
      description: 'simple server name',
    },
    {
      serverName: 'vscode-server',
      groupName: 'production',
      description: 'server name with hyphens',
    },
    {
      serverName: 'github',
      groupName: 'research',
      description: 'server name with numbers',
    },
  ]

  testCases.forEach(({ serverName, groupName, description }) => {
    it(`displays server name as header for ${description}`, async () => {
      const router = createTestRouter(LogsPage, '/logs/$groupName/$serverName')
      router.navigate({
        to: '/logs/$groupName/$serverName',
        params: { serverName, groupName },
      })
      renderRoute(router)

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: serverName })).toBeVisible()
      })
    })

    it(`has a back button that navigates to correct group for ${description}`, async () => {
      const router = createTestRouter(LogsPage, '/logs/$groupName/$serverName')
      router.navigate({
        to: '/logs/$groupName/$serverName',
        params: { serverName, groupName },
      })
      renderRoute(router)

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: serverName })).toBeVisible()
      })

      const backButton = screen.getByRole('button', { name: /back/i })
      expect(backButton).toBeVisible()
      expect(backButton.closest('a')).toHaveAttribute(
        'href',
        `/group/${groupName}`
      )

      await userEvent.click(backButton)

      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/group/${groupName}`)
      })
    })

    it(`filters logs when searching for ${description}`, async () => {
      const router = createTestRouter(LogsPage, '/logs/$groupName/$serverName')
      router.navigate({
        to: '/logs/$groupName/$serverName',
        params: { serverName, groupName },
      })
      renderRoute(router)

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: serverName })).toBeVisible()
      })

      await waitFor(() => {
        expect(screen.queryByTestId('skeleton-logs')).not.toBeInTheDocument()
      })

      expect(
        screen.queryByText(/server .* started successfully/i)
      ).toBeVisible()

      const search = screen.getByPlaceholderText('Search log')
      await userEvent.type(search, 'database')

      expect(screen.queryAllByRole('mark', { name: /database/i })).toHaveLength(
        2
      )
      expect(screen.getByText(/connection established/i)).toBeVisible()
      expect(
        screen.queryByText(/server .* started successfully/i)
      ).not.toBeInTheDocument()

      await userEvent.clear(search)

      expect(
        screen.queryByText(/server .* started successfully/i)
      ).toBeVisible()
    })
  })

  it('handles empty logs response gracefully', async () => {
    const serverName = 'empty-logs-server'
    const groupName = 'default'
    const router = createTestRouter(LogsPage, '/logs/$groupName/$serverName')
    router.navigate({
      to: '/logs/$groupName/$serverName',
      params: { serverName, groupName },
    })
    renderRoute(router)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: serverName })).toBeVisible()
    })

    await waitFor(() => {
      expect(screen.queryByTestId('skeleton-logs')).not.toBeInTheDocument()
    })

    expect(screen.getByText('No logs available')).toBeVisible()
  })

  it('refreshes logs when refresh button is clicked', async () => {
    const serverName = 'postgres-db'
    const groupName = 'default'
    const router = createTestRouter(LogsPage, '/logs/$groupName/$serverName')
    router.navigate({
      to: '/logs/$groupName/$serverName',
      params: { serverName, groupName },
    })
    renderRoute(router)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: serverName })).toBeVisible()
    })

    expect(screen.queryByText(/.*new log entry.*/i)).not.toBeInTheDocument()

    getMockLogs.mockReturnValueOnce(
      '[2025-06-09 15:30:00] INFO: New log entry that just appeared'
    )

    const refreshButton = screen.getByRole('button', { name: /refresh/i })
    expect(refreshButton).toBeVisible()
    await userEvent.click(refreshButton)

    await waitFor(() => {
      expect(screen.getByText(/.*new log entry.*/i)).toBeVisible()
    })
  })

  it('virtualizes large logs, scrolls to late lines, searches, and copies all filtered lines', async () => {
    const clientHeightSpy = vi
      .spyOn(Element.prototype, 'clientHeight', 'get')
      .mockReturnValue(600)
    const clientWidthSpy = vi
      .spyOn(Element.prototype, 'clientWidth', 'get')
      .mockReturnValue(800)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const lines = Array.from(
      { length: 250 },
      (_, i) =>
        `[2025-06-09 15:00:${String(i % 60).padStart(2, '0')}] INFO: line-${i + 1}${i === 249 ? ' unique-tail-marker' : ''}`
    )
    getMockLogs.mockReturnValueOnce(lines.join('\n'))

    try {
      const router = createTestRouter(LogsPage, '/logs/$groupName/$serverName')
      router.navigate({
        to: '/logs/$groupName/$serverName',
        params: { serverName: 'postgres-db', groupName: 'default' },
      })
      renderRoute(router)

      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: /copy logs/i })
        ).not.toBeDisabled()
      })

      // First lines render while line 250 is outside the virtualized window
      await waitFor(() => {
        expect(screen.getByText(/line-1\b/)).toBeVisible()
      })
      expect(screen.queryByText(/unique-tail-marker/)).not.toBeInTheDocument()

      // Copy logs copies all 250 filtered lines even when virtualized
      await userEvent.click(screen.getByRole('button', { name: /copy logs/i }))
      expect(writeText).toHaveBeenCalledWith(lines.join('\n'))

      // Scrolling to the bottom mounts the late line
      const scrollContainer = screen
        .getByText(/line-1\b/)
        .closest('.overflow-auto')!
      Object.defineProperty(scrollContainer, 'scrollTop', {
        value: 5200,
        writable: true,
        configurable: true,
      })
      scrollContainer.dispatchEvent(new Event('scroll'))
      await waitFor(() => {
        expect(screen.getByText(/unique-tail-marker/)).toBeVisible()
      })

      // Searching reaches the late line cleanly
      const search = screen.getByPlaceholderText('Search log')
      await userEvent.type(search, 'unique-tail-marker')
      expect(screen.getByText(/line-250/)).toBeVisible()
    } finally {
      clientHeightSpy.mockRestore()
      clientWidthSpy.mockRestore()
    }
  })
})
