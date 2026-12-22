import type { RegistryRemoteServerMetadata } from '@common/api/registry-types'
import type { FormSchemaRemoteMcp } from '@/common/lib/workloads/remote/form-schema-remote-mcp'
import { getRemoteAuthFieldType } from '@/common/lib/workloads/remote/form-fields-util-remote'

export function convertCreateRequestToFormData(
  createRequest: RegistryRemoteServerMetadata
): FormSchemaRemoteMcp {
  const authType = getRemoteAuthFieldType(createRequest.oauth_config)
  const baseFormData: FormSchemaRemoteMcp = {
    name: (createRequest.name || '').split('/').pop() || '',
    url: createRequest.url || '',
    transport: createRequest.transport as 'sse' | 'streamable-http',
    proxy_port: undefined,
    oauth_config: {
      skip_browser: false,
      use_pkce: createRequest.oauth_config?.use_pkce ?? true,
      authorize_url: createRequest.oauth_config?.authorize_url ?? '',
      callback_port: createRequest.oauth_config?.callback_port,
      client_id: createRequest.oauth_config?.client_id ?? '',
      client_secret: undefined,
      bearer_token: undefined,
      issuer: createRequest.oauth_config?.issuer ?? '',
      oauth_params: undefined,
      resource: createRequest.oauth_config?.resource ?? '',
      scopes: Array.isArray(createRequest.oauth_config?.scopes)
        ? createRequest.oauth_config.scopes.join(',')
        : createRequest.oauth_config?.scopes || '',
      token_url: createRequest.oauth_config?.token_url ?? '',
    },
    header_forward: {
      add_headers_from_secret: [],
      add_plaintext_headers: [],
    },
    auth_type: authType,
    group: 'default',
    secrets: [],
  }

  return baseFormData
}
