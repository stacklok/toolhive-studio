import { describe, expect, it, vi, afterEach } from 'vitest'
import {
  gatewayFetch,
  gatewayFetchFromInput,
  isAuthenticationRequiredResponse,
  readResponseTextWithTimeout,
  resolveGatewayFetchInput,
} from '../fetch'

describe('isAuthenticationRequiredResponse', () => {
  it('returns false for non-401 responses', () => {
    expect(
      isAuthenticationRequiredResponse(new Response('', { status: 200 }), '{}')
    ).toBe(false)
  })

  it('returns true for 401 with authentication_required error', () => {
    expect(
      isAuthenticationRequiredResponse(
        new Response('', { status: 401 }),
        JSON.stringify({ error: 'authentication_required' })
      )
    ).toBe(true)
  })

  it('returns true for 401 with authentication text in body', () => {
    expect(
      isAuthenticationRequiredResponse(
        new Response('', { status: 401 }),
        'Authentication required'
      )
    ).toBe(true)
  })

  it('treats a 401 with no body as authentication required', () => {
    expect(
      isAuthenticationRequiredResponse(new Response('', { status: 401 }))
    ).toBe(true)
  })

  it('returns false for 401 JSON that is not an auth challenge', () => {
    expect(
      isAuthenticationRequiredResponse(
        new Response('', { status: 401 }),
        JSON.stringify({ error: 'quota_exceeded' })
      )
    ).toBe(false)
  })

  it('falls back to a text match when the 401 body is not JSON', () => {
    expect(
      isAuthenticationRequiredResponse(
        new Response('', { status: 401 }),
        'not-json'
      )
    ).toBe(false)
  })
})

describe('gatewayFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('refuses redirects on loopback requests', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await gatewayFetch('http://127.0.0.1:14000/v1/models', {
      headers: { Authorization: 'Bearer thv-proxy' },
    })

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:14000/v1/models',
      expect.objectContaining({
        redirect: 'manual',
        headers: { Authorization: 'Bearer thv-proxy' },
      })
    )
  })

  it('unwraps Request input before calling fetch', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await gatewayFetchFromInput(
      new Request('http://127.0.0.1:14000/v1/messages', { method: 'POST' })
    )

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:14000/v1/messages',
      expect.objectContaining({
        method: 'POST',
        redirect: 'manual',
      })
    )
  })

  it('aborts headers fetch when timeoutMs elapses', async () => {
    vi.useFakeTimers()
    try {
      let capturedSignal: AbortSignal | undefined
      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason)
          })
        })
      })
      vi.stubGlobal('fetch', fetchMock)

      const promise = gatewayFetch('http://127.0.0.1:14000/v1/models', {
        timeoutMs: 2_000,
      })
      const assertion = expect(promise).rejects.toMatchObject({
        name: 'TimeoutError',
        message: 'Gateway request timed out after 2000ms',
      })

      await vi.advanceTimersByTimeAsync(2_000)
      await assertion
      expect(capturedSignal?.aborted).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('propagates a caller-provided AbortSignal', async () => {
    let capturedSignal: AbortSignal | undefined
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason)
        })
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const callerController = new AbortController()
    const promise = gatewayFetch('http://127.0.0.1:14000/v1/models', {
      signal: callerController.signal,
    })

    const callerReason = new Error('cancelled by caller')
    callerController.abort(callerReason)

    await expect(promise).rejects.toThrow('cancelled by caller')
    expect(capturedSignal?.aborted).toBe(true)
  })
})

describe('readResponseTextWithTimeout', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('aborts and rejects when response body reading stalls past timeoutMs', async () => {
    vi.useFakeTimers()
    const cancelSpy = vi.fn().mockResolvedValue(undefined)
    const onTimeout = vi.fn()
    const stalledResponse = {
      text: () => new Promise<string>(() => {}),
      body: { cancel: cancelSpy },
    } as unknown as Response

    const promise = readResponseTextWithTimeout(
      stalledResponse,
      3_000,
      onTimeout
    )
    const assertion = expect(promise).rejects.toMatchObject({
      name: 'TimeoutError',
      message: 'Gateway request timed out after 3000ms',
    })

    await vi.advanceTimersByTimeAsync(3_000)
    await assertion
    expect(onTimeout).toHaveBeenCalledTimes(1)
    expect(cancelSpy).toHaveBeenCalledTimes(1)
  })

  it('returns body text when reading finishes before timeoutMs', async () => {
    vi.useFakeTimers()
    const onTimeout = vi.fn()
    const response = new Response('{"data":[]}', { status: 200 })

    const text = await readResponseTextWithTimeout(response, 3_000, onTimeout)

    expect(text).toBe('{"data":[]}')
    expect(onTimeout).not.toHaveBeenCalled()
  })
})

describe('resolveGatewayFetchInput', () => {
  it('passes string URLs through', () => {
    expect(
      resolveGatewayFetchInput('http://127.0.0.1:14000/v1/chat/completions')
    ).toEqual({
      url: 'http://127.0.0.1:14000/v1/chat/completions',
      init: undefined,
    })
  })

  it('uses href for URL objects', () => {
    expect(
      resolveGatewayFetchInput(new URL('http://127.0.0.1:14000/v1/models'))
    ).toEqual({
      url: 'http://127.0.0.1:14000/v1/models',
      init: undefined,
    })
  })

  it('reads url and request fields from a Request object', () => {
    const request = new Request('http://127.0.0.1:14000/v1/messages', {
      method: 'POST',
      headers: { 'x-test': '1' },
      body: '{"ok":true}',
    })
    const resolved = resolveGatewayFetchInput(request)

    expect(resolved.url).toBe('http://127.0.0.1:14000/v1/messages')
    expect(resolved.init?.method).toBe('POST')
    expect(resolved.url).not.toBe('[object Request]')
  })

  it('lets init override Request fields', () => {
    const request = new Request('http://127.0.0.1:14000/v1/messages', {
      method: 'POST',
    })
    const resolved = resolveGatewayFetchInput(request, { method: 'GET' })

    expect(resolved.init?.method).toBe('GET')
  })
})
