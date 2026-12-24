import { render, waitFor, screen } from '@testing-library/react'
import { it, expect, vi, describe, beforeEach } from 'vitest'
import { DialogFormRemoteMcp } from '../dialog-form-remote-mcp'
import userEvent from '@testing-library/user-event'
import { Dialog } from '@/common/components/ui/dialog'
import { recordRequests } from '@/common/mocks/node'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mockedGetApiV1BetaGroups } from '@/common/mocks/fixtures/groups/get'
import { mockedPostApiV1BetaWorkloads } from '@/common/mocks/fixtures/workloads/post'
import { mockedGetApiV1BetaWorkloadsByName } from '@/common/mocks/fixtures/workloads_name/get'
import { mockedPostApiV1BetaWorkloadsByNameEdit } from '@/common/mocks/fixtures/workloads_name_edit/post'
import { mockedGetApiV1BetaSecretsDefaultKeys } from '@/common/mocks/fixtures/secrets_default_keys/get'
import { mockedPostApiV1BetaSecretsDefaultKeys } from '@/common/mocks/fixtures/secrets_default_keys/post'
import { useCheckServerStatus } from '@/common/hooks/use-check-server-status'

vi.mock('@/common/hooks/use-check-server-status', () => ({
  useCheckServerStatus: vi.fn(),
}))

// Mock router hooks to avoid RouterProvider dependency
vi.mock('@tanstack/react-router', async () => {
  const actual = await vi.importActual('@tanstack/react-router')
  return {
    ...actual,
    useLocation: () => ({ pathname: '/' }),
  }
})

const mockUseCheckServerStatus = vi.mocked(useCheckServerStatus)

window.HTMLElement.prototype.hasPointerCapture = vi.fn()
window.HTMLElement.prototype.scrollIntoView = vi.fn()

const renderWithProviders = (component: React.ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: 0,
        staleTime: 0,
      },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>{component}</QueryClientProvider>
  )
}

const Wrapper = ({ children }: { children: React.ReactNode }) => (
  <Dialog open>{children}</Dialog>
)

beforeEach(() => {
  vi.clearAllMocks()

  mockedGetApiV1BetaGroups.override((data) => ({
    ...data,
    groups: [{ name: 'default', registered_clients: [] }],
  }))

  mockedPostApiV1BetaWorkloads.override(() => ({
    name: 'test-server',
    port: 0,
  }))

  mockedGetApiV1BetaSecretsDefaultKeys.override(() => ({
    keys: [{ key: 'SECRET_FROM_STORE' }],
  }))

  mockedPostApiV1BetaSecretsDefaultKeys.override(() => ({
    key: 'SECRET_FROM_STORE',
  }))

  mockUseCheckServerStatus.mockReturnValue({
    checkServerStatus: vi.fn(),
  })
})

describe('DialogFormRemoteMcp', () => {
  it('validates required fields and shows errors', async () => {
    const user = userEvent.setup({ delay: null })

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp isOpen closeDialog={vi.fn()} groupName="default" />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    await user.click(screen.getByRole('button', { name: 'Install server' }))

    await waitFor(() => {
      expect(
        screen.getByRole('textbox', {
          name: /server name/i,
        })
      ).toHaveAttribute('aria-invalid', 'true')
      expect(
        screen.getByRole('textbox', {
          name: /server url/i,
        })
      ).toHaveAttribute('aria-invalid', 'true')
      expect(screen.getByLabelText('Callback port')).toHaveAttribute(
        'aria-invalid',
        'false'
      )
    })
  })

  it('shows loading state when submitting', async () => {
    const user = userEvent.setup({ delay: null })
    const closeDialog = vi.fn()

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp
          isOpen
          closeDialog={closeDialog}
          groupName="default"
        />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    await user.type(
      screen.getByRole('textbox', { name: /server name/i }),
      'test-server'
    )
    await user.click(screen.getByLabelText('Transport'))
    await user.click(
      screen.getByRole('option', {
        name: /streamable http/i,
      })
    )
    await user.type(
      screen.getByRole('textbox', {
        name: /server url/i,
      }),
      'https://api.example.com/mcp'
    )
    await user.type(screen.getByLabelText('Callback port'), '8888')

    await user.click(screen.getByRole('button', { name: 'Install server' }))

    await waitFor(() => {
      expect(
        screen.getByText(/installing server|creating secrets/i)
      ).toBeInTheDocument()
    })

    // let the submission settle so its request doesn't leak into the next test
    await waitFor(() => {
      expect(closeDialog).toHaveBeenCalled()
    })
  })

  it('submit remote mcp', async () => {
    const user = userEvent.setup({ delay: null })
    const mockCheckServerStatus = vi.fn()
    const mockOnOpenChange = vi.fn()
    const rec = recordRequests()

    mockUseCheckServerStatus.mockReturnValue({
      checkServerStatus: mockCheckServerStatus,
    })

    mockedPostApiV1BetaWorkloads.override(() => ({
      name: 'test-remote-server',
      port: 0,
    }))

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp
          isOpen
          closeDialog={mockOnOpenChange}
          groupName="default"
        />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    await user.type(
      screen.getByRole('textbox', {
        name: /name/i,
      }),
      'test-remote-server'
    )

    await user.type(
      screen.getByRole('textbox', {
        name: /server url/i,
      }),
      'https://api.example.com/mcp'
    )

    expect(screen.getByLabelText('Authorization method')).toBeVisible()

    await user.type(screen.getByLabelText('Callback port'), '8888')
    await user.click(screen.getByRole('button', { name: 'Install server' }))

    await waitFor(() => {
      const workloadCall = rec.recordedRequests.find(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/workloads'
      )
      expect(workloadCall).toBeDefined()
      expect(workloadCall?.payload).toEqual(
        expect.objectContaining({
          url: 'https://api.example.com/mcp',
          name: 'test-remote-server',
          oauth_config: expect.objectContaining({
            authorize_url: '',
            callback_port: 8888,
            client_id: '',
            issuer: '',
            oauth_params: {},
            scopes: [],
            skip_browser: false,
            token_url: '',
            use_pkce: true,
          }),
          transport: 'streamable-http',
          group: 'default',
        })
      )
    })

    await waitFor(() => {
      expect(mockCheckServerStatus).toHaveBeenCalled()
      expect(mockOnOpenChange).toHaveBeenCalled()
    })
  })

  it('submits Issuer URL when auth type is OIDC', async () => {
    const user = userEvent.setup({ delay: null })
    const rec = recordRequests()

    mockedPostApiV1BetaWorkloads.override(() => ({
      name: 'issuer-enabled-server',
      port: 0,
    }))

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp isOpen closeDialog={vi.fn()} groupName="default" />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    await user.type(
      screen.getByRole('textbox', {
        name: /server name/i,
      }),
      'issuer-enabled-server'
    )

    await user.type(
      screen.getByRole('textbox', {
        name: /server url/i,
      }),
      'https://api.example.com/mcp'
    )

    await user.click(screen.getByLabelText('Authorization method'))
    await user.click(
      screen.getByRole('option', {
        name: 'OIDC',
      })
    )

    const issuerInput = screen.getByPlaceholderText(
      'e.g. https://auth.example.com/'
    )
    await user.clear(issuerInput)
    await user.type(issuerInput, 'https://issuer.example.com/oidc')

    const clientIdInput = screen.getByPlaceholderText(
      'e.g. 00000000-0000-0000-0000-000000000000'
    )
    await user.clear(clientIdInput)
    await user.type(clientIdInput, 'oidc-client-id')

    // Fill callback port for OIDC
    await user.type(screen.getByLabelText('Callback port'), '7777')

    await user.click(screen.getByRole('button', { name: 'Install server' }))

    await waitFor(() => {
      const workloadCall = rec.recordedRequests.find(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/workloads'
      )
      expect(workloadCall).toBeDefined()
      expect(workloadCall?.payload).toEqual(
        expect.objectContaining({
          name: 'issuer-enabled-server',
          url: 'https://api.example.com/mcp',
          transport: 'streamable-http',
          group: 'default',
          oauth_config: expect.objectContaining({
            issuer: 'https://issuer.example.com/oidc',
            callback_port: 7777,
            client_id: 'oidc-client-id',
            scopes: [],
          }),
        })
      )
    })
  })

  it('submits with Auto-discovered auth type (callback_port only)', async () => {
    const user = userEvent.setup({ delay: null })
    const rec = recordRequests()

    mockedPostApiV1BetaWorkloads.override(() => ({
      name: 'auto-discovered-server',
      port: 0,
    }))

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp isOpen closeDialog={vi.fn()} groupName="default" />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    await user.type(
      screen.getByRole('textbox', {
        name: /server name/i,
      }),
      'auto-discovered-server'
    )

    await user.type(
      screen.getByRole('textbox', {
        name: /server url/i,
      }),
      'https://api.example.com/mcp'
    )

    // Auto-discovered is the default, so just fill callback_port
    await user.type(screen.getByLabelText('Callback port'), '9999')

    // Verify issuer field is NOT visible for Auto-discovered
    expect(
      screen.queryByPlaceholderText('e.g. https://auth.example.com/')
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Install server' }))

    await waitFor(() => {
      const workloadCall = rec.recordedRequests.find(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/workloads'
      )
      expect(workloadCall).toBeDefined()
      expect(workloadCall?.payload).toEqual(
        expect.objectContaining({
          name: 'auto-discovered-server',
          url: 'https://api.example.com/mcp',
          transport: 'streamable-http',
          group: 'default',
          oauth_config: expect.objectContaining({
            callback_port: 9999,
          }),
        })
      )
    })
  })

  it('submits optional Resource URL under Auto-discovered auth', async () => {
    const user = userEvent.setup({ delay: null })
    const rec = recordRequests()

    mockedPostApiV1BetaWorkloads.override(() => ({
      name: 'port-forwarded-server',
      port: 0,
    }))

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp isOpen closeDialog={vi.fn()} groupName="default" />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    await user.type(
      screen.getByRole('textbox', { name: /server name/i }),
      'port-forwarded-server'
    )
    await user.type(
      screen.getByRole('textbox', { name: /server url/i }),
      'https://mcp.local.example:8443/mcp'
    )
    await user.type(
      screen.getByLabelText(/resource url/i),
      'https://mcp.example.com/mcp'
    )

    await user.click(screen.getByRole('button', { name: 'Install server' }))

    await waitFor(() => {
      const workloadCall = rec.recordedRequests.find(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/workloads'
      )
      expect(workloadCall).toBeDefined()
      expect(workloadCall?.payload).toEqual(
        expect.objectContaining({
          name: 'port-forwarded-server',
          url: 'https://mcp.local.example:8443/mcp',
          oauth_config: expect.objectContaining({
            resource: 'https://mcp.example.com/mcp',
          }),
        })
      )
    })
  })

  it('can cancel and close dialog', async () => {
    const user = userEvent.setup({ delay: null })
    const mockOnOpenChange = vi.fn()

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp
          isOpen
          closeDialog={mockOnOpenChange}
          groupName="default"
        />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(mockOnOpenChange).toHaveBeenCalled()
  })

  it('updates an existing remote server', async () => {
    const user = userEvent.setup({ delay: null })
    const rec = recordRequests()

    mockedGetApiV1BetaWorkloadsByName.override((data) => ({
      ...data,
      name: 'existing-server',
      url: 'https://old-api.example.com',
      transport: 'streamable-http',
      oauth_config: {
        callback_port: 8080,
        authorize_url: '',
        token_url: '',
        client_id: '',
        issuer: '',
        resource: 'https://mcp.example.com/mcp',
        scopes: [],
        skip_browser: false,
        use_pkce: true,
        oauth_params: {},
      },
      group: 'default',
    }))

    mockedPostApiV1BetaWorkloadsByNameEdit.override(() => ({
      name: 'existing-server',
      port: 0,
    }))

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp
          isOpen
          closeDialog={vi.fn()}
          groupName="default"
          serverToEdit="existing-server"
        />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /server url/i })).toHaveValue(
        'https://old-api.example.com'
      )
    })

    const urlInput = screen.getByRole('textbox', { name: /server url/i })
    await user.clear(urlInput)
    await user.type(urlInput, 'https://new-api.example.com')

    await user.click(screen.getByRole('button', { name: /update server/i }))

    await waitFor(() => {
      const editCall = rec.recordedRequests.find(
        (r) =>
          r.method === 'POST' &&
          r.pathname.includes('/workloads/') &&
          r.pathname.includes('/edit')
      )
      expect(editCall).toBeDefined()
      expect(editCall?.payload).toEqual(
        expect.objectContaining({
          name: 'existing-server',
          url: 'https://new-api.example.com',
          transport: 'streamable-http',
          oauth_config: expect.objectContaining({
            resource: 'https://mcp.example.com/mcp',
          }),
        })
      )
    })
  })

  it('re-saving a server with remote OAuth auth does not corrupt client_secret (issue #1821)', async () => {
    const user = userEvent.setup({ delay: null })
    const rec = recordRequests()

    mockedGetApiV1BetaWorkloadsByName.override((data) => ({
      ...data,
      name: 'github-remote',
      url: 'https://api.github.com/mcp',
      transport: 'streamable-http',
      oauth_config: {
        authorize_url: 'https://github.com/login/oauth/authorize',
        token_url: 'https://github.com/login/oauth/access_token',
        client_id: 'my-github-client-id',
        client_secret: {
          name: 'OAUTH_CLIENT_SECRET_GITHUB_REMOTE',
          target: 'oauth_secret',
        },
        callback_port: 8080,
      },
      group: 'default',
    }))

    mockedGetApiV1BetaSecretsDefaultKeys.override(() => ({
      keys: [{ key: 'OAUTH_CLIENT_SECRET_GITHUB_REMOTE' }],
    }))

    mockedPostApiV1BetaWorkloadsByNameEdit.override(() => ({
      name: 'github-remote',
      port: 0,
    }))

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp
          isOpen
          closeDialog={vi.fn()}
          groupName="default"
          serverToEdit="github-remote"
        />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    // Wait for the form to be populated with the existing server data
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /server url/i })).toHaveValue(
        'https://api.github.com/mcp'
      )
    })

    // Save without making any changes (the exact scenario in issue #1821)
    await user.click(screen.getByRole('button', { name: /update server/i }))

    await waitFor(() => {
      const editCall = rec.recordedRequests.find(
        (r) =>
          r.method === 'POST' &&
          r.pathname.includes('/workloads/') &&
          r.pathname.includes('/edit')
      )
      expect(editCall).toBeDefined()

      // The client_secret must reference the existing store key — not a re-created or corrupted one
      expect(editCall?.payload).toMatchObject({
        oauth_config: expect.objectContaining({
          client_secret: {
            name: 'OAUTH_CLIENT_SECRET_GITHUB_REMOTE',
            target: 'OAUTH_CLIENT_SECRET_GITHUB_REMOTE',
          },
        }),
      })
    })

    // No new secret must have been created — the secret already exists in the store
    const secretCreationRequests = rec.recordedRequests.filter(
      (r) =>
        r.method === 'POST' && r.pathname === '/api/v1beta/secrets/default/keys'
    )
    expect(secretCreationRequests).toHaveLength(0)
  })

  it('submits bearer token auth with correct oauth_config', async () => {
    const user = userEvent.setup({ delay: null })
    const rec = recordRequests()

    mockedPostApiV1BetaWorkloads.override(() => ({
      name: 'bearer-auth-server',
      port: 0,
    }))

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp isOpen closeDialog={vi.fn()} groupName="default" />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    await user.type(
      screen.getByRole('textbox', { name: /server name/i }),
      'bearer-auth-server'
    )

    await user.type(
      screen.getByRole('textbox', { name: /server url/i }),
      'https://api.example.com/mcp'
    )

    // Select Bearer Token auth type
    await user.click(screen.getByLabelText('Authorization method'))
    await user.click(screen.getByRole('option', { name: 'Bearer Token' }))

    // Wait for bearer token field and fill it
    const bearerTokenInput = await screen.findByPlaceholderText(
      'e.g. token_123_ABC_789_XYZ'
    )
    await user.type(bearerTokenInput, 'my-secret-bearer-token')

    const bearerTokenStoreName = 'SECRET_FROM_STORE'

    await user.click(screen.getByRole('button', { name: 'Install server' }))

    await waitFor(() => {
      const workloadCall = rec.recordedRequests.find(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/workloads'
      )
      expect(workloadCall).toBeDefined()
      expect(workloadCall?.payload).toEqual(
        expect.objectContaining({
          name: 'bearer-auth-server',
          url: 'https://api.example.com/mcp',
          transport: 'streamable-http',
          group: 'default',
          oauth_config: expect.objectContaining({
            bearer_token: {
              name: bearerTokenStoreName,
              target: bearerTokenStoreName,
            },
          }),
        })
      )
      // client_secret should be undefined for bearer auth
      expect(
        (workloadCall?.payload as { oauth_config: { client_secret?: unknown } })
          .oauth_config.client_secret
      ).toBeUndefined()
    })
  })

  it('resets secret key name to default when user types a new value after selecting from store', async () => {
    const user = userEvent.setup({ delay: null })

    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp isOpen closeDialog={vi.fn()} groupName="default" />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    // Fill required fields
    await user.type(
      screen.getByRole('textbox', { name: /server name/i }),
      'my-test-server'
    )
    await user.type(
      screen.getByRole('textbox', { name: /server url/i }),
      'https://api.example.com'
    )

    // Select OAuth2 auth type
    await user.click(screen.getByLabelText('Authorization method'))
    await user.click(screen.getByRole('option', { name: 'OAuth 2.0' }))

    // Wait for OAuth fields to appear and verify default secret name
    const secretNameInput =
      await screen.findByPlaceholderText('e.g. CLIENT_SECRET')
    expect(secretNameInput).toHaveValue('OAUTH_CLIENT_SECRET_MY_TEST_SERVER')

    // Select a secret from the store
    await user.click(
      screen.getByRole('combobox', { name: /use a secret from the store/i })
    )
    await user.click(screen.getByRole('option', { name: /secret_from_store/i }))

    // Wait for the secrets popover to close before interacting with the form
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Secrets store' })
      ).not.toBeInTheDocument()
    })

    // Verify secret name changed to the selected one
    await waitFor(() => {
      expect(secretNameInput).toHaveValue('SECRET_FROM_STORE')
    })

    // Now type a new value in the Value input
    const valueInput = screen.getByPlaceholderText(
      'e.g. secret_123_ABC_789_XYZ'
    )
    await user.type(valueInput, 'my-new-secret-value')

    // Verify secret name is reset to the default
    await waitFor(() => {
      expect(secretNameInput).toHaveValue('OAUTH_CLIENT_SECRET_MY_TEST_SERVER')
    })
  })

  it('syncs bearer token secret key name with server name when typing custom value', async () => {
    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp isOpen closeDialog={vi.fn()} groupName="default" />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    // Fill required fields
    await userEvent.type(
      screen.getByRole('textbox', { name: /server name/i }),
      'my-test-server'
    )
    await userEvent.type(
      screen.getByRole('textbox', { name: /server url/i }),
      'https://api.example.com'
    )

    // Select Bearer Token auth type
    await userEvent.click(screen.getByLabelText('Authorization method'))
    await userEvent.click(screen.getByRole('option', { name: 'Bearer Token' }))

    // Wait for bearer token fields to appear and verify default secret name
    const secretNameInput =
      await screen.findByPlaceholderText('e.g. BEARER_TOKEN')
    expect(secretNameInput).toHaveValue('BEARER_TOKEN_MY_TEST_SERVER')

    // Select a secret from the store
    await userEvent.click(
      screen.getByRole('combobox', { name: /use a secret from the store/i })
    )
    await userEvent.click(
      screen.getByRole('option', { name: /secret_from_store/i })
    )

    // Wait for the secrets popover to close before interacting with the form
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Secrets store' })
      ).not.toBeInTheDocument()
    })

    // Verify secret name changed to the selected one
    await waitFor(() => {
      expect(secretNameInput).toHaveValue('SECRET_FROM_STORE')
    })

    // Now clear and type a new custom value in the Value input
    const valueInput = screen.getByPlaceholderText('e.g. token_123_ABC_789_XYZ')
    await userEvent.clear(valueInput)
    await userEvent.type(valueInput, 'my-new-bearer-token')

    // Verify secret name is reset to the default (synced with server name)
    await waitFor(() => {
      expect(secretNameInput).toHaveValue('BEARER_TOKEN_MY_TEST_SERVER')
    })
  })

  it('updates bearer token secret key when server name changes after typing custom value', async () => {
    renderWithProviders(
      <Wrapper>
        <DialogFormRemoteMcp isOpen closeDialog={vi.fn()} groupName="default" />
      </Wrapper>
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeVisible()
    })

    // Fill required fields
    const serverNameInput = screen.getByRole('textbox', {
      name: /server name/i,
    })
    await userEvent.type(serverNameInput, 'my-test-server')
    await userEvent.type(
      screen.getByRole('textbox', { name: /server url/i }),
      'https://api.example.com'
    )

    // Select Bearer Token auth type
    await userEvent.click(screen.getByLabelText('Authorization method'))
    await userEvent.click(screen.getByRole('option', { name: 'Bearer Token' }))

    // Wait for bearer token fields to appear and verify default secret name
    const secretNameInput =
      await screen.findByPlaceholderText('e.g. BEARER_TOKEN')
    expect(secretNameInput).toHaveValue('BEARER_TOKEN_MY_TEST_SERVER')

    // Type a custom bearer token value
    const valueInput = screen.getByPlaceholderText('e.g. token_123_ABC_789_XYZ')
    await userEvent.type(valueInput, 'my-custom-token')

    // Verify secret name is synced with server name
    expect(secretNameInput).toHaveValue('BEARER_TOKEN_MY_TEST_SERVER')

    // Now modify the server name
    await userEvent.clear(serverNameInput)
    await userEvent.type(serverNameInput, 'new-server-name')

    // Verify secret name updates to reflect the new server name
    await waitFor(() => {
      expect(secretNameInput).toHaveValue('BEARER_TOKEN_NEW_SERVER_NAME')
    })
  })
})
