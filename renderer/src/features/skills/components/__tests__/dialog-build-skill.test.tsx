import { render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi, describe } from 'vitest'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { toast } from 'sonner'
import { HttpResponse } from 'msw'
import { DialogBuildSkill } from '../dialog-build-skill'
import { recordRequests } from '@/common/mocks/node'
import { mockedPostApiV1BetaSkillsBuild } from '@/common/mocks/fixtures/skills_build/post'

const renderWithProviders = (component: React.ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>{component}</QueryClientProvider>
  )
}

describe('DialogBuildSkill', () => {
  it('renders path and tag fields with scoped tag placeholder and help text', () => {
    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    expect(screen.getByText(/^path$/i)).toBeInTheDocument()
    expect(screen.getByText(/^tag/i)).toBeInTheDocument()
    expect(
      screen.getByPlaceholderText('e.g. v1.0.0 or my-skill:v1.0.0')
    ).toBeInTheDocument()
    expect(screen.getByText('<skill-name>:latest')).toBeInTheDocument()
    expect(screen.getByText('<skill-name>:v1.0.0')).toBeInTheDocument()
    expect(screen.getByText('my-skill:v1.0.0')).toBeInTheDocument()
    expect(screen.getByText('org/my-skill:v1.0.0')).toBeInTheDocument()
    expect(
      screen.getByText('ghcr.io/my-org/skills/my-skill:v1.0.0')
    ).toBeInTheDocument()
    expect(screen.queryByText(/localhost\//i)).not.toBeInTheDocument()
  })

  it('shows validation error when path is empty', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(screen.getByText(/path is required/i)).toBeInTheDocument()
    })
  })

  it('native folder picker sets path value', async () => {
    const user = userEvent.setup()
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))

    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })
  })

  it('sends POST to /api/v1beta/skills/build with correct body', async () => {
    const user = userEvent.setup()
    const rec = recordRequests()
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })

    await user.type(
      screen.getByLabelText(/^tag/i),
      'ghcr.io/my-org/skills/my-skill:v1.0.0'
    )
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      const postCall = rec.recordedRequests.find(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills/build'
      )
      expect(postCall).toBeDefined()
      expect(postCall?.payload).toMatchObject({
        path: '/home/user/my-skill',
        tag: 'ghcr.io/my-org/skills/my-skill:v1.0.0',
      })
    })
  })

  it('shows success toast with reference after build', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.override(() => ({
      reference: 'ghcr.io/org/skill:v1',
    }))
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        expect.stringContaining('ghcr.io/org/skill:v1'),
        expect.any(Object)
      )
    })
  })

  it('shows generic success toast when no reference returned', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.override(() => ({}))
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('Skill built successfully')
    })
  })

  it('calls onOpenChange(false) after successful build', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={onOpenChange} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })
  })

  it('shows error alert inside the dialog when build fails', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.activateScenario('server-error')
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('surfaces the backend message verbatim for 400 packager errors', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.activateScenario('user-error')
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('SKILL.md missing')
    })
  })

  it('clears the error alert when the dialog is closed', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.activateScenario('server-error')
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /cancel/i }))

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  it('accepts a manually typed path and submits when isDirectory returns true', async () => {
    const user = userEvent.setup()
    const rec = recordRequests()

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    const pathInput = screen.getByPlaceholderText(/paste or type a folder/i)
    await user.type(pathInput, '/home/user/.agents/my-skill')
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      const postCall = rec.recordedRequests.find(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills/build'
      )
      expect(postCall).toBeDefined()
      expect(postCall?.payload).toMatchObject({
        path: '/home/user/.agents/my-skill',
      })
    })

    expect(window.electronAPI.isDirectory).toHaveBeenCalledWith(
      '/home/user/.agents/my-skill'
    )
  })

  it('opens install dialog with reference and version split out of the built name:tag', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.override(() => ({
      reference: 'ghcr.io/org/skill:v2.0.0',
    }))
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalled()
    })

    // Sonner is globally mocked, so the action button is never rendered.
    // Trigger the "Install now" handler captured by the toast call directly.
    const lastCall = vi.mocked(toast.success).mock.calls.at(-1)
    const opts = lastCall?.[1] as
      { action?: { onClick?: () => void } } | undefined
    opts?.action?.onClick?.()

    const nameInput = await screen.findByLabelText(/name or reference/i)
    expect(nameInput).toHaveValue('ghcr.io/org/skill')

    const installDialog = nameInput.closest(
      '[role="dialog"]'
    ) as HTMLElement | null
    expect(installDialog).not.toBeNull()
    expect(
      within(installDialog!).getByPlaceholderText('e.g. v1.0.0')
    ).toHaveValue('v2.0.0')
  })

  it('falls back to the user-supplied tag as version when the built reference has none', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.override(() => ({
      reference: 'ghcr.io/org/skill',
    }))
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })
    await user.type(screen.getByLabelText(/^tag/i), 'v3.4.5')
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalled()
    })

    const lastCall = vi.mocked(toast.success).mock.calls.at(-1)
    const opts = lastCall?.[1] as
      { action?: { onClick?: () => void } } | undefined
    opts?.action?.onClick?.()

    const nameInput = await screen.findByLabelText(/name or reference/i)
    expect(nameInput).toHaveValue('ghcr.io/org/skill')

    const installDialog = nameInput.closest(
      '[role="dialog"]'
    ) as HTMLElement | null
    expect(installDialog).not.toBeNull()
    expect(
      within(installDialog!).getByPlaceholderText('e.g. v1.0.0')
    ).toHaveValue('v3.4.5')
  })

  it('parses the user-supplied tag before using it as the version fallback', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.override(() => ({
      reference: 'ghcr.io/org/skill',
    }))
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })
    // User typed a full OCI ref into the build form's Tag field. Only
    // the version portion should land in the install dialog's Version
    // field, never the whole conjoined string.
    await user.type(screen.getByLabelText(/^tag/i), 'ghcr.io/org/skill:v3.4.5')
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalled()
    })

    const lastCall = vi.mocked(toast.success).mock.calls.at(-1)
    const opts = lastCall?.[1] as
      { action?: { onClick?: () => void } } | undefined
    opts?.action?.onClick?.()

    const nameInput = await screen.findByLabelText(/name or reference/i)
    expect(nameInput).toHaveValue('ghcr.io/org/skill')

    const installDialog = nameInput.closest(
      '[role="dialog"]'
    ) as HTMLElement | null
    expect(installDialog).not.toBeNull()
    expect(
      within(installDialog!).getByPlaceholderText('e.g. v1.0.0')
    ).toHaveValue('v3.4.5')
  })

  it('blocks submit and shows validation error when typed path is not a directory', async () => {
    const user = userEvent.setup()
    const rec = recordRequests()
    vi.mocked(window.electronAPI.isDirectory).mockResolvedValue(false)

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    const pathInput = screen.getByPlaceholderText(/paste or type a folder/i)
    await user.type(pathInput, '/does/not/exist')
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(
        screen.getByText(/path is not a valid folder/i)
      ).toBeInTheDocument()
    })

    const postCall = rec.recordedRequests.find(
      (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills/build'
    )
    expect(postCall).toBeUndefined()
  })

  it('handles 409 tag conflict and allows confirming force overwrite', async () => {
    const user = userEvent.setup()
    const rec = recordRequests()
    mockedPostApiV1BetaSkillsBuild.overrideHandler(
      async (_data, { request }) => {
        const body = (await request.clone().json()) as {
          tag?: string
          force?: boolean
        }
        if (body.tag === 'skill-a:v0.1.0' && !body.force) {
          return HttpResponse.json(
            {
              error:
                'tag "skill-a:v0.1.0" already points to a build of skill "skill-a" (building "skill-b"); pass --force to overwrite',
            },
            { status: 409 }
          )
        }
        return HttpResponse.json({ reference: body.tag ?? 'skill-b:latest' })
      }
    )
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/skill-b'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/skill-b')
    })

    const tagInput = screen.getByLabelText(/^tag/i)
    await user.type(tagInput, 'skill-a:v0.1.0')
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent(/tag already in use/i)
      expect(alert).toHaveTextContent(/skill-a:v0\.1\.0/)
      expect(alert).toHaveTextContent(/building will replace it/i)
      expect(alert).not.toHaveTextContent(/--force/)
    })

    expect(
      screen.getByRole('button', { name: /overwrite and build/i })
    ).toBeInTheDocument()

    // Editing the tag clears the overwrite prompt and does not silently restore it
    await user.clear(tagInput)
    await user.type(tagInput, 'v0.1.0')

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: /^build$/i })
      ).toBeInTheDocument()
    })

    // Re-typing the colliding tag requires a fresh server check before offering overwrite
    await user.clear(tagInput)
    await user.type(tagInput, '  skill-a:v0.1.0  ')

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^build$/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /overwrite and build/i })
      ).toBeInTheDocument()
    })

    await user.click(
      screen.getByRole('button', { name: /overwrite and build/i })
    )

    await waitFor(() => {
      const postCalls = rec.recordedRequests.filter(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills/build'
      )
      expect(postCalls).toHaveLength(3)
      expect(postCalls[0]?.payload).toEqual({
        path: '/home/user/skill-b',
        tag: 'skill-a:v0.1.0',
      })
      expect(postCalls[1]?.payload).toEqual({
        path: '/home/user/skill-b',
        tag: 'skill-a:v0.1.0',
      })
      expect(postCalls[2]?.payload).toEqual({
        path: '/home/user/skill-b',
        tag: 'skill-a:v0.1.0',
        force: true,
      })
    })
  })

  it('omits tag when only whitespace is entered', async () => {
    const user = userEvent.setup()
    const rec = recordRequests()
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })

    await user.type(screen.getByLabelText(/^tag/i), '   ')
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      const postCall = rec.recordedRequests.find(
        (r) => r.method === 'POST' && r.pathname === '/api/v1beta/skills/build'
      )
      expect(postCall).toBeDefined()
      expect(postCall?.payload).toEqual({
        path: '/home/user/my-skill',
      })
    })
  })

  it('splits scoped name:tag returned from a bare tag build into install defaults', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.override(() => ({
      reference: 'my-skill:v0.1.0',
    }))
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })

    await user.type(screen.getByLabelText(/^tag/i), 'v0.1.0')
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        expect.stringContaining('my-skill:v0.1.0'),
        expect.any(Object)
      )
    })

    const lastCall = vi.mocked(toast.success).mock.calls.at(-1)
    const opts = lastCall?.[1] as
      { action?: { onClick?: () => void } } | undefined
    opts?.action?.onClick?.()

    const nameInput = await screen.findByLabelText(/name or reference/i)
    expect(nameInput).toHaveValue('my-skill')

    const installDialog = nameInput.closest(
      '[role="dialog"]'
    ) as HTMLElement | null
    expect(installDialog).not.toBeNull()
    expect(
      within(installDialog!).getByPlaceholderText('e.g. v1.0.0')
    ).toHaveValue('v0.1.0')
  })

  it('does not duplicate a bare tag into the install dialog version field', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.override(() => ({
      reference: 'v0.1.0',
    }))
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/my-skill'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/my-skill')
    })

    await user.type(screen.getByLabelText(/^tag/i), 'v0.1.0')
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalled()
    })

    const lastCall = vi.mocked(toast.success).mock.calls.at(-1)
    const opts = lastCall?.[1] as
      { action?: { onClick?: () => void } } | undefined
    opts?.action?.onClick?.()

    const nameInput = await screen.findByLabelText(/name or reference/i)
    expect(nameInput).toHaveValue('v0.1.0')

    const installDialog = nameInput.closest(
      '[role="dialog"]'
    ) as HTMLElement | null
    expect(installDialog).not.toBeNull()
    expect(
      within(installDialog!).getByPlaceholderText('e.g. v1.0.0')
    ).toHaveValue('')
  })

  it('clears the 409 overwrite prompt when the dialog is closed', async () => {
    const user = userEvent.setup()
    mockedPostApiV1BetaSkillsBuild.activateScenario('conflict')
    vi.mocked(window.electronAPI.selectFolder).mockResolvedValue(
      '/home/user/skill-b'
    )

    renderWithProviders(<DialogBuildSkill open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /browse for folder/i }))
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/paste or type a folder/i)
      ).toHaveValue('/home/user/skill-b')
    })
    await user.type(screen.getByLabelText(/^tag/i), 'skill-a:v0.1.0')
    await user.click(screen.getByRole('button', { name: /^build$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/tag already in use/i)
    })

    await user.click(screen.getByRole('button', { name: /cancel/i }))

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: /^build$/i })
      ).toBeInTheDocument()
    })
  })
})
