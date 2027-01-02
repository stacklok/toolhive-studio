import {
  type CoreWorkload,
  type SecretsSecretParameter,
  type PkgApiV1ListSecretsResponse as V1ListSecretsResponse,
} from '@common/api/generated/types.gen'
import type {
  PermissionsOutboundNetworkPermissions,
  V1CreateRequest,
  V1UpdateRequest,
} from '@common/api/registry-types'
import { getVolumes, mapEnvVars } from '@/common/lib/utils'
import { getProxyModeOrDefault } from '@/common/lib/proxy-mode'
import {
  ALLOWED_DESTINATIONS,
  NETWORK_ACCESS_MODES,
} from '@/common/lib/form-schema-mcp'
import type { FormSchemaLocalMcp } from './form-schema-local-mcp'

/**
 * Transforms the type specific (e.g. docker vs package manager) data from the
 * form into a request object that can be sent to the API.
 */
function transformTypeSpecificData(
  values: FormSchemaLocalMcp
): V1CreateRequest {
  const type = values.type
  switch (type) {
    case 'docker_image': {
      return {
        name: values.name,
        transport: values.transport,
        image: values.image,
      }
    }
    case 'package_manager': {
      return {
        name: values.name,
        transport: values.transport,
        image: `${values.protocol}://${values.package_name}`,
      }
    }
    default:
      throw new Error(`Unsupported type: ${type}`)
  }
}

/**
 * Combines the registry server definition, the form fields, and the newly
 * created secrets from the secret store into a single request object.
 */
export function prepareCreateWorkloadData(
  data: FormSchemaLocalMcp,
  secrets: SecretsSecretParameter[] = []
): V1CreateRequest {
  const request = transformTypeSpecificData(data)

  // Extract and transform fields with proper typing
  const cmd_arguments = data.cmd_arguments as string[] | undefined
  const envVars = data.envVars as
    Array<{ name: string; value?: string }> | undefined
  const allowedHosts = data.allowedHosts as Array<{ value: string }> | undefined
  const allowedPorts = data.allowedPorts as Array<{ value: string }> | undefined
  const volumes = data.volumes as
    | Array<{ host: string; container: string; accessMode?: 'ro' | 'rw' }>
    | undefined

  request.cmd_arguments = cmd_arguments || []
  request.env_vars = mapEnvVars(envVars || [])
  request.secrets = secrets

  const filteredHosts =
    allowedHosts
      ?.map(({ value }: { value: string }) => value)
      .filter((host: string) => host.trim() !== '') ?? []
  const filteredPorts =
    allowedPorts
      ?.map(({ value }: { value: string }) => parseInt(value, 10))
      .filter((port: number) => !isNaN(port)) ?? []

  const permission_profile =
    data.networkAccess === NETWORK_ACCESS_MODES.Proxy
      ? {
          network: {
            outbound: {
              allow_host:
                data.allowedDestinations === ALLOWED_DESTINATIONS.Selected
                  ? filteredHosts
                  : [],
              allow_port:
                data.allowedDestinations === ALLOWED_DESTINATIONS.Selected
                  ? filteredPorts
                  : [],
              insecure_allow_all:
                data.allowedDestinations === ALLOWED_DESTINATIONS.Anywhere,
            } as PermissionsOutboundNetworkPermissions,
          },
        }
      : data.networkAccess === NETWORK_ACCESS_MODES.Host
        ? { network: { mode: 'host' } }
        : undefined

  const sendProxyMode = data.transport === 'stdio'

  return {
    ...request,
    network_isolation: data.networkAccess === NETWORK_ACCESS_MODES.Proxy,
    permission_profile,
    allow_docker_gateway:
      data.networkAccess === NETWORK_ACCESS_MODES.Proxy
        ? data.allowHostAccess
        : undefined,
    volumes: getVolumes(volumes ?? []),
    tools: data.tools || undefined,
    tools_override: data.tools_override || undefined,
    proxy_mode: sendProxyMode ? data.proxy_mode : undefined,
    proxy_port: data.proxy_port,
  }
}

/**
 * Converts a CoreWorkload back to form data for editing
 */
export function convertWorkloadToFormData(
  workload: CoreWorkload
): FormSchemaLocalMcp {
  const image = workload.package || ''

  // Determine type based on image format
  const isPackageManager =
    image.includes('://') &&
    ['npx://', 'uvx://', 'go://'].some((protocol) => image.startsWith(protocol))

  const proxyMode = getProxyModeOrDefault(
    workload.proxy_mode,
    workload.transport_type
  )
  const baseFormData = {
    name: workload.name || '',
    transport: (workload.transport_type || 'stdio') as
      'sse' | 'stdio' | 'streamable-http',
    ...(proxyMode ? ({ proxy_mode: proxyMode } as const) : {}),
    proxy_port: workload.port,
    group: 'default',
    target_port: workload.port,
    cmd_arguments: [],
    envVars: [],
    secrets: [],
    networkAccess: NETWORK_ACCESS_MODES.None,
    allowedDestinations: ALLOWED_DESTINATIONS.Anywhere,
    allowHostAccess: false,
    allowedHosts: [],
    allowedPorts: [],
    volumes: [],
  }

  if (isPackageManager) {
    const [protocol, packageName] = image.split('://')
    return {
      ...baseFormData,
      type: 'package_manager',
      protocol: (protocol || 'npx') as 'npx' | 'uvx' | 'go',
      package_name: packageName || '',
    }
  } else {
    return {
      ...baseFormData,
      type: 'docker_image',
      image: image || '',
      tools: workload.tools || undefined,
    }
  }
}

// The type of the GET is V1CreateRequest
export function convertCreateRequestToFormData(
  createRequest: V1CreateRequest,
  availableSecrets?: V1ListSecretsResponse
): FormSchemaLocalMcp {
  const image = createRequest.image || ''

  // Determine type based on image format
  const isPackageManager =
    image.includes('://') &&
    ['npx://', 'uvx://', 'go://'].some((protocol) => image.startsWith(protocol))

  // Validate and safely cast transport value
  const validTransports = ['sse', 'stdio', 'streamable-http'] as const
  type ValidTransport = (typeof validTransports)[number]
  const isValidTransport = (
    value: string | undefined
  ): value is ValidTransport =>
    Boolean(value && validTransports.includes(value as ValidTransport))

  const transport = isValidTransport(createRequest.transport)
    ? createRequest.transport
    : 'stdio'

  // Convert secrets from API format to form format
  const availableSecretKeys = new Set(
    availableSecrets?.keys?.map((key) => key.key).filter(Boolean) || []
  )

  const secrets = (createRequest.secrets || []).map((secret) => {
    const secretKey = secret.name || ''
    const isFromStore = availableSecretKeys.has(secretKey)

    return {
      name: secret.target || '',
      value: {
        secret: secretKey,
        isFromStore,
      },
    }
  })

  const proxyMode = getProxyModeOrDefault(createRequest.proxy_mode, transport)
  const baseFormData = {
    name: createRequest.name || '',
    transport,
    ...(createRequest.proxy_mode === 'streamable-http'
      ? { proxy_mode: 'streamable-http' as const }
      : proxyMode
        ? ({ proxy_mode: proxyMode } as const)
        : {}),
    proxy_port: createRequest.proxy_port,
    group: createRequest.group ?? 'default',
    // Preserve target_port for streamable-http proxy_mode when explicitly provided, even when transport is 'stdio'
    target_port:
      createRequest.proxy_mode === 'streamable-http' &&
      createRequest.target_port !== undefined
        ? createRequest.target_port
        : transport === 'stdio'
          ? 0
          : createRequest.target_port,
    cmd_arguments: createRequest.cmd_arguments || [],
    envVars: Object.entries(createRequest.env_vars || {}).map(
      ([name, value]: [string, string]) => ({ name, value })
    ),
    secrets,
    networkAccess:
      createRequest.permission_profile?.network?.mode === 'host'
        ? NETWORK_ACCESS_MODES.Host
        : createRequest.network_isolation
          ? NETWORK_ACCESS_MODES.Proxy
          : NETWORK_ACCESS_MODES.None,
    allowedDestinations:
      createRequest.permission_profile?.network?.outbound
        ?.insecure_allow_all === true
        ? ALLOWED_DESTINATIONS.Anywhere
        : ALLOWED_DESTINATIONS.Selected,
    allowHostAccess: createRequest.allow_docker_gateway ?? false,
    allowedHosts:
      createRequest.permission_profile?.network?.outbound?.allow_host?.map(
        (value: string) => ({ value })
      ) || [],
    allowedPorts:
      createRequest.permission_profile?.network?.outbound?.allow_port?.map(
        (port: number) => ({ value: port.toString() })
      ) || [],
    volumes:
      createRequest.volumes?.map((vol: string) => {
        // Parse volume string format "host:container:mode"
        const parts = vol.split(':')
        return {
          host: parts[0] || '',
          container: parts[1] || '',
          accessMode: (parts[2] as 'ro' | 'rw') || 'rw',
        }
      }) || [],
    permission_profile: createRequest.permission_profile,
  }

  if (isPackageManager) {
    const [protocol, packageName] = image.split('://')
    return {
      ...baseFormData,
      type: 'package_manager',
      protocol: (protocol || 'npx') as 'npx' | 'uvx' | 'go',
      package_name: packageName || '',
    }
  } else {
    return {
      ...baseFormData,
      // We're keeping tool filtering available only for local images, since it's currently supported only for images pulled from a registry.
      tools: createRequest.tools || undefined,
      tools_override: createRequest.tools_override || undefined,
      type: 'docker_image',
      image: image || '',
    }
  }
}

/**
 * Transforms form data into an update request object
 */
export function prepareUpdateLocalWorkloadData(
  data: FormSchemaLocalMcp,
  secrets: SecretsSecretParameter[] = []
): V1UpdateRequest {
  // V1UpdateRequest has a flatter structure than V1CreateRequest
  const image =
    data.type === 'docker_image'
      ? data.image
      : `${data.protocol}://${data.package_name}`

  const sendProxyMode = data.transport === 'stdio'

  const filteredHosts =
    data.allowedHosts
      ?.map((host) => host.value)
      .filter((host) => host.trim() !== '') ?? []
  const filteredPorts =
    data.allowedPorts
      ?.map((port) => parseInt(port.value, 10))
      .filter((port) => !isNaN(port)) ?? []

  const permission_profile =
    data.networkAccess === NETWORK_ACCESS_MODES.Proxy
      ? {
          network: {
            outbound: {
              allow_host:
                data.allowedDestinations === ALLOWED_DESTINATIONS.Selected
                  ? filteredHosts
                  : [],
              allow_port:
                data.allowedDestinations === ALLOWED_DESTINATIONS.Selected
                  ? filteredPorts
                  : [],
              insecure_allow_all:
                data.allowedDestinations === ALLOWED_DESTINATIONS.Anywhere,
            } as PermissionsOutboundNetworkPermissions,
          },
        }
      : data.networkAccess === NETWORK_ACCESS_MODES.Host
        ? { network: { mode: 'host' } }
        : undefined

  return {
    image,
    transport: data.transport,
    ...(sendProxyMode ? { proxy_mode: data.proxy_mode } : {}),
    proxy_port: data.proxy_port,
    group: data.group,
    target_port: data.target_port,
    cmd_arguments: data.cmd_arguments || [],
    env_vars: mapEnvVars(data.envVars),
    secrets,
    network_isolation: data.networkAccess === NETWORK_ACCESS_MODES.Proxy,
    permission_profile,
    allow_docker_gateway:
      data.networkAccess === NETWORK_ACCESS_MODES.Proxy
        ? data.allowHostAccess
        : undefined,
    volumes: getVolumes(data.volumes ?? []),
    tools: data.tools || undefined,
    tools_override: data.tools_override || undefined,
  }
}
