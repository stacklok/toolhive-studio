import { Effect, Layer } from 'effect'
import { describe, expect, it, vi, beforeEach } from 'vitest'

const {
  fetchGatewayModelsMock,
  invalidateLlmConfigCacheMock,
  readLlmConfigMock,
  resolveGatewayBaseURLMock,
} = vi.hoisted(() => ({
  fetchGatewayModelsMock: vi.fn(),
  invalidateLlmConfigCacheMock: vi.fn(),
  readLlmConfigMock: vi.fn(),
  resolveGatewayBaseURLMock: vi.fn(),
}))

let lastKnownModels: string[] = []

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: vi.fn(() => '/tmp'),
    getName: vi.fn(() => 'ToolHive Studio'),
    on: vi.fn(),
    once: vi.fn(),
  },
  ipcMain: {
    handle: vi.fn(),
    on: vi.fn(),
  },
  webContents: {
    getAllWebContents: vi.fn(() => []),
  },
}))

vi.mock('@sentry/electron/main', () => ({
  startSpanManual: vi.fn(),
  startSpan: vi.fn(),
  addBreadcrumb: vi.fn(),
  withScope: vi.fn(),
  captureMessage: vi.fn(),
  captureException: vi.fn(),
}))

vi.mock('../../../logger', () => ({
  default: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('../../../toolhive-manager', () => ({
  isToolhiveRunning: vi.fn(() => false),
  binPath: '/tmp/thv',
}))

vi.mock('../../../unix-socket-fetch', () => ({
  createMainProcessApiClient: vi.fn(),
  createMainProcessFetch: vi.fn(),
}))

vi.mock('../thv-llm', () => ({
  fetchGatewayModels: (...args: unknown[]) => fetchGatewayModelsMock(...args),
  getLastKnownGatewayModels: () => lastKnownModels,
  invalidateLlmConfigCache: (...args: unknown[]) =>
    invalidateLlmConfigCacheMock(...args),
  isLlmConfigured: (
    config: {
      gateway_url?: string
      oidc?: { issuer?: string; client_id?: string }
    } | null
  ) =>
    Boolean(
      config?.gateway_url?.trim() &&
      config?.oidc?.issuer?.trim() &&
      config?.oidc?.client_id?.trim()
    ),
  readLlmConfig: (...args: unknown[]) => readLlmConfigMock(...args),
  resolveGatewayBaseURL: (...args: unknown[]) =>
    resolveGatewayBaseURLMock(...args),
}))

import { SettingsService } from '../../settings/settings-service'
import { ProvidersService } from '../providers-service'

const configuredLlm = {
  gateway_url: 'https://gateway.example.com',
  oidc: { issuer: 'https://issuer.example.com', client_id: 'client' },
  proxy: { listen_port: 14000 },
}

function settingsLayer(playgroundEnabled: boolean) {
  return Layer.mock(SettingsService, {
    getChatSettings: (providerId) => {
      if (providerId === 'thv-llm') {
        return Effect.succeed({
          providerId: 'thv-llm',
          endpointURL: playgroundEnabled ? 'enabled' : '',
          enabledTools: [] as string[],
        })
      }
      if (providerId === 'ollama' || providerId === 'lmstudio') {
        return Effect.succeed({
          providerId,
          endpointURL: '',
          enabledTools: [] as string[],
        })
      }
      return Effect.succeed({
        providerId,
        apiKey: '',
        enabledTools: [],
      })
    },
  })
}

function runWithSettings<A, E>(
  effect: Effect.Effect<A, E, ProvidersService>,
  playgroundEnabled = true
) {
  const layer = ProvidersService.layer.pipe(
    Layer.provide(settingsLayer(playgroundEnabled))
  )
  return Effect.runPromise(effect.pipe(Effect.provide(layer)))
}

describe('ProvidersService gateway models', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    lastKnownModels = []
    readLlmConfigMock.mockResolvedValue(configuredLlm)
    resolveGatewayBaseURLMock.mockResolvedValue('http://127.0.0.1:14000/v1')
    fetchGatewayModelsMock.mockResolvedValue({
      models: ['gpt-4.1'],
      authRequired: false,
    })
  })

  it('lists Stacklok Gateway models from the loopback URL', async () => {
    const result = await runWithSettings(
      ProvidersService.use((s) => s.fetchProviderModels('thv-llm'))
    )

    expect(invalidateLlmConfigCacheMock).toHaveBeenCalled()
    expect(resolveGatewayBaseURLMock).toHaveBeenCalled()
    expect(fetchGatewayModelsMock).toHaveBeenCalledWith(
      'http://127.0.0.1:14000/v1'
    )
    expect(result).toEqual({
      id: 'thv-llm',
      name: 'Stacklok Gateway',
      models: ['gpt-4.1'],
    })
  })

  it('prefers an explicit credential URL over resolved loopback', async () => {
    const result = await runWithSettings(
      ProvidersService.use((s) =>
        s.fetchProviderModels('thv-llm', 'http://127.0.0.1:15000/v1')
      )
    )

    expect(resolveGatewayBaseURLMock).not.toHaveBeenCalled()
    expect(fetchGatewayModelsMock).toHaveBeenCalledWith(
      'http://127.0.0.1:15000/v1'
    )
    expect(result?.models).toEqual(['gpt-4.1'])
  })

  it('falls back to cached models when listing requires sign-in', async () => {
    lastKnownModels = ['cached-model']
    fetchGatewayModelsMock.mockResolvedValue({
      models: [],
      authRequired: true,
    })

    const result = await runWithSettings(
      ProvidersService.use((s) => s.fetchProviderModels('thv-llm'))
    )

    expect(result?.models).toEqual(['cached-model'])
  })

  it('falls back to cached models when listing fails', async () => {
    lastKnownModels = ['cached-model']
    fetchGatewayModelsMock.mockResolvedValue({
      models: [],
      authRequired: false,
      error: 'Gateway model list failed: 503',
    })

    const result = await runWithSettings(
      ProvidersService.use((s) => s.fetchProviderModels('thv-llm'))
    )

    expect(result?.models).toEqual(['cached-model'])
  })

  it('uses cached models when no gateway base URL is available', async () => {
    lastKnownModels = ['cached-model']
    resolveGatewayBaseURLMock.mockResolvedValue(null)

    const result = await runWithSettings(
      ProvidersService.use((s) => s.fetchProviderModels('thv-llm'))
    )

    expect(fetchGatewayModelsMock).not.toHaveBeenCalled()
    expect(result?.models).toEqual(['cached-model'])
  })

  it('includes live gateway models in getAllProviders when Playground is enabled', async () => {
    const providers = await runWithSettings(
      ProvidersService.use((s) => s.getAllProviders())
    )
    const gateway = providers.find((provider) => provider.id === 'thv-llm')

    expect(fetchGatewayModelsMock).toHaveBeenCalledWith(
      'http://127.0.0.1:14000/v1'
    )
    expect(gateway?.models).toEqual(['gpt-4.1'])
  })

  it('does not read llm config or fetch gateway models when Playground has not opted in', async () => {
    const providers = await runWithSettings(
      ProvidersService.use((s) => s.getAllProviders()),
      false
    )
    const gateway = providers.find((provider) => provider.id === 'thv-llm')

    expect(readLlmConfigMock).not.toHaveBeenCalled()
    expect(fetchGatewayModelsMock).not.toHaveBeenCalled()
    expect(gateway?.models).toEqual([])
  })

  it('runs provider discovery concurrently with 3s local and 5s OpenRouter timeouts', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
    const started: string[] = []
    const resolvers: Record<string, () => void> = {}

    const waitGate = (key: string) =>
      new Promise<void>((resolve) => {
        started.push(key)
        resolvers[key] = resolve
      })

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = String(input)
        if (url.includes('11434/api/tags')) {
          await waitGate('ollama')
          return new Response(
            JSON.stringify({ models: [{ name: 'llama3.2' }] }),
            { status: 200 }
          )
        }
        if (url.includes('1234/api/v1/models')) {
          await waitGate('lmstudio')
          return new Response(
            JSON.stringify({ models: [{ type: 'llm', key: 'qwen-2.5' }] }),
            { status: 200 }
          )
        }
        if (url.includes('openrouter.ai/api/v1/models')) {
          await waitGate('openrouter')
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: 'anthropic/claude-sonnet-4',
                  supported_parameters: ['tools'],
                },
              ],
            }),
            { status: 200 }
          )
        }
        return new Response('', { status: 404 })
      })

    fetchGatewayModelsMock.mockImplementation(async () => {
      await waitGate('thv-llm')
      return { models: ['gpt-4.1'], authRequired: false }
    })

    const layer = ProvidersService.layer.pipe(
      Layer.provide(
        Layer.mock(SettingsService, {
          getChatSettings: (providerId) => {
            if (providerId === 'thv-llm') {
              return Effect.succeed({
                providerId: 'thv-llm',
                endpointURL: 'enabled',
                enabledTools: [] as string[],
              })
            }
            if (providerId === 'ollama') {
              return Effect.succeed({
                providerId: 'ollama',
                endpointURL: 'http://localhost:11434',
                enabledTools: [] as string[],
              })
            }
            if (providerId === 'lmstudio') {
              return Effect.succeed({
                providerId: 'lmstudio',
                endpointURL: 'http://localhost:1234',
                enabledTools: [] as string[],
              })
            }
            if (providerId === 'openrouter') {
              return Effect.succeed({
                providerId: 'openrouter',
                apiKey: 'or-key',
                enabledTools: [] as string[],
              })
            }
            return Effect.succeed({
              providerId,
              apiKey: '',
              enabledTools: [],
            })
          },
        })
      )
    )

    try {
      const discoveryPromise = Effect.runPromise(
        ProvidersService.use((s) => s.getAllProviders()).pipe(
          Effect.provide(layer)
        )
      )

      // All four discovery tasks must start concurrently before any resolves
      await vi.waitFor(() => {
        expect(started).toHaveLength(4)
      })
      expect(new Set(started)).toEqual(
        new Set(['ollama', 'lmstudio', 'openrouter', 'thv-llm'])
      )

      for (const resolve of Object.values(resolvers)) resolve()
      const providers = await discoveryPromise

      expect(providers.find((p) => p.id === 'ollama')?.models).toEqual([
        'llama3.2',
      ])
      expect(providers.find((p) => p.id === 'lmstudio')?.models).toEqual([
        'qwen-2.5',
      ])
      expect(providers.find((p) => p.id === 'openrouter')?.models).toEqual([
        'anthropic/claude-sonnet-4',
      ])
      expect(providers.find((p) => p.id === 'thv-llm')?.models).toEqual([
        'gpt-4.1',
      ])
      expect(timeoutSpy).toHaveBeenCalledWith(3_000)
      expect(timeoutSpy).toHaveBeenCalledWith(5_000)
    } finally {
      fetchSpy.mockRestore()
      timeoutSpy.mockRestore()
    }
  })
})
