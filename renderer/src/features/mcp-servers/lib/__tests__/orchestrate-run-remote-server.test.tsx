import { it, expect, vi, describe, beforeEach } from 'vitest'
import type { FormSchemaRemoteMcp } from '@/common/lib/workloads/remote/form-schema-remote-mcp'
import {
  prepareCreateWorkloadData,
  prepareUpdateRemoteWorkloadData,
  convertCreateRequestToFormData,
} from '../orchestrate-run-remote-server'
import type {
  PkgApiV1CreateRequest as V1CreateRequest,
  PkgApiV1ListSecretsResponse as V1ListSecretsResponse,
} from '@common/api/generated/types.gen'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('prepareCreateWorkloadData', () => {
  it('transforms OAuth2 config with client_secret and omits auth_type/secrets', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'oauth-server',
      url: 'https://api.example.com',
      transport: 'sse',
      auth_type: 'oauth2',
      oauth_config: {
        authorize_url: 'https://oauth.example.com/authorize',
        token_url: 'https://oauth.example.com/token',
        client_id: 'my-client-id',
        client_secret: {
          name: 'oauth-secret',
          value: {
            secret: 'MY_SECRET_123',
            isFromStore: true,
          },
        },
        scopes: 'read,write,admin',
        use_pkce: true,
        skip_browser: false,
        callback_port: 8080,
      },
      secrets: [
        {
          name: 'API_KEY',
          value: {
            secret: 'MY_SECRET',
            isFromStore: true,
          },
        },
      ],
      group: 'production',
    }

    const result = prepareCreateWorkloadData(data)

    // Uses client_secret.name (the prefilled key name), not value.secret
    expect(result).toEqual({
      name: 'oauth-server',
      url: 'https://api.example.com',
      transport: 'sse',
      oauth_config: {
        authorize_url: 'https://oauth.example.com/authorize',
        token_url: 'https://oauth.example.com/token',
        client_id: 'my-client-id',
        client_secret: {
          name: 'oauth-secret',
          target: 'oauth-secret',
        },
        bearer_token: undefined,
        scopes: ['read', 'write', 'admin'],
        use_pkce: true,
        skip_browser: false,
        callback_port: 8080,
      },
      group: 'production',
      tools: undefined,
      tools_override: undefined,
    })

    expect(result).not.toHaveProperty('auth_type')
    expect(result).not.toHaveProperty('secrets')
  })

  it('handles empty and undefined scopes correctly', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'no-scopes-server',
      url: 'https://api.example.com',
      transport: 'sse',
      auth_type: 'oauth2',
      oauth_config: {
        authorize_url: 'https://oauth.example.com/authorize',
        token_url: 'https://oauth.example.com/token',
        client_id: 'client-id',
        use_pkce: true,
        skip_browser: false,
      },
      secrets: [],
      group: 'default',
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.oauth_config).toBeDefined()
    expect(result.oauth_config?.scopes).toEqual([])
    expect(result.oauth_config?.client_secret).toBeUndefined()
  })

  it('transforms bearer_token auth and sets client_secret to undefined', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'bearer-server',
      url: 'https://api.example.com',
      transport: 'sse',
      auth_type: 'bearer_token',
      oauth_config: {
        bearer_token: {
          name: 'BEARER_TOKEN_BEARER_SERVER',
          value: {
            secret: 'my-bearer-token-value',
            isFromStore: true,
          },
        },
        use_pkce: false,
        skip_browser: false,
      },
      secrets: [],
      group: 'default',
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.oauth_config?.bearer_token).toEqual({
      name: 'BEARER_TOKEN_BEARER_SERVER',
      target: 'BEARER_TOKEN_BEARER_SERVER',
    })
    expect(result.oauth_config?.client_secret).toBeUndefined()
    expect(result).not.toHaveProperty('auth_type')
  })

  it('preserves trimmed oauth_config.resource and omits blank values', () => {
    const withResource: FormSchemaRemoteMcp = {
      name: 'prm-server',
      url: 'https://mcp.local.example:8443/mcp',
      transport: 'streamable-http',
      auth_type: 'auto_discovered',
      oauth_config: {
        resource: '  https://mcp.example.com/mcp  ',
        use_pkce: true,
        skip_browser: false,
      },
      secrets: [],
      group: 'default',
    }

    const withBlankResource: FormSchemaRemoteMcp = {
      ...withResource,
      oauth_config: {
        ...withResource.oauth_config,
        resource: '   ',
      },
    }

    expect(prepareCreateWorkloadData(withResource).oauth_config?.resource).toBe(
      'https://mcp.example.com/mcp'
    )
    expect(
      prepareCreateWorkloadData(withBlankResource).oauth_config?.resource
    ).toBeUndefined()
  })

  it('omits stale oauth_config.resource when auth_type is bearer_token', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'bearer-server',
      url: 'https://api.example.com/mcp',
      transport: 'streamable-http',
      auth_type: 'bearer_token',
      oauth_config: {
        bearer_token: {
          name: 'BEARER_TOKEN_BEARER_SERVER',
          value: {
            secret: 'my-bearer-token-value',
            isFromStore: true,
          },
        },
        resource: 'https://stale.example.com/mcp',
        use_pkce: false,
        skip_browser: false,
      },
      secrets: [],
      group: 'default',
    }

    expect(
      prepareCreateWorkloadData(data).oauth_config?.resource
    ).toBeUndefined()
    expect(
      prepareUpdateRemoteWorkloadData(data).oauth_config?.resource
    ).toBeUndefined()
  })
})

describe('prepareUpdateRemoteWorkloadData', () => {
  it('transforms OAuth2 config with client_secret and omits auth_type/secrets', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'updated-oauth-server',
      url: 'https://api.updated.com',
      transport: 'streamable-http',
      auth_type: 'oauth2',
      oauth_config: {
        authorize_url: 'https://oauth.updated.com/authorize',
        token_url: 'https://oauth.updated.com/token',
        client_id: 'UPDATED_client-id',
        client_secret: {
          name: 'UPDATED_SECRET',
          value: {
            secret: 'UPDATED_SECRET_KEY',
            isFromStore: false,
          },
        },
        scopes: 'read,write',
        use_pkce: false,
        skip_browser: true,
        callback_port: 9090,
      },
      secrets: [
        {
          name: 'API_KEY',
          value: {
            secret: 'MY_SECRET',
            isFromStore: true,
          },
        },
      ],
      group: 'staging',
    }

    const result = prepareUpdateRemoteWorkloadData(data)

    expect(result).toEqual({
      name: 'updated-oauth-server',
      url: 'https://api.updated.com',
      transport: 'streamable-http',
      oauth_config: {
        authorize_url: 'https://oauth.updated.com/authorize',
        token_url: 'https://oauth.updated.com/token',
        client_id: 'UPDATED_client-id',
        client_secret: {
          name: 'UPDATED_SECRET_KEY',
          target: 'UPDATED_SECRET_KEY',
        },
        bearer_token: undefined,
        scopes: ['read', 'write'],
        use_pkce: false,
        skip_browser: true,
        callback_port: 9090,
      },
      group: 'staging',
      tools: undefined,
      tools_override: undefined,
    })

    expect(result).not.toHaveProperty('auth_type')
    expect(result).not.toHaveProperty('secrets')
  })
})

// Helper to create secret header items in the new schema format
const createSecretHeader = (
  headerName: string,
  secretName: string,
  secretValue: string,
  isFromStore: boolean
) => ({
  header_name: headerName,
  secret: {
    name: secretName,
    value: {
      secret: secretValue,
      isFromStore,
    },
  },
})

describe('prepareCreateWorkloadData - header_forward', () => {
  it('transforms header_forward arrays to API record format', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'headers-server',
      url: 'https://api.example.com',
      transport: 'sse',
      auth_type: 'auto_discovered',
      oauth_config: {
        use_pkce: false,
        skip_browser: false,
        callback_port: 8080,
      },
      header_forward: {
        add_plaintext_headers: [
          { header_name: 'X-Tenant-ID', header_value: 'tenant-123' },
          { header_name: 'X-Correlation-ID', header_value: 'corr-456' },
        ],
        add_headers_from_secret: [
          createSecretHeader(
            'Authorization',
            'MY_API_KEY',
            'my-secret-value',
            false
          ),
          createSecretHeader(
            'X-Custom-Auth',
            'CUSTOM_SECRET',
            'custom-value',
            false
          ),
        ],
      },
      secrets: [],
      group: 'default',
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.header_forward).toEqual({
      add_plaintext_headers: {
        'X-Tenant-ID': 'tenant-123',
        'X-Correlation-ID': 'corr-456',
      },
      add_headers_from_secret: {
        Authorization: 'MY_API_KEY',
        'X-Custom-Auth': 'CUSTOM_SECRET',
      },
    })
  })

  it('uses renamed secret name when collision occurs', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'collision-server',
      url: 'https://api.example.com',
      transport: 'sse',
      auth_type: 'auto_discovered',
      oauth_config: {
        use_pkce: false,
        skip_browser: false,
        callback_port: 8080,
      },
      header_forward: {
        add_plaintext_headers: [],
        add_headers_from_secret: [
          createSecretHeader(
            'Authorization',
            'MY_SECRET',
            'secret-value',
            false
          ),
        ],
      },
      secrets: [],
      group: 'default',
    }

    // Simulate collision: secret store renamed MY_SECRET to MY_SECRET_2
    const createdHeaderSecrets = [{ name: 'MY_SECRET_2', target: 'MY_SECRET' }]

    const result = prepareCreateWorkloadData(
      data,
      undefined,
      createdHeaderSecrets
    )

    expect(result.header_forward).toEqual({
      add_headers_from_secret: {
        Authorization: 'MY_SECRET_2',
      },
    })
  })

  it('returns undefined header_forward when arrays are empty', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'no-headers-server',
      url: 'https://api.example.com',
      transport: 'sse',
      auth_type: 'auto_discovered',
      oauth_config: {
        use_pkce: false,
        skip_browser: false,
        callback_port: 8080,
      },
      header_forward: {
        add_plaintext_headers: [],
        add_headers_from_secret: [],
      },
      secrets: [],
      group: 'default',
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.header_forward).toBeUndefined()
  })

  it('returns undefined header_forward when header_forward is undefined', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'undefined-headers-server',
      url: 'https://api.example.com',
      transport: 'sse',
      auth_type: 'auto_discovered',
      oauth_config: {
        use_pkce: false,
        skip_browser: false,
        callback_port: 8080,
      },
      secrets: [],
      group: 'default',
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.header_forward).toBeUndefined()
  })

  it('filters out empty header names', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'filter-headers-server',
      url: 'https://api.example.com',
      transport: 'sse',
      auth_type: 'auto_discovered',
      oauth_config: {
        use_pkce: false,
        skip_browser: false,
        callback_port: 8080,
      },
      header_forward: {
        add_plaintext_headers: [
          { header_name: 'X-Valid', header_value: 'value' },
          { header_name: '', header_value: 'ignored' },
          { header_name: '  ', header_value: 'also-ignored' },
        ],
        add_headers_from_secret: [
          createSecretHeader('Authorization', 'SECRET', 'secret-value', false),
          createSecretHeader('', 'IGNORED', 'ignored-value', false),
        ],
      },
      secrets: [],
      group: 'default',
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.header_forward).toEqual({
      add_plaintext_headers: {
        'X-Valid': 'value',
      },
      add_headers_from_secret: {
        Authorization: 'SECRET',
      },
    })
  })
})

describe('prepareUpdateRemoteWorkloadData - header_forward', () => {
  it('transforms header_forward arrays to API record format', () => {
    const data: FormSchemaRemoteMcp = {
      name: 'update-headers-server',
      url: 'https://api.example.com',
      transport: 'streamable-http',
      auth_type: 'auto_discovered',
      oauth_config: {
        use_pkce: false,
        skip_browser: false,
        callback_port: 9090,
      },
      header_forward: {
        add_plaintext_headers: [
          { header_name: 'X-Updated-Header', header_value: 'updated-value' },
        ],
        add_headers_from_secret: [
          createSecretHeader(
            'X-Secret-Header',
            'UPDATED_SECRET',
            'secret-value',
            false
          ),
        ],
      },
      secrets: [],
      group: 'staging',
    }

    const result = prepareUpdateRemoteWorkloadData(data)

    expect(result.header_forward).toEqual({
      add_plaintext_headers: {
        'X-Updated-Header': 'updated-value',
      },
      add_headers_from_secret: {
        'X-Secret-Header': 'UPDATED_SECRET',
      },
    })
  })
})

describe('convertCreateRequestToFormData', () => {
  it('converts OAuth2 request with client_secret correctly', () => {
    const createRequest: V1CreateRequest = {
      name: 'oauth-server',
      url: 'https://api.example.com',
      transport: 'sse',
      proxy_mode: 'streamable-http',
      oauth_config: {
        authorize_url: 'https://oauth.example.com/authorize',
        token_url: 'https://oauth.example.com/token',
        client_id: 'my-client-id',
        client_secret: {
          // name is the secret store key; target is the config property it maps to
          name: 'MY_SECRET_123',
          target: 'oauth_secret',
        },
        scopes: ['read', 'write', 'admin'],
        use_pkce: true,
        skip_browser: false,
        callback_port: 8080,
      },
      secrets: [],
      group: 'production',
    }

    const availableSecrets: V1ListSecretsResponse = {
      keys: [{ key: 'MY_SECRET_123' }, { key: 'STORED_SECRET' }],
    }

    const result = convertCreateRequestToFormData(
      createRequest,
      availableSecrets
    )

    expect(result).toEqual({
      name: 'oauth-server',
      url: 'https://api.example.com',
      transport: 'sse',
      proxy_port: undefined,
      auth_type: 'oauth2',
      oauth_config: {
        authorize_url: 'https://oauth.example.com/authorize',
        token_url: 'https://oauth.example.com/token',
        client_id: 'my-client-id',
        client_secret: {
          name: 'MY_SECRET_123',
          value: {
            secret: 'MY_SECRET_123',
            isFromStore: true,
          },
        },
        bearer_token: undefined,
        scopes: 'read,write,admin',
        use_pkce: true,
        skip_browser: false,
        callback_port: 8080,
        issuer: undefined,
        oauth_params: undefined,
        resource: undefined,
      },
      header_forward: {
        add_plaintext_headers: [],
        add_headers_from_secret: [],
      },
      secrets: [],
      group: 'production',
      tools: undefined,
      tools_override: undefined,
    })
  })

  it('identifies client_secret as from-store using name when name differs from target (issue #1821)', () => {
    const createRequest: V1CreateRequest = {
      name: 'github-remote',
      url: 'https://api.github.com/mcp',
      transport: 'sse',
      proxy_mode: 'streamable-http',
      oauth_config: {
        authorize_url: 'https://github.com/login/oauth/authorize',
        client_id: 'my-github-client-id',
        // name is the secret store key; target is the config property it maps to
        client_secret: {
          name: 'OAUTH_CLIENT_SECRET_GITHUB_REMOTE',
          target: 'oauth_secret',
        },
        use_pkce: true,
        skip_browser: false,
      },
    }

    const availableSecrets: V1ListSecretsResponse = {
      keys: [{ key: 'OAUTH_CLIENT_SECRET_GITHUB_REMOTE' }],
    }

    const result = convertCreateRequestToFormData(
      createRequest,
      availableSecrets
    )

    // Must use name (the store key) — not target — for both value.secret and isFromStore
    expect(result.oauth_config.client_secret).toEqual({
      name: 'OAUTH_CLIENT_SECRET_GITHUB_REMOTE',
      value: {
        secret: 'OAUTH_CLIENT_SECRET_GITHUB_REMOTE',
        isFromStore: true,
      },
    })
  })

  it('handles client_secret not in available secrets', () => {
    const createRequest: V1CreateRequest = {
      name: 'NEW_SECRET-server',
      url: 'https://api.example.com',
      transport: 'sse',
      proxy_mode: 'streamable-http',
      oauth_config: {
        authorize_url: 'https://oauth.example.com/authorize',
        token_url: 'https://oauth.example.com/token',
        client_id: 'client-id',
        client_secret: {
          name: 'NEW_SECRET-name',
          target: 'NEW_SECRET-key',
        },
        use_pkce: true,
        skip_browser: false,
      },
    }

    const availableSecrets: V1ListSecretsResponse = {
      keys: [{ key: 'DIFFERENT_SECRET' }],
    }

    const result = convertCreateRequestToFormData(
      createRequest,
      availableSecrets
    )

    expect(result.oauth_config).toBeDefined()
    // value.secret and isFromStore use name (the store key), not target
    expect(result.oauth_config.client_secret).toEqual({
      name: 'NEW_SECRET-name',
      value: {
        secret: 'NEW_SECRET-name',
        isFromStore: false,
      },
    })
  })

  it('preserves oauth_config.resource when converting an existing server for edit', () => {
    const createRequest: V1CreateRequest = {
      name: 'prm-server',
      url: 'https://mcp.local.example:8443/mcp',
      transport: 'streamable-http',
      oauth_config: {
        resource: 'https://mcp.example.com/mcp',
        callback_port: 8080,
      },
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.oauth_config.resource).toBe('https://mcp.example.com/mcp')
  })

  it('handles empty secrets list', () => {
    const createRequest: V1CreateRequest = {
      name: 'no-secrets-server',
      url: 'https://api.example.com',
      transport: 'sse',
      proxy_mode: 'streamable-http',
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.secrets).toEqual([])
    expect(result.auth_type).toBe('auto_discovered')
  })

  it('converts header_forward records to form arrays', () => {
    const createRequest: V1CreateRequest = {
      name: 'headers-server',
      url: 'https://api.example.com',
      transport: 'sse',
      header_forward: {
        add_plaintext_headers: {
          'X-Tenant-ID': 'tenant-123',
          'X-Correlation-ID': 'corr-456',
        },
        add_headers_from_secret: {
          Authorization: 'MY_API_KEY',
          'X-Custom-Auth': 'CUSTOM_SECRET',
        },
      },
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.header_forward).toEqual({
      add_plaintext_headers: [
        { header_name: 'X-Tenant-ID', header_value: 'tenant-123' },
        { header_name: 'X-Correlation-ID', header_value: 'corr-456' },
      ],
      add_headers_from_secret: [
        createSecretHeader('Authorization', 'MY_API_KEY', 'MY_API_KEY', false),
        createSecretHeader(
          'X-Custom-Auth',
          'CUSTOM_SECRET',
          'CUSTOM_SECRET',
          false
        ),
      ],
    })
  })

  it('returns empty arrays when header_forward is undefined', () => {
    const createRequest: V1CreateRequest = {
      name: 'no-headers-server',
      url: 'https://api.example.com',
      transport: 'sse',
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.header_forward).toEqual({
      add_plaintext_headers: [],
      add_headers_from_secret: [],
    })
  })

  it('handles partial header_forward with only plaintext headers', () => {
    const createRequest: V1CreateRequest = {
      name: 'partial-headers-server',
      url: 'https://api.example.com',
      transport: 'sse',
      header_forward: {
        add_plaintext_headers: {
          'X-Only-Plaintext': 'value',
        },
      },
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.header_forward).toEqual({
      add_plaintext_headers: [
        { header_name: 'X-Only-Plaintext', header_value: 'value' },
      ],
      add_headers_from_secret: [],
    })
  })

  it('handles partial header_forward with only secret headers', () => {
    const createRequest: V1CreateRequest = {
      name: 'secrets-only-server',
      url: 'https://api.example.com',
      transport: 'sse',
      header_forward: {
        add_headers_from_secret: {
          Authorization: 'API_SECRET',
        },
      },
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.header_forward).toEqual({
      add_plaintext_headers: [],
      add_headers_from_secret: [
        createSecretHeader('Authorization', 'API_SECRET', 'API_SECRET', false),
      ],
    })
  })
})
