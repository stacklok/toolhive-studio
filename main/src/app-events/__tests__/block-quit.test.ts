import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockAppQuit = vi.fn()
const mockGetTearingDownState = vi.fn(() => false)
const mockSetTearingDownState = vi.fn()
const mockSetQuittingState = vi.fn()
const mockRecreateMainWindowForShutdown = vi.fn()
const mockSendToMainWindowRenderer = vi.fn()
const mockStopToolhive = vi.fn()
const mockStopOwnedProxy = vi.fn()
const mockStopAllServers = vi.fn()
const mockSafeTrayDestroy = vi.fn()
const mockShutdownChatRuntime = vi.fn()
const mockLogInfo = vi.fn()
const mockLogError = vi.fn()

vi.mock('electron', () => ({
  app: { quit: () => mockAppQuit() },
}))

vi.mock('../../app-state', () => ({
  getTearingDownState: () => mockGetTearingDownState(),
  setTearingDownState: (v: boolean) => mockSetTearingDownState(v),
  setQuittingState: (v: boolean) => mockSetQuittingState(v),
}))

vi.mock('../../main-window', () => ({
  recreateMainWindowForShutdown: () => mockRecreateMainWindowForShutdown(),
  sendToMainWindowRenderer: (...args: unknown[]) =>
    mockSendToMainWindowRenderer(...args),
}))

vi.mock('../../toolhive-manager', () => ({
  stopToolhive: () => mockStopToolhive(),
  binPath: '/mock/bin/thv',
}))

vi.mock('../../chat/providers/thv-llm', () => ({
  stopOwnedProxy: () => mockStopOwnedProxy(),
}))

vi.mock('../../graceful-exit', () => ({
  stopAllServers: (...args: unknown[]) => mockStopAllServers(...args),
}))

vi.mock('../../unix-socket-fetch', () => ({
  createMainProcessFetch: vi.fn(),
}))

vi.mock('../../system-tray', () => ({
  safeTrayDestroy: () => mockSafeTrayDestroy(),
}))

vi.mock('../../chat/runtime/lifecycle', () => ({
  shutdownChatRuntime: () => mockShutdownChatRuntime(),
}))

vi.mock('../../logger', () => ({
  default: {
    info: (...args: unknown[]) => mockLogInfo(...args),
    error: (...args: unknown[]) => mockLogError(...args),
  },
}))

import { blockQuit } from '../block-quit'

describe('blockQuit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetTearingDownState.mockReturnValue(false)
    mockStopAllServers.mockResolvedValue(undefined)
    mockShutdownChatRuntime.mockResolvedValue(undefined)
    mockRecreateMainWindowForShutdown.mockResolvedValue({ id: 1 })
  })

  it('returns immediately if teardown is already in progress', async () => {
    mockGetTearingDownState.mockReturnValue(true)

    await blockQuit('before-quit')

    expect(mockSetTearingDownState).not.toHaveBeenCalled()
    expect(mockStopAllServers).not.toHaveBeenCalled()
  })

  it('skips recreating shutdown window when stopAllServers finds no servers', async () => {
    const preventDefault = vi.fn()

    await blockQuit('before-quit', {
      preventDefault,
    } as unknown as Electron.Event)

    expect(preventDefault).toHaveBeenCalledOnce()
    expect(mockSetTearingDownState).toHaveBeenCalledWith(true)
    expect(mockSetQuittingState).toHaveBeenCalledWith(true)
    expect(mockRecreateMainWindowForShutdown).not.toHaveBeenCalled()
    expect(mockSendToMainWindowRenderer).not.toHaveBeenCalled()
    expect(mockShutdownChatRuntime).toHaveBeenCalledOnce()
    expect(mockStopOwnedProxy).toHaveBeenCalledOnce()
    expect(mockStopToolhive).toHaveBeenCalledOnce()
    expect(mockSafeTrayDestroy).toHaveBeenCalledOnce()
    expect(mockAppQuit).toHaveBeenCalledOnce()
  })

  it('recreates shutdown window and notifies renderer via onBeforeStop when servers are running', async () => {
    mockStopAllServers.mockImplementation(
      async (
        _binPath: string,
        opts: { onBeforeStop?: () => Promise<void> }
      ) => {
        await opts.onBeforeStop?.()
      }
    )

    await blockQuit('before-quit')

    expect(mockRecreateMainWindowForShutdown).toHaveBeenCalledOnce()
    expect(mockSendToMainWindowRenderer).toHaveBeenCalledWith('graceful-exit')
    expect(mockAppQuit).toHaveBeenCalledOnce()
  })

  it('still completes teardown when onBeforeStop or stopAllServers throws', async () => {
    mockRecreateMainWindowForShutdown.mockRejectedValue(
      new Error('window failed')
    )
    mockStopAllServers.mockImplementation(
      async (
        _binPath: string,
        opts: { onBeforeStop?: () => Promise<void> }
      ) => {
        await opts.onBeforeStop?.()
        throw new Error('stop failed')
      }
    )

    await blockQuit('before-quit')

    expect(mockLogError).toHaveBeenCalledWith(
      'Failed to send graceful-exit message: ',
      expect.any(Error)
    )
    expect(mockLogError).toHaveBeenCalledWith(
      'Teardown failed: ',
      expect.any(Error)
    )
    expect(mockShutdownChatRuntime).toHaveBeenCalledOnce()
    expect(mockStopToolhive).toHaveBeenCalledOnce()
    expect(mockAppQuit).toHaveBeenCalledOnce()
  })
})
