import z from 'zod/v4'
import type { CoreWorkload } from '@common/api/generated/types.gen'
import {
  createRemoteMcpBaseSchema,
  REMOTE_MCP_AUTH_TYPES,
} from '@/common/lib/form-schema-mcp'

const OAUTH_VALIDATION_RULES = {
  oauth2: [
    {
      field: 'authorize_url',
      message: 'Authorize URL is required for OAuth 2.0',
      path: ['oauth_config', 'authorize_url'],
    },
    {
      field: 'token_url',
      message: 'Token URL is required for OAuth2',
      path: ['oauth_config', 'token_url'],
    },
    {
      field: 'client_id',
      message: 'Client ID is required for OAuth 2.0',
      path: ['oauth_config', 'client_id'],
    },
  ],
  oidc: [
    {
      field: 'issuer',
      message: 'Issuer URL is required for OIDC',
      path: ['oauth_config', 'issuer'],
    },
    {
      field: 'client_id',
      message: 'Client ID is required for OIDC',
      path: ['oauth_config', 'client_id'],
    },
  ],
  bearer_token: [
    {
      field: 'bearer_token',
      message: 'Bearer token is required for Bearer authentication',
      path: ['oauth_config', 'bearer_token'],
    },
  ],
}

const validateOAuthField = (value: string | undefined): boolean =>
  Boolean(value && value.trim() !== '')

const validateSecretField = (
  value:
    | { name: string; value: { secret: string; isFromStore: boolean } }
    | undefined
): boolean =>
  Boolean(value && value.value.secret && value.value.secret.trim() !== '')

const RESOURCE_URI_SCHEME_REGEX = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//

const validateResourceUri = (value: string): string | null => {
  if (!RESOURCE_URI_SCHEME_REGEX.test(value)) {
    return 'Resource URL must include a scheme and host (e.g. https://mcp.example.com/mcp)'
  }

  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return 'Resource URL must be a valid URL with a scheme and host (e.g. https://mcp.example.com/mcp)'
  }

  if (!parsed.host) {
    return 'Resource URL must include a scheme and host (e.g. https://mcp.example.com/mcp)'
  }

  if (value.includes('#')) {
    return 'Resource URL must not contain a fragment (#)'
  }

  return null
}

export const getFormSchemaRemoteMcp = (
  workloads: CoreWorkload[],
  editingServerName?: string
) => {
  const filteredWorkloads = editingServerName
    ? workloads.filter((w) => w.name !== editingServerName)
    : workloads

  return createRemoteMcpBaseSchema(filteredWorkloads).superRefine(
    (data, ctx) => {
      const { auth_type, oauth_config } = data

      // Validate callback_port when it's provided
      const port = oauth_config?.callback_port
      if (port !== undefined && port !== null) {
        if (typeof port === 'number' && (port < 1024 || port > 65535)) {
          ctx.addIssue({
            code: 'custom',
            message: 'Port must be between 1024 and 65535',
            path: ['oauth_config', 'callback_port'],
          })
        }
      }

      // Validate resource URI when provided for non-bearer auth modes
      const trimmedResource = oauth_config?.resource?.trim()
      if (auth_type !== REMOTE_MCP_AUTH_TYPES.BearerToken && trimmedResource) {
        const resourceError = validateResourceUri(trimmedResource)
        if (resourceError) {
          ctx.addIssue({
            code: 'custom',
            message: resourceError,
            path: ['oauth_config', 'resource'],
          })
        }
      }

      // Validate OAuth/OIDC specific fields
      const validationRules =
        OAUTH_VALIDATION_RULES[auth_type as keyof typeof OAUTH_VALIDATION_RULES]

      validationRules?.forEach(({ field, message, path }) => {
        const fieldValue = (oauth_config as Record<string, unknown>)[field]

        let isValid: boolean
        if (
          field === 'client_secret' ||
          auth_type === REMOTE_MCP_AUTH_TYPES.BearerToken
        ) {
          isValid = validateSecretField(
            fieldValue as
              | {
                  name: string
                  value: { secret: string; isFromStore: boolean }
                }
              | undefined
          )
        } else {
          isValid = validateOAuthField(fieldValue as string | undefined)
        }

        if (!isValid) {
          ctx.addIssue({
            code: 'custom',
            message,
            path,
          })
        }
      })
    }
  )
}

export type FormSchemaRemoteMcp = Omit<
  z.infer<ReturnType<typeof getFormSchemaRemoteMcp>>,
  'proxy_mode'
>
