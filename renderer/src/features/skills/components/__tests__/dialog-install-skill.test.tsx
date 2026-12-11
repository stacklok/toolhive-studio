import { render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi, describe, beforeEach } from 'vitest'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { DialogInstallSkill } from '../dialog-install-skill'
import { recordRequests } from '@/common/mocks/node'
import { mockedGetApiV1BetaDiscoveryClients } from '@/common/mocks/fixtures/discovery_clients/get'
import { mockedPostApiV1BetaSkills } from '@/common/mocks/fixtures/skills/post'
import { HttpResponse } from 'msw'

const renderWithProviders = (component: React.ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: 0 },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>{component}</QueryClientProvider>
  )
}

beforeEach(() => {
  // Default: no installed clients so we get the empty state for clients field
  mockedGetApiV1BetaDiscoveryClients.activateScenario('empty')
})

describe('DialogInstallSkill', () => {
  it('renders all form fields', async () => {
    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    expect(
      screen.getByRole('heading', { name: /install skill/i })
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/name or reference/i)).toBeInTheDocument()
    expect(screen.getByText(/scope/i)).toBeInTheDocument()
    expect(screen.getAllByText(/clients/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/version/i)).toBeInTheDocument()
  })

  it('shows a tooltip explaining User vs Project scope', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    const scopeLabel = screen.getByText(/scope/i).closest('div')
    const tooltipIcon = within(scopeLabel!).getByTestId('tooltip-info-icon')
    expect(tooltipIcon).toHaveAttribute('aria-label', 'More info')

    await user.hover(tooltipIcon)

    await waitFor(() => {
      const tooltip = screen.getByRole('tooltip')
      expect(tooltip).toHaveTextContent(/installed globally in your home/i)
      expect(tooltip).toHaveTextContent(/installed in the root of a specific/i)
    })
  })

  it('prefills name from defaultReference prop', () => {
    renderWithProviders(
      <DialogInstallSkill
        open
        onOpenChange={vi.fn()}
        defaultReference="ghcr.io/org/skill:v1"
      />
    )

    expect(screen.getByLabelText(/name or reference/i)).toHaveValue(
      'ghcr.io/org/skill:v1'
    )
  })

  it('shows validation error when name is empty', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(
        screen.getByText(/name or reference is required/i)
      ).toBeInTheDocument()
    })
  })

  it('sends POST to /api/v1beta/skills without clients when none selected', async () => {
    const user = userEvent.setup()
    const rec = recordRequests()

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    // The name field auto-splits a tagged reference into name + version on
    // blur, so submitting "ghcr.io/org/skill:v1" should send them separately.
    await user.type(
      screen.getByLabelText(/name or reference/i),
      'ghcr.io/org/skill:v1'
    )
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      const postCall = rec.recordedRequests.find(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills'
      )
      expect(postCall).toBeDefined()
      expect(postCall?.payload).toMatchObject({
        name: 'ghcr.io/org/skill',
        scope: 'user',
        version: 'v1',
      })
      expect(postCall?.payload).not.toHaveProperty('clients')
    })
  })

  it('sends clients array when specific clients are checked', async () => {
    // Suppress React 19 + Radix "suspended inside act" warning during dropdown close
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    const rec = recordRequests()
    mockedGetApiV1BetaDiscoveryClients.reset()

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText(/name or reference/i), 'my-skill')

    // Wait for clients dropdown to appear, open it, and select two clients
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /select clients/i })
      ).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /select clients/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('menuitemcheckbox', { name: 'claude-code' })
      ).toBeInTheDocument()
    })

    await user.click(
      screen.getByRole('menuitemcheckbox', { name: 'claude-code' })
    )
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'opencode' }))

    // Radix traps focus in the dropdown and sets pointer-events:none on the
    // dialog, so submit the form via keyboard instead of clicking Install
    await user.keyboard('{Escape}')
    // Wait for dropdown to close and dialog to regain pointer events
    await waitFor(() => {
      expect(screen.queryByRole('menuitemcheckbox')).not.toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      const postCall = rec.recordedRequests.find(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills'
      )
      expect(postCall).toBeDefined()
      expect(postCall?.payload).toMatchObject({
        name: 'my-skill',
        scope: 'user',
        clients: expect.arrayContaining(['claude-code', 'opencode']),
      })
      expect((postCall?.payload as { clients: string[] }).clients).toHaveLength(
        2
      )
    })

    consoleSpy.mockRestore()
  })

  it('shows project_root field only when scope is "project"', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    expect(screen.queryByText(/project root/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: /scope/i }))
    await user.click(screen.getByRole('option', { name: /project/i }))

    await waitFor(() => {
      expect(screen.getByText(/project root/i)).toBeInTheDocument()
    })
  })

  it('requires project_root when scope is "project"', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText(/name or reference/i), 'my-skill')

    await user.click(screen.getByRole('combobox', { name: /scope/i }))
    await user.click(screen.getByRole('option', { name: /project/i }))

    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(
        screen.getByText(/project root is required for project scope/i)
      ).toBeInTheDocument()
    })
  })

  it('native folder picker sets project_root', async () => {
    const user = userEvent.setup()
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue('/my/project')

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('combobox', { name: /scope/i }))
    await user.click(screen.getByRole('option', { name: /project/i }))

    await waitFor(() => {
      expect(screen.getByText(/project root/i)).toBeInTheDocument()
    })

    await user.click(
      screen.getByRole('button', { name: /browse for project folder/i })
    )

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/select project folder/i)).toHaveValue(
        '/my/project'
      )
    })
  })

  it('renders dropdown items for each skill-supporting client when clients are available', async () => {
    const user = userEvent.setup()
    mockedGetApiV1BetaDiscoveryClients.reset()

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /select clients/i })
      ).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /select clients/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('menuitemcheckbox', { name: 'claude-code' })
      ).toBeInTheDocument()
      expect(
        screen.getByRole('menuitemcheckbox', { name: 'opencode' })
      ).toBeInTheDocument()
      expect(
        screen.getByRole('menuitemcheckbox', { name: 'codex' })
      ).toBeInTheDocument()
    })
  })

  it('shows only clients that support skills in the dropdown', async () => {
    const user = userEvent.setup()
    mockedGetApiV1BetaDiscoveryClients.reset()

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /select clients/i })
      ).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /select clients/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('menuitemcheckbox', { name: 'claude-code' })
      ).toBeInTheDocument()
    })

    // Installed clients without supports_skills should NOT appear
    expect(
      screen.queryByRole('menuitemcheckbox', { name: 'cline' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('menuitemcheckbox', { name: 'cursor' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('menuitemcheckbox', { name: 'vscode' })
    ).not.toBeInTheDocument()
  })

  it('shows empty state message when no skill-supporting clients are detected', async () => {
    // beforeEach already activates 'empty' scenario
    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await waitFor(() => {
      expect(
        screen.getByText(/no skill-supporting clients detected/i)
      ).toBeInTheDocument()
    })
  })

  it('shows "all detected clients" placeholder when no clients are selected', async () => {
    mockedGetApiV1BetaDiscoveryClients.reset()

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /select clients/i })
      ).toHaveTextContent(/all detected clients/i)
    })
  })

  it('shows error alert inside the dialog when install fails', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkills.activateScenario('server-error')

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText(/name or reference/i), 'my-skill')
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('clears the error alert when the dialog is closed', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkills.activateScenario('server-error')

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText(/name or reference/i), 'my-skill')
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    // Cancel runs handleClose which clears the error
    await user.click(screen.getByRole('button', { name: /cancel/i }))

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  it('calls onOpenChange(false) after successful install', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()

    renderWithProviders(<DialogInstallSkill open onOpenChange={onOpenChange} />)

    await user.type(screen.getByLabelText(/name or reference/i), 'my-skill')
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })
  })

  it('splits a tagged reference into name + version on blur', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    const nameInput = screen.getByLabelText(/name or reference/i)
    const versionInput = screen.getByPlaceholderText('e.g. v1.0.0')

    await user.type(nameInput, 'ghcr.io/org/skill:v1.2.3')
    await user.tab()

    await waitFor(() => {
      expect(nameInput).toHaveValue('ghcr.io/org/skill')
      expect(versionInput).toHaveValue('v1.2.3')
    })
  })

  it('splits a digested reference into name + sha256 version on blur', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    const nameInput = screen.getByLabelText(/name or reference/i)
    const versionInput = screen.getByPlaceholderText('e.g. v1.0.0')

    await user.type(nameInput, 'ghcr.io/org/skill@sha256:deadbeef')
    await user.tab()

    await waitFor(() => {
      expect(nameInput).toHaveValue('ghcr.io/org/skill')
      expect(versionInput).toHaveValue('sha256:deadbeef')
    })
  })

  it('does not overwrite a version the user already typed', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    const nameInput = screen.getByLabelText(/name or reference/i)
    const versionInput = screen.getByPlaceholderText('e.g. v1.0.0')

    await user.type(versionInput, 'v9.9.9')
    await user.type(nameInput, 'ghcr.io/org/skill:v1.2.3')
    await user.tab()

    await waitFor(() => {
      expect(nameInput).toHaveValue('ghcr.io/org/skill')
      expect(versionInput).toHaveValue('v9.9.9')
    })
  })

  it('leaves a bare reference (no tag/digest) untouched on blur', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    const nameInput = screen.getByLabelText(/name or reference/i)
    const versionInput = screen.getByPlaceholderText('e.g. v1.0.0')

    await user.type(nameInput, 'ghcr.io/org/skill')
    await user.tab()

    await waitFor(() => {
      expect(nameInput).toHaveValue('ghcr.io/org/skill')
      expect(versionInput).toHaveValue('')
    })
  })

  it('overwrites a prefilled (non-dirty) version when a new tagged reference is pasted', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <DialogInstallSkill
        open
        onOpenChange={vi.fn()}
        defaultReference="ghcr.io/org/skill"
        defaultVersion="v1.0.0"
      />
    )

    const nameInput = screen.getByLabelText(/name or reference/i)
    const versionInput = screen.getByPlaceholderText('e.g. v1.0.0')
    expect(versionInput).toHaveValue('v1.0.0')

    await user.clear(nameInput)
    await user.type(nameInput, 'ghcr.io/org/skill:v9.9.9')
    await user.tab()

    await waitFor(() => {
      expect(nameInput).toHaveValue('ghcr.io/org/skill')
      // Prefilled v1.0.0 is non-dirty, so it must be replaced by the
      // version parsed from the freshly pasted reference.
      expect(versionInput).toHaveValue('v9.9.9')
    })
  })

  it('preserves a user-edited version even when it equals the prefilled default', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <DialogInstallSkill
        open
        onOpenChange={vi.fn()}
        defaultReference="ghcr.io/org/skill"
        defaultVersion=""
      />
    )

    const nameInput = screen.getByLabelText(/name or reference/i)
    const versionInput = screen.getByPlaceholderText('e.g. v1.0.0')

    await user.type(versionInput, 'v8.8.8')
    await user.clear(nameInput)
    await user.type(nameInput, 'ghcr.io/org/skill:v9.9.9')
    await user.tab()

    await waitFor(() => {
      expect(nameInput).toHaveValue('ghcr.io/org/skill')
      // User actively typed v8.8.8, so the blur split must not clobber it.
      expect(versionInput).toHaveValue('v8.8.8')
    })
  })
})

const unmanagedConflictMessage =
  'directory "/Users/me/.agents/skills/my-skill" exists but is not managed by ToolHive; use force to overwrite'

function mockUnmanagedConflictUntilForced() {
  mockedPostApiV1BetaSkills.overrideHandler(async (_data, { request }) => {
    const body = (await request.clone().json()) as { force?: boolean }
    if (body.force) {
      return HttpResponse.json({
        skill: {
          reference: 'ghcr.io/org/skill-one:v1',
          status: 'installed',
          scope: 'user',
          metadata: { name: 'my-skill' },
        },
      })
    }
    return HttpResponse.json(
      { error: unmanagedConflictMessage },
      { status: 409 }
    )
  })
}

describe('Bug #2599', () => {
  it('offers a way to overwrite when the skill already exists unmanaged', async () => {
    const user = userEvent.setup()
    mockUnmanagedConflictUntilForced()

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText(/name or reference/i), 'my-skill')
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /overwrite and install/i })
      ).toBeInTheDocument()
    })

    expect(screen.getByRole('alert')).toHaveTextContent(
      /replace the existing files/i
    )
    expect(
      screen.queryByRole('button', { name: /^install$/i })
    ).not.toBeInTheDocument()
  })

  it('retries the install with force after the user confirms overwrite', async () => {
    const user = userEvent.setup()
    const rec = recordRequests()
    const onOpenChange = vi.fn()
    mockUnmanagedConflictUntilForced()

    renderWithProviders(<DialogInstallSkill open onOpenChange={onOpenChange} />)

    await user.type(screen.getByLabelText(/name or reference/i), 'my-skill')
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /overwrite and install/i })
      ).toBeInTheDocument()
    })

    await user.click(
      screen.getByRole('button', { name: /overwrite and install/i })
    )

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    const posts = rec.recordedRequests.filter(
      (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills'
    )
    expect(posts).toHaveLength(2)
    expect(posts[0]?.payload).not.toHaveProperty('force')
    expect(posts[1]?.payload).toMatchObject({
      name: 'my-skill',
      scope: 'user',
      force: true,
    })
  })

  it('does not offer overwrite for unrelated install errors', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkills.activateScenario('server-error')

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText(/name or reference/i), 'my-skill')
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(
      screen.queryByRole('button', { name: /overwrite/i })
    ).not.toBeInTheDocument()
  })

  it('does not offer overwrite when the conflict error lacks force guidance', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkills.overrideHandler(() =>
      HttpResponse.json(
        {
          error:
            'directory "/tmp/my-skill" exists but is not managed by another installer',
        },
        { status: 409 }
      )
    )

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText(/name or reference/i), 'my-skill')
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(
      screen.queryByRole('button', { name: /overwrite/i })
    ).not.toBeInTheDocument()
  })

  it('does not send force after the user changes the skill name', async () => {
    const user = userEvent.setup()
    const rec = recordRequests()
    mockUnmanagedConflictUntilForced()

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    const nameInput = screen.getByLabelText(/name or reference/i)
    await user.type(nameInput, 'my-skill')
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /overwrite and install/i })
      ).toBeInTheDocument()
    })

    await user.clear(nameInput)
    await user.type(nameInput, 'other-skill')

    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: /overwrite and install/i })
      ).not.toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      const posts = rec.recordedRequests.filter(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills'
      )
      expect(posts).toHaveLength(2)
      expect(posts[1]?.payload).toMatchObject({ name: 'other-skill' })
      expect(posts[1]?.payload).not.toHaveProperty('force')
    })
  })
})

describe('Skill source conflict handling', () => {
  const differentSourceConflictMessage =
    'skill "my-skill" is already installed from "git://github.com/test/my-skill"; use force to replace it with "git://github.com/other/my-skill"'

  it('offers overwrite and retries with force when replacing a skill from a different source', async () => {
    const user = userEvent.setup()
    const rec = recordRequests()
    const onOpenChange = vi.fn()

    mockedPostApiV1BetaSkills.overrideHandler(async (_data, { request }) => {
      const body = (await request.clone().json()) as { force?: boolean }
      if (body.force) {
        return HttpResponse.json({
          skill: {
            reference: 'git://github.com/other/my-skill',
            status: 'installed',
            scope: 'user',
            metadata: { name: 'my-skill' },
          },
        })
      }
      return HttpResponse.json(
        { error: differentSourceConflictMessage },
        { status: 409 }
      )
    })

    renderWithProviders(<DialogInstallSkill open onOpenChange={onOpenChange} />)

    await user.type(
      screen.getByLabelText(/name or reference/i),
      'git://github.com/other/my-skill'
    )
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /overwrite and install/i })
      ).toBeInTheDocument()
    })

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(/skill installed from a different source/i)
    expect(alert).toHaveTextContent('git://github.com/test/my-skill')
    expect(alert).toHaveTextContent(/switch its source/i)

    await user.click(
      screen.getByRole('button', { name: /overwrite and install/i })
    )

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    const posts = rec.recordedRequests.filter(
      (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills'
    )
    expect(posts).toHaveLength(2)
    expect(posts[0]?.payload).not.toHaveProperty('force')
    expect(posts[1]?.payload).toMatchObject({
      name: 'git://github.com/other/my-skill',
      scope: 'user',
      force: true,
    })
  })

  it('does not offer parent force overwrite for dependency source conflicts', async () => {
    const user = userEvent.setup()
    const depConflictMessage =
      'dependency "shared-dep" of "parent-b" is already installed from "git://github.com/test/shared-dep"; to replace it, install "git://github.com/other/shared-dep" on its own with force, then retry'

    mockedPostApiV1BetaSkills.overrideHandler(() =>
      HttpResponse.json({ error: depConflictMessage }, { status: 409 })
    )

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(
      screen.getByLabelText(/name or reference/i),
      'git://github.com/test/parent-b'
    )
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(depConflictMessage)
    })

    expect(
      screen.queryByRole('button', { name: /overwrite/i })
    ).not.toBeInTheDocument()
  })

  it('displays 422 git skill name mismatch errors without offering force overwrite', async () => {
    const user = userEvent.setup()
    const nameMismatchMessage =
      'skill name "my-skill" in SKILL.md does not match git reference name "my-skill-cli"'

    mockedPostApiV1BetaSkills.overrideHandler(() =>
      HttpResponse.json({ error: nameMismatchMessage }, { status: 422 })
    )

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(
      screen.getByLabelText(/name or reference/i),
      'git://github.com/test/my-skill-cli'
    )
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(nameMismatchMessage)
    })

    expect(
      screen.queryByRole('button', { name: /overwrite/i })
    ).not.toBeInTheDocument()
  })

  it('does not offer overwrite for non-409 responses even if error text mentions force', async () => {
    const user = userEvent.setup()

    mockedPostApiV1BetaSkills.overrideHandler(() =>
      HttpResponse.json(
        { error: differentSourceConflictMessage },
        { status: 500 }
      )
    )

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(
      screen.getByLabelText(/name or reference/i),
      'git://github.com/other/my-skill'
    )
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        differentSourceConflictMessage
      )
    })

    expect(
      screen.queryByRole('button', { name: /overwrite/i })
    ).not.toBeInTheDocument()
  })

  it('does not offer parent force overwrite for dependency unmanaged-directory conflicts', async () => {
    const user = userEvent.setup()
    const depUnmanagedMessage =
      'installing dependency "git://github.com/test/shared-dep" (required by "parent-b"): directory "/Users/me/.agents/skills/shared-dep" exists but is not managed by ToolHive; use force to overwrite'

    mockedPostApiV1BetaSkills.overrideHandler(() =>
      HttpResponse.json({ error: depUnmanagedMessage }, { status: 409 })
    )

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(
      screen.getByLabelText(/name or reference/i),
      'git://github.com/test/parent-b'
    )
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(depUnmanagedMessage)
    })

    expect(
      screen.queryByRole('button', { name: /overwrite/i })
    ).not.toBeInTheDocument()
  })

  it('clears overwrite confirmation and omits force when version changes after a conflict', async () => {
    const user = userEvent.setup()
    const rec = recordRequests()
    let callCount = 0

    mockedPostApiV1BetaSkills.overrideHandler(() => {
      callCount += 1
      if (callCount === 1) {
        return HttpResponse.json(
          { error: differentSourceConflictMessage },
          { status: 409 }
        )
      }
      return HttpResponse.json({
        skill: {
          reference: 'ghcr.io/other/my-skill:v2.0.0',
          status: 'installed',
          scope: 'user',
          metadata: { name: 'my-skill' },
        },
      })
    })

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await user.type(
      screen.getByLabelText(/name or reference/i),
      'ghcr.io/other/my-skill'
    )
    await user.type(screen.getByLabelText(/version/i), 'v1.0.0')
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /overwrite and install/i })
      ).toBeInTheDocument()
    })

    const versionInput = screen.getByLabelText(/version/i)
    await user.clear(versionInput)
    await user.type(versionInput, 'v2.0.0')

    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: /overwrite and install/i })
      ).not.toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      const posts = rec.recordedRequests.filter(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills'
      )
      expect(posts).toHaveLength(2)
      expect(posts[1]?.payload).toMatchObject({
        name: 'ghcr.io/other/my-skill',
        version: 'v2.0.0',
      })
      expect(posts[1]?.payload).not.toHaveProperty('force')
    })
  })

  it('clears overwrite confirmation and omits force when clients change after a conflict', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    const rec = recordRequests()
    let callCount = 0

    mockedGetApiV1BetaDiscoveryClients.reset()
    mockedPostApiV1BetaSkills.overrideHandler(() => {
      callCount += 1
      if (callCount === 1) {
        return HttpResponse.json(
          { error: differentSourceConflictMessage },
          { status: 409 }
        )
      }
      return HttpResponse.json({
        skill: {
          reference: 'ghcr.io/other/my-skill',
          status: 'installed',
          scope: 'user',
          metadata: { name: 'my-skill' },
        },
      })
    })

    renderWithProviders(<DialogInstallSkill open onOpenChange={vi.fn()} />)

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /select clients/i })
      ).toBeInTheDocument()
    })

    await user.type(
      screen.getByLabelText(/name or reference/i),
      'ghcr.io/other/my-skill'
    )
    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /overwrite and install/i })
      ).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /select clients/i }))
    await waitFor(() => {
      expect(
        screen.getByRole('menuitemcheckbox', { name: 'claude-code' })
      ).toBeInTheDocument()
    })
    await user.click(
      screen.getByRole('menuitemcheckbox', { name: 'claude-code' })
    )
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('menuitemcheckbox')).not.toBeInTheDocument()
    })

    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: /overwrite and install/i })
      ).not.toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /^install$/i }))

    await waitFor(() => {
      const posts = rec.recordedRequests.filter(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills'
      )
      expect(posts).toHaveLength(2)
      expect(posts[1]?.payload).toMatchObject({
        name: 'ghcr.io/other/my-skill',
        clients: ['claude-code'],
      })
      expect(posts[1]?.payload).not.toHaveProperty('force')
    })

    consoleSpy.mockRestore()
  })
})
