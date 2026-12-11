import type { CoreWorkload } from '@common/api/generated/types.gen'
import type { PermissionsProfile } from '@common/api/registry-types'
import { z } from 'zod/v4'

export const REMOTE_MCP_AUTH_TYPES = {
  AutoDiscovered: 'auto_discovered',
  OAuth2: 'oauth2',
  OIDC: 'oidc',
  BearerToken: 'bearer_token',
} as const

export type RemoteMcpAuthType =
  (typeof REMOTE_MCP_AUTH_TYPES)[keyof typeof REMOTE_MCP_AUTH_TYPES]

export const NETWORK_ACCESS_MODES = {
  None: 'none',
  Host: 'host',
  Proxy: 'proxy',
} as const

export type NetworkAccessMode =
  (typeof NETWORK_ACCESS_MODES)[keyof typeof NETWORK_ACCESS_MODES]

export const ALLOWED_DESTINATIONS = {
  Anywhere: 'anywhere',
  Selected: 'selected',
} as const

export type AllowedDestinations =
  (typeof ALLOWED_DESTINATIONS)[keyof typeof ALLOWED_DESTINATIONS]

const remoteMcpAuthTypeSchema = z.enum([
  REMOTE_MCP_AUTH_TYPES.AutoDiscovered,
  REMOTE_MCP_AUTH_TYPES.OAuth2,
  REMOTE_MCP_AUTH_TYPES.OIDC,
  REMOTE_MCP_AUTH_TYPES.BearerToken,
])

const createNameSchema = (workloads: CoreWorkload[]) => {
  const nameValidation = z
    .union([z.string(), z.undefined()])
    .transform((val) => val ?? '')
    .pipe(
      z
        .string()
        .nonempty('Name is required')
        .refine(
          (value) => value.length === 0 || /^[a-zA-Z0-9._-]+$/.test(value),
          'Invalid server name: it can only contain alphanumeric characters, dots, hyphens, and underscores.'
        )
        .refine(
          (value) => !workloads.some((w) => w.name === value),
          'This name is already in use'
        )
    )

  return z.object({
    name: nameValidation,
  })
}

const createBasicEnvVarsSchema = () =>
  z.object({
    envVars: z.array(
      z.object({
        name: z.string().nonempty('Name is required'),
        value: z.string().nonempty('Value is required'),
      })
    ),
  })
const createBasicSecretsSchema = () =>
  z.object({
    secrets: z.array(
      z.object({
        name: z.string().nonempty('Name is required'),
        value: z.object({
          secret: z.string().nonempty('Secret is required'),
          isFromStore: z.boolean(),
        }),
      })
    ),
  })

const createCommandArgumentsSchema = () => {
  return z.object({
    cmd_arguments: z.array(z.string()).optional(),
  })
}

const createNetworkConfigSchema = () => {
  return z.object({
    networkAccess: z.enum([
      NETWORK_ACCESS_MODES.None,
      NETWORK_ACCESS_MODES.Host,
      NETWORK_ACCESS_MODES.Proxy,
    ]),
    allowedDestinations: z.enum([
      ALLOWED_DESTINATIONS.Anywhere,
      ALLOWED_DESTINATIONS.Selected,
    ]),
    allowHostAccess: z.boolean().optional(),
    allowedHosts: z
      .array(
        z.object({
          value: z.string(),
        })
      )
      .optional(),
    allowedPorts: z
      .array(
        z.object({
          value: z.string(),
        })
      )
      .optional(),
  })
}

const createPermissionProfileSchema = () => {
  const inboundSchema = z.object({
    allow_host: z.array(z.string()).optional(),
  })

  const outboundSchema = z.object({
    allow_host: z.array(z.string()).optional(),
    allow_port: z.array(z.number()).optional(),
    insecure_allow_all: z.boolean().optional(),
  })

  const networkSchema = z.object({
    inbound: inboundSchema.optional(),
    mode: z.string().optional(),
    outbound: outboundSchema.optional(),
  })

  const schema: z.ZodType<PermissionsProfile> = z
    .object({
      name: z.string().optional(),
      network: networkSchema.optional(),
      privileged: z.boolean().optional(),
      read: z.array(z.string()).optional(),
      write: z.array(z.string()).optional(),
    })
    .partial()

  return schema
}

const createVolumesSchema = () => {
  return z.object({
    volumes: z
      .array(
        z.object({
          host: z.string(),
          container: z.string(),
          accessMode: z.enum(['ro', 'rw']).optional(),
        })
      )
      .optional(),
  })
}

const createToolsSchema = () => {
  return z.object({
    tools: z.array(z.string()).optional().nullable(),
  })
}

const createToolsOverrideSchema = () => {
  return z.object({
    tools_override: z
      .record(
        z.string(),
        z.object({
          name: z.string().optional(),
          description: z.string().optional(),
        })
      )
      .optional()
      .nullable(),
  })
}

const createTransportConfigSchema = () => {
  return z.object({
    transport: z.union(
      [z.literal('sse'), z.literal('stdio'), z.literal('streamable-http')],
      'Please select either SSE, stdio, or streamable-http.'
    ),
    target_port: z.number().optional(),
  })
}

const createProxyConfigSchema = () => {
  return z.object({
    proxy_mode: z
      .union([z.literal('sse'), z.literal('streamable-http')])
      .optional(),
    proxy_port: z
      .number()
      .refine((val) => val >= 1024 && val <= 65535, {
        message: 'Port must be between 1024 and 65535',
      })
      .optional(),
  })
}

const ALLOWED_HOST_DOMAIN_REGEX = /^\.?([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/
const IPV4_OCTET_REGEX = /^(0|[1-9]\d{0,2})$/

export function isValidAllowedHost(host: string): boolean {
  if (ALLOWED_HOST_DOMAIN_REGEX.test(host)) {
    return true
  }

  // Exact IPv4 literal (e.g. 10.0.0.5, 192.168.1.10)
  const ipv4Parts = host.split('.')
  if (
    ipv4Parts.length === 4 &&
    ipv4Parts.every(
      (part) => IPV4_OCTET_REGEX.test(part) && Number(part) <= 255
    )
  ) {
    return true
  }

  // Exact IPv6 literal (e.g. fd00::1, 2001:db8::1)
  if (host.includes(':') && !/[\s/?#@[\]]/.test(host)) {
    try {
      new URL(`http://[${host}]`)
      return true
    } catch {
      return false
    }
  }

  return false
}

export const addNetworkValidation = (ctx: z.RefinementCtx, data: unknown) => {
  const networkData = data as {
    networkAccess?: NetworkAccessMode
    allowedDestinations?: AllowedDestinations
    allowedHosts?: Array<{ value: string }>
    allowedPorts?: Array<{ value: string }>
  }
  // Skip validation unless the user is restricting the proxy to selected destinations
  if (
    networkData.networkAccess !== NETWORK_ACCESS_MODES.Proxy ||
    networkData.allowedDestinations !== ALLOWED_DESTINATIONS.Selected
  ) {
    return
  }

  // Validate allowedHosts only when network isolation is enabled
  networkData.allowedHosts?.forEach((host, index) => {
    if (host.value.trim() !== '' && !isValidAllowedHost(host.value)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid host format',
        path: ['allowedHosts', index, 'value'],
      })
    }
  })

  // Validate allowedPorts only when network isolation is enabled
  networkData.allowedPorts?.forEach((port, index) => {
    if (port.value.trim() !== '') {
      const num = parseInt(port.value, 10)
      if (isNaN(num) || num < 1 || num > 65535) {
        ctx.addIssue({
          code: 'custom',
          message: 'Port must be a number between 1 and 65535',
          path: ['allowedPorts', index, 'value'],
        })
      }
    }
  })
}

// Utility functions for dynamic schema creation
const createDynamicNameSchema = () => {
  return z.string()
}

// --------
// REGISTRY SERVER

const createRegistrySecretsSchema = (
  secrets: Array<{ name?: string; required?: boolean }>,
  isEmptyValueFn: (value: unknown) => boolean
) => {
  const secretNameSchema = createDynamicNameSchema()

  const secretObjSchema = z
    .object({
      name: secretNameSchema,
      value: z.object({
        secret: z.string(),
        isFromStore: z.boolean(),
      }),
    })
    .refine(
      (d) => {
        const isRequired = secrets.find((s) => s.name === d.name)?.required
        if (isRequired && isEmptyValueFn(d.value?.secret)) {
          return false
        }
        return true
      },
      {
        message: 'This secret is required',
        path: ['value'],
      }
    )

  return z.object({
    secrets: secretObjSchema.array(),
  })
}

const createRegistryEnvVarsSchema = (
  envVars: Array<{ name?: string; required?: boolean }>,
  isEmptyValueFn: (value: unknown) => boolean
) => {
  const envVarNameSchema = createDynamicNameSchema()

  const envVarSchema = z
    .object({
      name: envVarNameSchema,
      value: z.string().optional(),
    })
    .refine(
      (d) => {
        const isRequired = envVars.find((s) => s.name === d.name)?.required
        if (isRequired && isEmptyValueFn(d.value)) {
          return false
        }
        return true
      },
      {
        message: 'This environment variable is required',
        path: ['value'],
      }
    )

  return z.object({
    envVars: envVarSchema.array(),
  })
}

export const createRegistrySchema = (
  workloads: CoreWorkload[],
  envVars: Array<{ name?: string; required?: boolean }>,
  secrets: Array<{ name?: string; required?: boolean }>,
  isEmptyValueFn: (value: unknown) => boolean
) => {
  const nameSchema = createNameSchema(workloads)
  const secretsSchema = createRegistrySecretsSchema(secrets, isEmptyValueFn)
  const envVarsSchema = createRegistryEnvVarsSchema(envVars, isEmptyValueFn)
  const commandArgsSchema = createCommandArgumentsSchema()
  const networkSchema = createNetworkConfigSchema()
  const volumesSchema = createVolumesSchema()
  const toolsOverrideSchema = createToolsOverrideSchema()
  const proxyConfigSchema = createProxyConfigSchema()

  return nameSchema
    .extend({
      group: z.string().min(1, 'Group is required'),
    })
    .extend(secretsSchema.shape)
    .extend(envVarsSchema.shape)
    .extend(commandArgsSchema.shape)
    .extend(networkSchema.shape)
    .extend(volumesSchema.shape)
    .extend(toolsOverrideSchema.shape)
    .extend(proxyConfigSchema.shape)
    .superRefine((data, ctx) => {
      addNetworkValidation(ctx, data)
    })
}

export const createMcpBaseSchema = (workloads: CoreWorkload[]) => {
  const nameSchema = createNameSchema(workloads)
  const envVarsSchema = createBasicEnvVarsSchema()
  const secretsSchema = createBasicSecretsSchema()
  const transportSchema = createTransportConfigSchema()
  const proxyConfigSchema = createProxyConfigSchema()
  const commandArgsSchema = createCommandArgumentsSchema()
  const networkSchema = createNetworkConfigSchema()
  const volumesSchema = createVolumesSchema()
  const toolsSchema = createToolsSchema()
  const toolsOverrideSchema = createToolsOverrideSchema()
  const permissionProfileSchema = createPermissionProfileSchema()

  const commonSchema = nameSchema
    .extend(transportSchema.shape)
    .extend(proxyConfigSchema.shape)
    .extend(commandArgsSchema.shape)
    .extend(networkSchema.shape)
    .extend(volumesSchema.shape)
    .extend(envVarsSchema.shape)
    .extend(secretsSchema.shape)
    .extend(toolsSchema.shape)
    .extend(toolsOverrideSchema.shape)
    .extend({
      group: z.string(),
      permission_profile: permissionProfileSchema.optional(),
    })

  return commonSchema
}

// --------
//  REMOTE MCP SERVER

const remoteMcpOauthConfigSchema = z.object({
  authorize_url: z.string().optional(),
  callback_port: z.number().optional(),
  client_id: z.string().optional(),
  bearer_token: z
    .object({
      name: z.string(),
      value: z.object({
        secret: z.string(),
        isFromStore: z.boolean(),
      }),
    })
    .optional(),
  client_secret: z
    .object({
      name: z.string(),
      value: z.object({
        secret: z.string(),
        isFromStore: z.boolean(),
      }),
    })
    .optional(),
  issuer: z.string().optional(),
  oauth_params: z.record(z.string(), z.string()).optional(),
  resource: z.string().optional(),
  scopes: z.string().optional(),
  skip_browser: z.boolean(),
  token_url: z.string().optional(),
  use_pkce: z.boolean(),
})

const headerForwardConfigSchema = z.object({
  add_headers_from_secret: z
    .array(
      z.object({
        header_name: z.string(),
        secret: z.object({
          name: z.string(),
          value: z.object({
            secret: z.string(),
            isFromStore: z.boolean(),
          }),
        }),
      })
    )
    .optional(),
  add_plaintext_headers: z
    .array(
      z.object({
        header_name: z.string(),
        header_value: z.string(),
      })
    )
    .optional(),
})

export const createRemoteMcpBaseSchema = (workloads: CoreWorkload[]) => {
  const nameSchema = createNameSchema(workloads)
  const toolsSchema = createToolsSchema()
  const toolsOverrideSchema = createToolsOverrideSchema()
  const secretsSchema = createBasicSecretsSchema()
  const transportSchema = createTransportConfigSchema()
  const proxyConfigSchema = createProxyConfigSchema()
  const urlSchema = z.object({
    url: z.string().nonempty('The MCP server URL is required'),
  })
  const authTypeObjSchema = z.object({
    auth_type: remoteMcpAuthTypeSchema.default('auto_discovered'),
  })

  const commonSchema = nameSchema
    .extend(urlSchema.shape)
    .extend(transportSchema.shape)
    .extend(proxyConfigSchema.shape)
    .extend(secretsSchema.shape)
    .extend(urlSchema.shape)
    .extend(authTypeObjSchema.shape)
    .extend(toolsSchema.shape)
    .extend(toolsOverrideSchema.shape)
    .extend({ oauth_config: remoteMcpOauthConfigSchema })
    .extend({ header_forward: headerForwardConfigSchema.optional() })
    .extend({
      group: z.string().min(1, 'Group is required'),
    })

  return commonSchema
}
