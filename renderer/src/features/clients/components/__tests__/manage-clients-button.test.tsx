import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { Suspense } from 'react'
import userEvent from '@testing-library/user-event'
import { HttpResponse } from 'msw'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ManageClientsButton } from '../manage-clients-button'
import { recordRequests } from '@/common/mocks/node'
import { PromptProvider } from '@/common/contexts/prompt/provider'
import { mockedGetApiV1BetaGroups } from '@/common/mocks/fixtures/groups/get'
import { mockedGetApiV1BetaDiscoveryClients } from '@/common/mocks/fixtures/discovery_clients/get'
import { mockedPostApiV1BetaClientsRegister } from '@/common/mocks/fixtures/clients_register/post'
import { mockedGetApiV1BetaClients } from '@/common/mocks/fixtures/clients/get'

// Use the shared request recorder from mocks/node.ts for consistency

describe('ManageClientsButton – BDD flows', () => {
  let queryClient: QueryClient

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
    vi.clearAllMocks()
  })

  const renderWithProviders = (props: { groupName: string }) =>
    render(
      <QueryClientProvider client={queryClient}>
        <PromptProvider>
          <Suspense fallback={null}>
            <ManageClientsButton {...props} />
          </Suspense>
        </PromptProvider>
      </QueryClientProvider>
    )

  it('enables multiple clients for a group', async () => {
    mockedGetApiV1BetaGroups.override((data) => ({
      ...data,
      groups: [{ name: 'default', registered_clients: [] }],
    }))

    mockedGetApiV1BetaDiscoveryClients.override((data) => ({
      ...data,
      clients: [
        { client_type: 'vscode', installed: true },
        { client_type: 'cursor', installed: true },
      ],
    }))

    mockedPostApiV1BetaClientsRegister.activateScenario('empty')

    mockedGetApiV1BetaClients.override(() => [])

    const rec = recordRequests()

    const user = userEvent.setup()
    renderWithProviders({ groupName: 'default' })
    await user.click(
      await screen.findByRole('button', { name: /manage clients/i })
    )

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          name: /manage clients/i,
        })
      ).toBeVisible()
    })
    await user.click(await screen.findByRole('switch', { name: 'vscode' }))
    await user.click(await screen.findByRole('switch', { name: /cursor/i }))
    await user.click(screen.getByRole('button', { name: /save/i }))

    await waitFor(() =>
      expect(
        rec.recordedRequests.filter(
          (r) =>
            r.pathname === '/api/v1beta/clients' &&
            (r.method === 'POST' || r.method === 'DELETE')
        )
      ).toHaveLength(2)
    )
    const snapshot = rec.recordedRequests
      .filter(
        (r) =>
          r.pathname === '/api/v1beta/clients' &&
          (r.method === 'POST' || r.method === 'DELETE')
      )
      .map(({ method, pathname, payload }) => ({
        method,
        path: pathname,
        body: payload,
      }))
    expect(snapshot).toEqual([
      {
        method: 'POST',
        path: '/api/v1beta/clients',
        body: { name: 'cursor', groups: ['default'] },
      },
      {
        method: 'POST',
        path: '/api/v1beta/clients',
        body: { name: 'vscode', groups: ['default'] },
      },
    ])
    // no-op: global recorder persists; we reset via recordRequests() per test
  })

  it('enables a single client when none are enabled (clients API returns null)', async () => {
    // Given: no clients are registered in the group
    mockedGetApiV1BetaGroups.override((data) => ({
      ...data,
      groups: [{ name: 'default', registered_clients: [] }],
    }))

    mockedGetApiV1BetaDiscoveryClients.override((data) => ({
      ...data,
      clients: [
        { client_type: 'vscode', installed: true },
        { client_type: 'cursor', installed: true },
        { client_type: 'claude-code', installed: true },
      ],
    }))

    mockedPostApiV1BetaClientsRegister.activateScenario('empty')

    // Simulate backend returning clients with empty groups
    mockedGetApiV1BetaClients.override(() => [
      { name: 'vscode', groups: [] },
      { name: 'cursor', groups: [] },
      { name: 'claude-code', groups: [] },
    ])

    const rec = recordRequests()

    // When: the user enables only VS Code and saves
    const user = userEvent.setup()
    renderWithProviders({ groupName: 'default' })
    await user.click(
      await screen.findByRole('button', { name: /manage clients/i })
    )
    await user.click(await screen.findByRole('switch', { name: 'vscode' }))
    await user.click(await screen.findByRole('button', { name: /save/i }))

    // Then: exactly one POST registration should be sent
    await waitFor(() =>
      expect(
        rec.recordedRequests.filter(
          (r) =>
            r.pathname === '/api/v1beta/clients' &&
            (r.method === 'POST' || r.method === 'DELETE')
        )
      ).toHaveLength(1)
    )
    const snapshot = rec.recordedRequests
      .filter(
        (r) =>
          r.pathname === '/api/v1beta/clients' &&
          (r.method === 'POST' || r.method === 'DELETE')
      )
      .map(({ method, pathname, payload }) => ({
        method,
        path: pathname,
        body: payload,
      }))
    expect(snapshot).toEqual([
      {
        method: 'POST',
        path: '/api/v1beta/clients',
        body: { name: 'vscode', groups: ['default'] },
      },
    ])
    // no-op
  })

  it('disables clients from a group', async () => {
    mockedGetApiV1BetaGroups.override((data) => ({
      ...data,
      groups: [
        {
          name: 'default',
          registered_clients: ['vscode', 'cursor', 'claude-code'],
        },
      ],
    }))

    mockedGetApiV1BetaDiscoveryClients.override((data) => ({
      ...data,
      clients: [
        { client_type: 'vscode', installed: true },
        { client_type: 'cursor', installed: true },
        { client_type: 'claude-code', installed: true },
      ],
    }))

    mockedPostApiV1BetaClientsRegister.activateScenario('empty')

    const rec = recordRequests()

    const user = userEvent.setup()
    renderWithProviders({ groupName: 'default' })
    await user.click(
      await screen.findByRole('button', { name: /manage clients/i })
    )
    await user.click(await screen.findByRole('switch', { name: 'cursor' }))
    await user.click(await screen.findByRole('switch', { name: 'claude-code' }))
    await user.click(await screen.findByRole('button', { name: /save/i }))

    await waitFor(() =>
      expect(
        rec.recordedRequests.filter(
          (r) =>
            r.method === 'DELETE' &&
            r.pathname.startsWith('/api/v1beta/clients')
        )
      ).toHaveLength(2)
    )
    const snapshot = rec.recordedRequests
      .filter(
        (r) =>
          r.method === 'DELETE' && r.pathname.startsWith('/api/v1beta/clients')
      )
      .map(({ method, pathname }) => ({ method, path: pathname }))
    expect(snapshot).toEqual([
      {
        method: 'DELETE',
        path: '/api/v1beta/clients/claude-code/groups/default',
      },
      { method: 'DELETE', path: '/api/v1beta/clients/cursor/groups/default' },
    ])
    // no-op
  })

  it('handles mixed enable and disable changes', async () => {
    mockedGetApiV1BetaGroups.override((data) => ({
      ...data,
      groups: [{ name: 'default', registered_clients: ['vscode', 'cursor'] }],
    }))

    mockedGetApiV1BetaDiscoveryClients.override((data) => ({
      ...data,
      clients: [
        { client_type: 'vscode', installed: true },
        { client_type: 'cursor', installed: true },
        { client_type: 'claude-code', installed: true },
      ],
    }))

    mockedPostApiV1BetaClientsRegister.activateScenario('empty')

    mockedGetApiV1BetaClients.override(() => [
      { name: 'vscode', groups: ['default'] },
      { name: 'cursor', groups: ['default'] },
      { name: 'claude-code', groups: [] },
    ])

    const rec = recordRequests()

    const user = userEvent.setup()
    renderWithProviders({ groupName: 'default' })
    await user.click(
      await screen.findByRole('button', { name: /manage clients/i })
    )
    await user.click(await screen.findByRole('switch', { name: 'vscode' }))
    await user.click(await screen.findByRole('switch', { name: 'claude-code' }))
    await user.click(await screen.findByRole('button', { name: /save/i }))

    await waitFor(() => {
      const calls = rec.recordedRequests
        .filter((r) => r.pathname.startsWith('/api/v1beta/clients'))
        .map((r) => r.method)
      expect(calls.includes('DELETE')).toBe(true)
      expect(calls.includes('POST')).toBe(true)
    })
    const snapshot = rec.recordedRequests
      .filter(
        (r) =>
          r.pathname.startsWith('/api/v1beta/clients') &&
          (r.method === 'POST' || r.method === 'DELETE') &&
          r.pathname !== '/api/v1beta/clients/register'
      )
      .map(({ method, pathname, payload }) => ({
        method,
        path: pathname,
        body: payload,
      }))
    // clients are reconciled in alphabetical order
    expect(snapshot).toEqual([
      {
        method: 'POST',
        path: '/api/v1beta/clients',
        body: { name: 'claude-code', groups: ['default'] },
      },
      {
        method: 'DELETE',
        path: '/api/v1beta/clients/vscode/groups/default',
        body: undefined,
      },
    ])
    // no-op
  })

  it('makes no calls when nothing changes', async () => {
    mockedGetApiV1BetaGroups.override((data) => ({
      ...data,
      groups: [{ name: 'default', registered_clients: ['vscode', 'cursor'] }],
    }))

    mockedGetApiV1BetaDiscoveryClients.override((data) => ({
      ...data,
      clients: [
        { client_type: 'vscode', installed: true },
        { client_type: 'cursor', installed: true },
      ],
    }))

    mockedGetApiV1BetaClients.override(() => [
      { name: 'vscode', groups: ['default'] },
      { name: 'cursor', groups: ['default'] },
    ])

    const rec = recordRequests()

    const user = userEvent.setup()
    renderWithProviders({ groupName: 'default' })
    await user.click(
      await screen.findByRole('button', { name: /manage clients/i })
    )
    await user.click(await screen.findByRole('button', { name: /save/i }))

    await waitFor(() => {
      expect(
        rec.recordedRequests.filter(
          (r) =>
            r.pathname === '/api/v1beta/clients' &&
            (r.method === 'POST' || r.method === 'DELETE')
        )
      ).toEqual([])
    })
  })

  it('cancels without issuing API calls', async () => {
    mockedGetApiV1BetaGroups.override((data) => ({
      ...data,
      groups: [{ name: 'default', registered_clients: [] }],
    }))

    mockedGetApiV1BetaDiscoveryClients.override((data) => ({
      ...data,
      clients: [
        { client_type: 'vscode', installed: true },
        { client_type: 'cursor', installed: true },
      ],
    }))

    const rec = recordRequests()

    const user = userEvent.setup()
    renderWithProviders({ groupName: 'default' })
    await user.click(
      await screen.findByRole('button', { name: /manage clients/i })
    )
    await user.click(await screen.findByRole('button', { name: /cancel/i }))

    await new Promise((r) => setTimeout(r, 10))
    expect(
      rec.recordedRequests.filter(
        (r) =>
          r.pathname.startsWith('/api/v1beta/clients') &&
          (r.method === 'POST' || r.method === 'DELETE')
      )
    ).toEqual([])
    // no-op
  })

  it('re-enables button when returning to a group after switching away mid-discovery', async () => {
    mockedGetApiV1BetaGroups.override((data) => ({
      ...data,
      groups: [
        { name: 'group-a', registered_clients: [] },
        { name: 'group-b', registered_clients: [] },
      ],
    }))

    let resolveDiscovery: (() => void) | undefined
    let callCount = 0
    mockedGetApiV1BetaDiscoveryClients.overrideHandler(async () => {
      callCount += 1
      if (callCount === 1) {
        await new Promise<void>((resolve) => {
          resolveDiscovery = resolve
        })
      }
      return HttpResponse.json({
        clients: [{ client_type: 'vscode', installed: true }],
      })
    })

    const user = userEvent.setup()
    const { rerender } = renderWithProviders({ groupName: 'group-a' })

    const button = await screen.findByRole('button', {
      name: /manage clients/i,
    })
    await user.click(button)
    expect(button).toBeDisabled()

    // Switch to group-b before discovery completes
    rerender(
      <QueryClientProvider client={queryClient}>
        <PromptProvider>
          <Suspense fallback={null}>
            <ManageClientsButton groupName="group-b" />
          </Suspense>
        </PromptProvider>
      </QueryClientProvider>
    )
    expect(
      screen.getByRole('button', { name: /manage clients/i })
    ).toBeEnabled()

    // Let group-a's discarded discovery finish while on group-b
    resolveDiscovery?.()
    await new Promise((r) => setTimeout(r, 10))
    expect(
      screen.queryByRole('heading', { name: /manage clients/i })
    ).not.toBeInTheDocument()

    // Return to group-a — button must be enabled and clickable again
    rerender(
      <QueryClientProvider client={queryClient}>
        <PromptProvider>
          <Suspense fallback={null}>
            <ManageClientsButton groupName="group-a" />
          </Suspense>
        </PromptProvider>
      </QueryClientProvider>
    )
    const buttonAgain = screen.getByRole('button', {
      name: /manage clients/i,
    })
    expect(buttonAgain).toBeEnabled()
    await user.click(buttonAgain)

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /manage clients/i })
      ).toBeVisible()
    })
  })
})
