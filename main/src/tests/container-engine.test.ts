import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockExecFile = vi.fn()
const mockPlatform = vi.fn(() => 'darwin')
const mockLogWarn = vi.fn()

vi.mock('node:child_process', () => ({
  execFile: (
    file: string,
    args: string[],
    opts: Record<string, unknown>,
    cb: (err: Error | null, stdout: string, stderr: string) => void
  ) => mockExecFile(file, args, opts, cb),
}))

vi.mock('node:os', () => ({
  platform: () => mockPlatform(),
}))

vi.mock('../logger', () => ({
  default: {
    warn: (...args: unknown[]) => mockLogWarn(...args),
  },
}))

vi.mock('../utils/enhanced-path', () => ({
  createEnhancedPath: () => '/usr/local/bin:/opt/homebrew/bin',
}))

import { checkContainerEngine } from '../container-engine'

describe('checkContainerEngine', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPlatform.mockReturnValue('darwin')
  })

  it('detects docker and podman in a single pass with enhanced PATH and timeout', async () => {
    mockExecFile.mockImplementation(
      (
        file: string,
        _args: string[],
        _opts: Record<string, unknown>,
        cb: (err: Error | null, stdout: string, stderr: string) => void
      ) => {
        if (file === 'docker') {
          cb(null, 'CONTAINER ID\n', '')
        } else {
          cb(new Error('not found'), '', '')
        }
      }
    )

    const status = await checkContainerEngine()

    expect(status).toEqual({ docker: true, podman: false, available: true })
    expect(mockExecFile).toHaveBeenCalledTimes(2)
    expect(mockExecFile).toHaveBeenCalledWith(
      'docker',
      ['ps'],
      expect.objectContaining({
        windowsHide: true,
        timeout: 10_000,
        env: expect.objectContaining({
          PATH: '/usr/local/bin:/opt/homebrew/bin',
        }),
      }),
      expect.any(Function)
    )
    expect(mockLogWarn).not.toHaveBeenCalled()
  })

  it('logs a warning when neither docker nor podman is available', async () => {
    mockExecFile.mockImplementation(
      (
        _file: string,
        _args: string[],
        _opts: Record<string, unknown>,
        cb: (err: Error | null, stdout: string, stderr: string) => void
      ) => {
        cb(new Error('ENOENT'), '', '')
      }
    )

    const status = await checkContainerEngine()

    expect(status).toEqual({ docker: false, podman: false, available: false })
    expect(mockLogWarn).toHaveBeenCalledWith('No container engines detected')
  })

  it('uses .exe binary names on win32', async () => {
    mockPlatform.mockReturnValue('win32')
    mockExecFile.mockImplementation(
      (
        _file: string,
        _args: string[],
        _opts: Record<string, unknown>,
        cb: (err: Error | null, stdout: string, stderr: string) => void
      ) => {
        cb(null, '', '')
      }
    )

    const status = await checkContainerEngine()

    expect(status).toEqual({ docker: true, podman: true, available: true })
    expect(mockExecFile).toHaveBeenCalledWith(
      'docker.exe',
      ['ps'],
      expect.any(Object),
      expect.any(Function)
    )
    expect(mockExecFile).toHaveBeenCalledWith(
      'podman.exe',
      ['ps'],
      expect.any(Object),
      expect.any(Function)
    )
  })

  it('deduplicates concurrent in-flight checks', async () => {
    let resolveDocker!: () => void
    let resolvePodman!: () => void
    mockExecFile.mockImplementation(
      (
        file: string,
        _args: string[],
        _opts: Record<string, unknown>,
        cb: (err: Error | null, stdout: string, stderr: string) => void
      ) => {
        if (file === 'docker') {
          resolveDocker = () => cb(null, '', '')
        } else {
          resolvePodman = () => cb(new Error('missing'), '', '')
        }
      }
    )

    const p1 = checkContainerEngine()
    const p2 = checkContainerEngine()

    expect(mockExecFile).toHaveBeenCalledTimes(2)
    resolveDocker()
    resolvePodman()

    const [s1, s2] = await Promise.all([p1, p2])
    expect(s1).toEqual({ docker: true, podman: false, available: true })
    expect(s2).toEqual(s1)
  })
})
