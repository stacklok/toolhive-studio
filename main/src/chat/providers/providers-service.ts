import { Context, Duration, Effect, Layer, Schedule } from 'effect'
import log from '../../logger'
import {
  CHAT_PROVIDER_INFO,
  DEFAULT_LMSTUDIO_URL,
  DEFAULT_OLLAMA_URL,
  THV_LLM_PROVIDER_ID,
  THV_LLM_PROVIDER_NAME,
} from '../constants'
import { ProviderError } from '../runtime/errors'
import { SettingsService } from '../settings/settings-service'
import {
  fetchGatewayModels,
  getLastKnownGatewayModels,
  invalidateLlmConfigCache,
  isLlmConfigured,
  readLlmConfig,
  resolveGatewayBaseURL,
} from './thv-llm'
import { buildLoopbackBaseURL, effectiveListenPort } from './thv-llm/url'

const LOCAL_PROVIDER_TIMEOUT_MS = 3_000
const OPENROUTER_TIMEOUT_MS = 5_000

async function fetchOllamaModels(baseURL?: string): Promise<string[]> {
  if (!baseURL || !baseURL.trim()) return []
  const response = await fetch(`${baseURL}/api/tags`, {
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(LOCAL_PROVIDER_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`Failed to fetch Ollama models: ${response.statusText}`)
  }
  const data = (await response.json()) as { models: Array<{ name: string }> }
  return data.models.map((model) => model.name)
}

async function fetchLMStudioModels(baseURL?: string): Promise<string[]> {
  if (!baseURL || !baseURL.trim()) return []
  const response = await fetch(`${baseURL}/api/v1/models`, {
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(LOCAL_PROVIDER_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`Failed to fetch LM Studio models: ${response.statusText}`)
  }
  const data = (await response.json()) as {
    models: Array<{ type: string; key: string }>
  }
  return data.models
    .filter((model) => model.type === 'llm' || model.type === 'vlm')
    .map((model) => model.key)
}

async function fetchThvLlmModels(baseURL?: string): Promise<string[]> {
  if (!baseURL?.trim()) {
    return [...getLastKnownGatewayModels()]
  }

  const result = await fetchGatewayModels(baseURL)
  if (result.models.length > 0) {
    return result.models
  }

  if (result.authRequired) {
    log.debug(
      '[thv-llm] model list requires authentication; using cached models if any'
    )
    return [...getLastKnownGatewayModels()]
  }

  if (result.error) {
    log.debug('[thv-llm] model list failed:', result.error)
  }

  return [...getLastKnownGatewayModels()]
}

async function fetchOpenRouterModels(): Promise<string[]> {
  const response = await fetch('https://openrouter.ai/api/v1/models', {
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS),
  })
  if (!response.ok) {
    return CHAT_PROVIDER_INFO.find((p) => p.id === 'openrouter')?.models || []
  }
  const data = (await response.json()) as {
    data: Array<{
      id: string
      supported_parameters?: string[]
    }>
  }
  return data.data
    .filter((model) => {
      const modelId = model.id.toLowerCase()
      const isNotChatModel =
        modelId.includes('embedding') ||
        modelId.includes('whisper') ||
        modelId.includes('tts') ||
        modelId.includes('dall-e') ||
        modelId.includes('moderation') ||
        modelId.includes('audio')
      if (isNotChatModel) return false
      return (
        model.supported_parameters?.includes('tools') ||
        model.supported_parameters?.includes('functions') ||
        model.supported_parameters?.includes('function_call')
      )
    })
    .map((model) => model.id)
}

const makeProvidersService = Effect.gen(function* () {
  const settings = yield* SettingsService

  return {
    fetchProviderModels: (providerId: string, tempCredential?: string) =>
      Effect.tryPromise({
        try: async () => {
          if (providerId === 'ollama') {
            const baseURL =
              tempCredential && tempCredential.trim()
                ? tempCredential.trim()
                : DEFAULT_OLLAMA_URL
            const models = await fetchOllamaModels(baseURL)
            return { id: 'ollama', name: 'Ollama', models }
          }
          if (providerId === 'lmstudio') {
            const baseURL =
              tempCredential && tempCredential.trim()
                ? tempCredential.trim()
                : DEFAULT_LMSTUDIO_URL
            const models = await fetchLMStudioModels(baseURL)
            return { id: 'lmstudio', name: 'LM Studio', models }
          }
          if (providerId === THV_LLM_PROVIDER_ID) {
            invalidateLlmConfigCache()
            const baseURL =
              tempCredential?.trim() || (await resolveGatewayBaseURL()) || ''
            const models = await fetchThvLlmModels(baseURL)
            return {
              id: THV_LLM_PROVIDER_ID,
              name: THV_LLM_PROVIDER_NAME,
              models,
            }
          }
          return null
        },
        catch: (cause) =>
          new ProviderError({
            providerId,
            cause,
            userMessage: 'Failed to discover provider models.',
          }),
      }).pipe(
        Effect.retry(
          Schedule.max([
            Schedule.exponential(Duration.millis(200)),
            Schedule.recurs(2),
          ])
        ),
        Effect.catch(() => Effect.succeed(null))
      ),

    getAllProviders: () =>
      Effect.gen(function* () {
        const providers = [...CHAT_PROVIDER_INFO] as Array<{
          id: string
          name: string
          models: string[]
        }>

        const discoverOllama = Effect.gen(function* () {
          const ollamaIndex = providers.findIndex((p) => p.id === 'ollama')
          if (ollamaIndex === -1) return
          const ollamaSettings = yield* settings.getChatSettings('ollama')
          const baseURL =
            'endpointURL' in ollamaSettings
              ? ollamaSettings.endpointURL
              : DEFAULT_OLLAMA_URL
          const ollamaModels = yield* Effect.tryPromise({
            try: () => fetchOllamaModels(baseURL),
            catch: (cause) => cause,
          }).pipe(
            Effect.catch((error) => {
              log.error('Failed to fetch Ollama models:', error)
              return Effect.succeed(null)
            })
          )
          const original = providers[ollamaIndex]
          if (original && ollamaModels) {
            providers[ollamaIndex] = {
              id: original.id,
              name: original.name,
              models: ollamaModels,
            }
          }
        })

        const discoverLmStudio = Effect.gen(function* () {
          const lmstudioIndex = providers.findIndex((p) => p.id === 'lmstudio')
          if (lmstudioIndex === -1) return
          const lmstudioSettings = yield* settings.getChatSettings('lmstudio')
          const baseURL =
            'endpointURL' in lmstudioSettings
              ? lmstudioSettings.endpointURL
              : DEFAULT_LMSTUDIO_URL
          const lmstudioModels = yield* Effect.tryPromise({
            try: () => fetchLMStudioModels(baseURL),
            catch: (cause) => cause,
          }).pipe(
            Effect.catch((error) => {
              log.error('Failed to fetch LM Studio models:', error)
              return Effect.succeed(null)
            })
          )
          const original = providers[lmstudioIndex]
          if (original && lmstudioModels) {
            providers[lmstudioIndex] = {
              id: original.id,
              name: original.name,
              models: lmstudioModels,
            }
          }
        })

        const discoverOpenRouter = Effect.gen(function* () {
          const openRouterIndex = providers.findIndex(
            (p) => p.id === 'openrouter'
          )
          if (openRouterIndex === -1) return
          const openRouterSettings =
            yield* settings.getChatSettings('openrouter')
          if (!(
            'apiKey' in openRouterSettings &&
            typeof openRouterSettings.apiKey === 'string' &&
            openRouterSettings.apiKey.trim() !== ''
          )) {
            return
          }
          const openRouterModels = yield* Effect.tryPromise({
            try: () => fetchOpenRouterModels(),
            catch: (cause) => cause,
          }).pipe(
            Effect.catch((error) => {
              log.error(
                'Failed to fetch OpenRouter models, using fallback:',
                error
              )
              return Effect.succeed(null)
            })
          )
          const original = providers[openRouterIndex]
          if (original && openRouterModels) {
            providers[openRouterIndex] = {
              id: original.id,
              name: original.name,
              models: openRouterModels,
            }
          }
        })

        const discoverThvLlm = Effect.gen(function* () {
          const thvLlmIndex = providers.findIndex(
            (p) => p.id === THV_LLM_PROVIDER_ID
          )
          if (thvLlmIndex === -1) return

          // Check opt-in before spawning `thv llm config show` CLI subprocess.
          const gatewaySettings =
            yield* settings.getChatSettings(THV_LLM_PROVIDER_ID)
          const playgroundEnabled = Boolean(
            'endpointURL' in gatewaySettings &&
            gatewaySettings.endpointURL.trim()
          )
          if (!playgroundEnabled) return

          const llmConfig = yield* Effect.tryPromise({
            try: () => readLlmConfig(),
            catch: (cause) => cause,
          }).pipe(Effect.catch(() => Effect.succeed(null)))

          if (!isLlmConfigured(llmConfig)) return

          const baseURL = buildLoopbackBaseURL(effectiveListenPort(llmConfig))
          const gatewayModels = baseURL
            ? yield* Effect.tryPromise({
                try: () => fetchThvLlmModels(baseURL),
                catch: (cause) => cause,
              }).pipe(
                Effect.catch((error) => {
                  log.error('Failed to fetch Stacklok Gateway models:', error)
                  return Effect.succeed([...getLastKnownGatewayModels()])
                })
              )
            : [...getLastKnownGatewayModels()]

          const original = providers[thvLlmIndex]
          if (original) {
            providers[thvLlmIndex] = {
              id: original.id,
              name: original.name,
              models: gatewayModels,
            }
          }
        })

        yield* Effect.all(
          [
            discoverOllama,
            discoverLmStudio,
            discoverOpenRouter,
            discoverThvLlm,
          ],
          { concurrency: 'unbounded' }
        )

        return providers
      }),
  }
})

export class ProvidersService extends Context.Service<
  ProvidersService,
  Effect.Success<typeof makeProvidersService>
>()('chat/ProvidersService') {
  static readonly layer = Layer.effect(ProvidersService, makeProvidersService)
  static readonly Default = ProvidersService.layer.pipe(
    Layer.provide(SettingsService.Default)
  )
}
