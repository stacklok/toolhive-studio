type GatewayFetchInit = RequestInit & { timeoutMs?: number }

/** Normalize fetch() input so Request objects are not stringified to `[object Request]`. */
export function resolveGatewayFetchInput(
  input: RequestInfo | URL,
  init?: GatewayFetchInit
): { url: string; init?: GatewayFetchInit } {
  if (typeof input === 'string') {
    return { url: input, init }
  }
  if (input instanceof URL) {
    return { url: input.href, init }
  }
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return {
      url: input.url,
      init: {
        method: input.method,
        headers: input.headers,
        body: input.body,
        ...init,
      },
    }
  }
  return { url: String(input), init }
}

export async function gatewayFetchFromInput(
  input: RequestInfo | URL,
  init?: GatewayFetchInit
): Promise<Response> {
  const resolved = resolveGatewayFetchInput(input, init)
  return gatewayFetch(resolved.url, resolved.init)
}

export function createGatewayTimeoutError(timeoutMs: number): Error {
  const error = new Error(`Gateway request timed out after ${timeoutMs}ms`)
  error.name = 'TimeoutError'
  return error
}

/**
 * Reads a Response body as text within the given timeout budget.
 * Ensures a proxy that sends headers promptly and then stalls mid-body
 * cannot hang the caller indefinitely.
 */
export async function readResponseTextWithTimeout(
  response: Response,
  timeoutMs: number,
  onTimeout?: () => void
): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const textPromise = response.text()
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout?.()
      void response.body?.cancel().catch(() => {})
      reject(createGatewayTimeoutError(timeoutMs))
    }, timeoutMs)
  })

  // Prevent an unhandled rejection if textPromise rejects after timeout wins
  void textPromise.catch(() => {})

  try {
    return await Promise.race([textPromise, timeoutPromise])
  } finally {
    clearTimeout(timer)
  }
}

/** Refuse redirects so a hostile loopback listener cannot bounce requests off-host. */
export async function gatewayFetch(
  url: string,
  init: GatewayFetchInit = {}
): Promise<Response> {
  const { timeoutMs = 15_000, signal: callerSignal, ...requestInit } = init
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(createGatewayTimeoutError(timeoutMs)),
    timeoutMs
  )
  const signal = callerSignal
    ? AbortSignal.any([callerSignal, controller.signal])
    : controller.signal

  try {
    return await fetch(url, {
      ...requestInit,
      signal,
      redirect: 'manual',
    })
  } finally {
    clearTimeout(timer)
  }
}

export function isAuthenticationRequiredResponse(
  response: Response,
  bodyText?: string
): boolean {
  if (response.status !== 401) {
    return false
  }
  if (!bodyText) {
    return true
  }
  try {
    const parsed = JSON.parse(bodyText) as { error?: string }
    return (
      parsed.error === 'authentication_required' ||
      /authentication/i.test(bodyText)
    )
  } catch {
    return /authentication/i.test(bodyText)
  }
}
