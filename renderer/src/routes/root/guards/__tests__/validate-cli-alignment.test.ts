import { QueryClient } from '@tanstack/react-query'
import { describe, it, expect, vi } from 'vitest'
import { validateCliAlignment } from '../validate-cli-alignment'

describe('validateCliAlignment', () => {
  it('skips validation on /cli-issue', async () => {
    window.electronAPI.cliAlignment = {
      ...window.electronAPI.cliAlignment,
      getValidationResult: vi.fn(),
    }

    await validateCliAlignment('/cli-issue')

    expect(
      window.electronAPI.cliAlignment.getValidationResult
    ).not.toHaveBeenCalled()
  })

  it('skips validation on /shutdown', async () => {
    window.electronAPI.cliAlignment = {
      ...window.electronAPI.cliAlignment,
      getValidationResult: vi.fn(),
    }

    await validateCliAlignment('/shutdown')

    expect(
      window.electronAPI.cliAlignment.getValidationResult
    ).not.toHaveBeenCalled()
  })

  it.each(['external-cli-found', 'symlink-broken', 'symlink-tampered'])(
    'throws redirect for actionable status: %s',
    async (status) => {
      window.electronAPI.cliAlignment = {
        ...window.electronAPI.cliAlignment,
        getValidationResult: vi.fn().mockResolvedValue({ status }),
      }

      await expect(validateCliAlignment('/')).rejects.toMatchObject({
        options: { to: '/cli-issue' },
      })
    }
  )

  it('does nothing when CLI alignment is valid', async () => {
    window.electronAPI.cliAlignment = {
      ...window.electronAPI.cliAlignment,
      getValidationResult: vi.fn().mockResolvedValue({ status: 'ok' }),
    }

    await expect(validateCliAlignment('/')).resolves.toBeUndefined()
  })

  it('does not cache null validation results so subsequent actionable results still redirect', async () => {
    const queryClient = new QueryClient()
    const getValidationResult = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ status: 'symlink-broken' })
    window.electronAPI.cliAlignment = {
      ...window.electronAPI.cliAlignment,
      getValidationResult,
    }

    await expect(
      validateCliAlignment('/', queryClient)
    ).resolves.toBeUndefined()
    await expect(validateCliAlignment('/', queryClient)).rejects.toMatchObject({
      options: { to: '/cli-issue' },
    })
    expect(getValidationResult).toHaveBeenCalledTimes(2)
  })

  it('re-checks CLI alignment when Settings invalidates cli-validation-result', async () => {
    const queryClient = new QueryClient()
    const getValidationResult = vi
      .fn()
      .mockResolvedValueOnce({ status: 'valid' })
      .mockResolvedValueOnce({ status: 'external-cli-found' })
    window.electronAPI.cliAlignment = {
      ...window.electronAPI.cliAlignment,
      getValidationResult,
    }

    await expect(
      validateCliAlignment('/', queryClient)
    ).resolves.toBeUndefined()
    // Cached on second navigation without invalidation
    await expect(
      validateCliAlignment('/', queryClient)
    ).resolves.toBeUndefined()
    expect(getValidationResult).toHaveBeenCalledTimes(1)

    await queryClient.invalidateQueries({
      queryKey: ['cli-validation-result'],
    })

    await expect(validateCliAlignment('/', queryClient)).rejects.toMatchObject({
      options: { to: '/cli-issue' },
    })
    expect(getValidationResult).toHaveBeenCalledTimes(2)
  })

  it('does not cache actionable failures so navigation after repair or re-check succeeds', async () => {
    const queryClient = new QueryClient()
    const getValidationResult = vi
      .fn()
      .mockResolvedValueOnce({ status: 'symlink-broken' })
      .mockResolvedValueOnce({ status: 'valid' })
    window.electronAPI.cliAlignment = {
      ...window.electronAPI.cliAlignment,
      getValidationResult,
    }

    await expect(validateCliAlignment('/', queryClient)).rejects.toMatchObject({
      options: { to: '/cli-issue' },
    })
    await expect(
      validateCliAlignment('/', queryClient)
    ).resolves.toBeUndefined()
    expect(getValidationResult).toHaveBeenCalledTimes(2)
  })
})
