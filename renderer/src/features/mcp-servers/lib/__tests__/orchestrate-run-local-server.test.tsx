import { it, expect, describe } from 'vitest'
import type { FormSchemaLocalMcp } from '../form-schema-local-mcp'
import {
  prepareCreateWorkloadData,
  convertWorkloadToFormData,
  convertCreateRequestToFormData,
  prepareUpdateLocalWorkloadData,
} from '../orchestrate-run-local-server'
import type {
  SecretsSecretParameter,
  CoreWorkload,
  PkgApiV1ListSecretsResponse as V1ListSecretsResponse,
} from '@common/api/generated/types.gen'
import type { V1CreateRequest } from '@common/api/registry-types'

describe('prepareCreateWorkloadData', () => {
  it('prepares data for docker image type', () => {
    const data: FormSchemaLocalMcp = {
      image: 'ghcr.io/github/github-mcp-server',
      name: 'foo-bar',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [
        { name: 'DEBUG', value: 'true' },
        { name: 'PORT', value: '8080' },
      ],
      secrets: [],
      cmd_arguments: ['--debug', '--port', '8080'],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const secrets: SecretsSecretParameter[] = [
      { name: 'secret-key', target: 'API_TOKEN' },
    ]

    const result = prepareCreateWorkloadData(data, secrets)

    expect(result).toEqual({
      name: 'foo-bar',
      image: 'ghcr.io/github/github-mcp-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      cmd_arguments: ['--debug', '--port', '8080'],
      env_vars: { DEBUG: 'true', PORT: '8080' },
      secrets: [{ name: 'secret-key', target: 'API_TOKEN' }],
      network_isolation: false,
      permission_profile: undefined,
      volumes: [],
    })
  })

  it('prepares data for package manager type', () => {
    const data: FormSchemaLocalMcp = {
      package_name: 'my-package',
      protocol: 'npx',
      name: 'npm-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'package_manager',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result).toEqual({
      name: 'npm-server',
      image: 'npx://my-package',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      cmd_arguments: [],
      env_vars: {},
      secrets: [],
      network_isolation: false,
      permission_profile: undefined,
      volumes: [],
    })
  })

  it('filters out environment variables with empty values', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [
        { name: 'DEBUG', value: 'true' },
        { name: 'EMPTY_VAR', value: '' },
        { name: 'WHITESPACE_VAR', value: '   ' },
        { name: 'VALID_VAR', value: 'value' },
      ],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.env_vars).toEqual({ DEBUG: 'true', VALID_VAR: 'value' })
  })

  it('configure volumes', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [
        { name: 'DEBUG', value: 'true' },
        { name: 'EMPTY_VAR', value: '' },
        { name: 'WHITESPACE_VAR', value: '   ' },
        { name: 'VALID_VAR', value: 'value' },
      ],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [
        {
          host: '/path/to/host',
          container: '/path/to/container',
        },
        {
          host: '/path/to/host',
          container: '/path/to/container',
          accessMode: 'ro',
        },
      ],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.volumes).toEqual([
      '/path/to/host:/path/to/container',
      '/path/to/host:/path/to/container:ro',
    ])
  })

  it('handles empty command arguments', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.cmd_arguments).toEqual([])
  })

  it('handles command arguments with multiple spaces', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: ['--flag1', '--flag2=value', '--flag3'],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.cmd_arguments).toEqual([
      '--flag1',
      '--flag2=value',
      '--flag3',
    ])
  })

  it('works without secrets parameter', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.secrets).toEqual([])
  })

  it('includes network isolation data when enabled with selected destinations', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'proxy',
      allowedDestinations: 'selected',
      allowedHosts: [{ value: 'example.com' }, { value: '.subdomain.com' }],
      allowedPorts: [{ value: '8080' }, { value: '443' }],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.network_isolation).toBe(true)
    expect(result.permission_profile).toEqual({
      network: {
        outbound: {
          allow_host: ['example.com', '.subdomain.com'],
          allow_port: [8080, 443],
          insecure_allow_all: false,
        },
      },
    })
  })

  it('sets insecure_allow_all when isolating with anywhere destinations', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'proxy',
      allowedDestinations: 'anywhere',
      allowedHosts: [{ value: 'example.com' }],
      allowedPorts: [{ value: '8080' }],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.network_isolation).toBe(true)
    expect(result.permission_profile).toEqual({
      network: {
        outbound: {
          allow_host: [],
          allow_port: [],
          insecure_allow_all: true,
        },
      },
    })
  })

  it('sends host networking mode when network access is set to host', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'host',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.network_isolation).toBe(false)
    expect(result.permission_profile).toEqual({
      network: { mode: 'host' },
    })
  })

  it('sends allow_docker_gateway when host access is enabled under proxy isolation', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'proxy',
      allowedDestinations: 'anywhere',
      allowHostAccess: true,
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.allow_docker_gateway).toBe(true)
  })

  it('omits allow_docker_gateway when network access is not proxy', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'host',
      allowedDestinations: 'anywhere',
      allowHostAccess: true,
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.allow_docker_gateway).toBeUndefined()
  })

  it('excludes network isolation data when set to no isolation', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [{ value: 'example.com' }],
      allowedPorts: [{ value: '8080' }],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.network_isolation).toBe(false)
    expect(result.permission_profile).toBeUndefined()
  })

  it('sends proxy mode for stdio transport', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'sse',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [{ value: 'example.com' }],
      allowedPorts: [{ value: '8080' }],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)
    expect(result.proxy_mode).toBe('sse')
  })

  it('ignores invalid allowedHosts and allowedPorts when network isolation is disabled', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [{ value: 'invalid-host.com' }],
      allowedPorts: [{ value: '999999' }],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.network_isolation).toBe(false)
    expect(result.permission_profile).toBeUndefined()

    expect(() => prepareCreateWorkloadData(data)).not.toThrow()
  })

  it('includes tools field when provided for docker image', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
      tools: ['tool1', 'tool2', 'tool3'],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.tools).toEqual(['tool1', 'tool2', 'tool3'])
  })

  it('excludes tools field when not provided', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.tools).toBeUndefined()
  })

  it('converts empty tools array correctly', () => {
    const data: FormSchemaLocalMcp = {
      image: 'test-image',
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      envVars: [],
      secrets: [],
      cmd_arguments: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
      tools: [],
    }

    const result = prepareCreateWorkloadData(data)

    expect(result.tools).toEqual([])
  })
})

describe('convertWorkloadToFormData', () => {
  it('converts docker workload to form data', () => {
    const workload: CoreWorkload = {
      name: 'docker-server',
      package: 'ghcr.io/test/server',
      transport_type: 'stdio',
    }

    const result = convertWorkloadToFormData(workload)

    expect(result).toEqual({
      name: 'docker-server',
      transport: 'stdio',
      proxy_port: undefined,
      group: 'default',
      target_port: undefined,
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowHostAccess: false,
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
      type: 'docker_image',
      image: 'ghcr.io/test/server',
      tools: undefined,
    })
  })

  it('converts package manager workload to form data', () => {
    const workload: CoreWorkload = {
      name: 'npm-server',
      package: 'npx://my-package',
      transport_type: 'sse',
      port: 8080,
    }

    const result = convertWorkloadToFormData(workload)

    expect(result).toEqual({
      name: 'npm-server',
      transport: 'sse',
      proxy_mode: 'streamable-http',
      proxy_port: 8080,
      group: 'default',
      target_port: 8080,
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowHostAccess: false,
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
      type: 'package_manager',
      protocol: 'npx',
      package_name: 'my-package',
    })
  })

  it('handles uvx protocol', () => {
    const workload: CoreWorkload = {
      name: 'python-server',
      package: 'uvx://python-package',
      transport_type: 'stdio',
    }

    const result = convertWorkloadToFormData(workload)

    expect(result.type).toBe('package_manager')
    if (result.type === 'package_manager') {
      expect(result.protocol).toBe('uvx')
      expect(result.package_name).toBe('python-package')
    }
  })

  it('handles go protocol', () => {
    const workload: CoreWorkload = {
      name: 'go-server',
      package: 'go://go-package',
      transport_type: 'stdio',
    }

    const result = convertWorkloadToFormData(workload)

    expect(result.type).toBe('package_manager')
    if (result.type === 'package_manager') {
      expect(result.protocol).toBe('go')
      expect(result.package_name).toBe('go-package')
    }
  })

  it('handles workload with empty package', () => {
    const workload: CoreWorkload = {
      name: 'empty-server',
      package: '',
      transport_type: 'stdio',
    }

    const result = convertWorkloadToFormData(workload)

    expect(result.type).toBe('docker_image')
    if (result.type === 'docker_image') {
      expect(result.image).toBe('')
    }
  })

  it('defaults to stdio transport when not provided', () => {
    const workload: CoreWorkload = {
      name: 'default-server',
      package: 'test-image',
    }

    const result = convertWorkloadToFormData(workload)

    expect(result.transport).toBe('stdio')
  })

  it('preserves tools as undefined when not in workload', () => {
    const workload: CoreWorkload = {
      name: 'docker-server',
      package: 'test-image',
      transport_type: 'stdio',
    }

    const result = convertWorkloadToFormData(workload)

    expect(result.tools).toBeUndefined()
  })
})

describe('convertCreateRequestToFormData', () => {
  it('converts docker create request to form data', () => {
    const createRequest: V1CreateRequest = {
      name: 'docker-server',
      image: 'ghcr.io/test/server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      cmd_arguments: ['--debug'],
      env_vars: { DEBUG: 'true', PORT: '8080' },
      secrets: [{ name: 'secret-key', target: 'API_TOKEN' }],
    }

    const availableSecrets: V1ListSecretsResponse = {
      keys: [{ key: 'secret-key' }],
    }

    const result = convertCreateRequestToFormData(
      createRequest,
      availableSecrets
    )

    expect(result).toEqual({
      name: 'docker-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      proxy_port: undefined,
      permission_profile: undefined,
      group: 'default',
      target_port: 0,
      cmd_arguments: ['--debug'],
      envVars: [
        { name: 'DEBUG', value: 'true' },
        { name: 'PORT', value: '8080' },
      ],
      secrets: [
        {
          name: 'API_TOKEN',
          value: { secret: 'secret-key', isFromStore: true },
        },
      ],
      networkAccess: 'none',
      allowedDestinations: 'selected',
      allowHostAccess: false,
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
      type: 'docker_image',
      image: 'ghcr.io/test/server',
      tools: undefined,
      tools_override: undefined,
    })
  })

  it('converts package manager create request to form data', () => {
    const createRequest: V1CreateRequest = {
      name: 'npm-server',
      image: 'npx://my-package',
      transport: 'sse',
      target_port: 3000,
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result).toEqual({
      name: 'npm-server',
      transport: 'sse',
      proxy_mode: 'streamable-http',
      proxy_port: undefined,
      permission_profile: undefined,
      group: 'default',
      target_port: 3000,
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'selected',
      allowHostAccess: false,
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
      type: 'package_manager',
      protocol: 'npx',
      package_name: 'my-package',
    })
  })

  it('preserves target_port for streamable-http transport (docker_image)', () => {
    const createRequest: V1CreateRequest = {
      name: 'streamable-http-server',
      image: 'ghcr.io/test/server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      target_port: 8080,
      cmd_arguments: [],
      env_vars: {},
    }

    const result = convertCreateRequestToFormData(createRequest)

    // target_port should be preserved from createRequest.target_port, not set to 0
    expect(result.target_port).toBe(8080)
    expect(result.transport).toBe('stdio')
    expect(result.proxy_mode).toBe('streamable-http')
    expect(result.type).toBe('docker_image')
  })

  it('reads allow_docker_gateway back into allowHostAccess', () => {
    const createRequest: V1CreateRequest = {
      name: 'docker-server',
      image: 'ghcr.io/test/server',
      transport: 'stdio',
      allow_docker_gateway: true,
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.allowHostAccess).toBe(true)
  })

  it('handles invalid transport gracefully', () => {
    const createRequest: V1CreateRequest = {
      name: 'test-server',
      image: 'test-image',
      transport: 'invalid-transport' as 'stdio',
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.transport).toBe('stdio') // defaults to stdio
    expect(result.group).toBe('default')
  })

  it('marks secrets as not from store when not available', () => {
    const createRequest: V1CreateRequest = {
      name: 'test-server',
      image: 'test-image',
      secrets: [{ name: 'unknown-key', target: 'SECRET' }],
    }

    const availableSecrets: V1ListSecretsResponse = {
      keys: [{ key: 'different-key' }],
    }

    const result = convertCreateRequestToFormData(
      createRequest,
      availableSecrets
    )

    expect(result.secrets[0]?.value.isFromStore).toBe(false)
  })

  it('converts network isolation settings with selected destinations', () => {
    const createRequest: V1CreateRequest = {
      name: 'test-server',
      image: 'test-image',
      network_isolation: true,
      permission_profile: {
        network: {
          outbound: {
            allow_host: ['example.com', 'api.test.com'],
            allow_port: [80, 443],
            insecure_allow_all: false,
          },
        },
      },
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.networkAccess).toBe('proxy')
    expect(result.allowedDestinations).toBe('selected')
    expect(result.allowedHosts).toEqual([
      { value: 'example.com' },
      { value: 'api.test.com' },
    ])
    expect(result.allowedPorts).toEqual([{ value: '80' }, { value: '443' }])
  })

  it('converts network isolation settings with anywhere destinations', () => {
    const createRequest: V1CreateRequest = {
      name: 'test-server',
      image: 'test-image',
      network_isolation: true,
      permission_profile: {
        network: {
          outbound: {
            allow_host: [],
            allow_port: [],
            insecure_allow_all: true,
          },
        },
      },
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.networkAccess).toBe('proxy')
    expect(result.allowedDestinations).toBe('anywhere')
  })

  it('treats an omitted insecure_allow_all as selected destinations, not anywhere', () => {
    // Simulates a backend response where a `false` boolean was dropped via
    // JSON omitempty, rather than explicitly set to `false`.
    const createRequest: V1CreateRequest = {
      name: 'test-server',
      image: 'test-image',
      network_isolation: true,
      permission_profile: {
        network: {
          outbound: {
            allow_host: ['example.com'],
            allow_port: [443],
          },
        },
      },
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.networkAccess).toBe('proxy')
    expect(result.allowedDestinations).toBe('selected')
  })

  it('converts host networking mode', () => {
    const createRequest: V1CreateRequest = {
      name: 'test-server',
      image: 'test-image',
      network_isolation: false,
      permission_profile: {
        network: { mode: 'host' },
      },
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.networkAccess).toBe('host')
  })

  it('converts volumes correctly', () => {
    const createRequest: V1CreateRequest = {
      name: 'test-server',
      image: 'test-image',
      volumes: [
        '/host/path:/container/path',
        '/host2:/container2:ro',
        '/host3:/container3:rw',
      ],
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.volumes).toEqual([
      { host: '/host/path', container: '/container/path', accessMode: 'rw' },
      { host: '/host2', container: '/container2', accessMode: 'ro' },
      { host: '/host3', container: '/container3', accessMode: 'rw' },
    ])
  })

  it('handles empty or undefined values gracefully', () => {
    const createRequest: V1CreateRequest = {
      name: '',
      image: '',
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.name).toBe('')
    expect(result.transport).toBe('stdio')
    if (result.type === 'docker_image') {
      expect(result.image).toBe('')
    }
    expect(result.cmd_arguments).toEqual([])
    expect(result.envVars).toEqual([])
    expect(result.secrets).toEqual([])
  })

  it('preserves tools from create request for docker image', () => {
    const createRequest: V1CreateRequest = {
      name: 'docker-server',
      image: 'test-image',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      tools: ['tool1', 'tool2', 'tool3'],
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.type).toBe('docker_image')
    expect(result.tools).toEqual(['tool1', 'tool2', 'tool3'])
  })

  it('preserves tools as undefined when not in create request', () => {
    const createRequest: V1CreateRequest = {
      name: 'docker-server',
      image: 'test-image',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.tools).toBeUndefined()
  })

  it('converts empty tools array from create request', () => {
    const createRequest: V1CreateRequest = {
      name: 'docker-server',
      image: 'test-image',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      tools: [],
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.tools).toEqual([])
  })

  it('does not include tools for package manager type', () => {
    const createRequest: V1CreateRequest = {
      name: 'npm-server',
      image: 'npx://my-package',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      tools: ['tool1', 'tool2'],
    }

    const result = convertCreateRequestToFormData(createRequest)

    expect(result.type).toBe('package_manager')

    expect('tools' in result).toBe(false)
  })
})

describe('prepareUpdateLocalWorkloadData', () => {
  it('prepares update data for docker image type', () => {
    const data: FormSchemaLocalMcp = {
      name: 'updated-server',
      transport: 'sse',
      target_port: 3000,
      type: 'docker_image',
      group: 'production',
      image: 'ghcr.io/test/updated-server',
      cmd_arguments: ['--verbose'],
      envVars: [
        { name: 'DEBUG', value: 'true' },
        { name: 'LOG_LEVEL', value: 'info' },
      ],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const secrets: SecretsSecretParameter[] = [
      { name: 'api-key', target: 'API_KEY' },
    ]

    const result = prepareUpdateLocalWorkloadData(data, secrets)

    expect(result).toEqual({
      image: 'ghcr.io/test/updated-server',
      transport: 'sse',
      group: 'production',
      target_port: 3000,
      cmd_arguments: ['--verbose'],
      env_vars: { DEBUG: 'true', LOG_LEVEL: 'info' },
      secrets: [{ name: 'api-key', target: 'API_KEY' }],
      network_isolation: false,
      permission_profile: undefined,
      volumes: [],
    })
  })

  it('prepares update data for package manager type', () => {
    const data: FormSchemaLocalMcp = {
      name: 'npm-updated',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'package_manager',
      group: 'default',
      protocol: 'uvx',
      package_name: 'updated-package',
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.image).toBe('uvx://updated-package')
    expect(result.transport).toBe('stdio')
  })

  it('sends allow_docker_gateway when host access is enabled under proxy isolation', () => {
    const data: FormSchemaLocalMcp = {
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      image: 'test-image',
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'proxy',
      allowedDestinations: 'anywhere',
      allowHostAccess: true,
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.allow_docker_gateway).toBe(true)
  })

  it('includes network isolation settings when enabled', () => {
    const data: FormSchemaLocalMcp = {
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      image: 'test-image',
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'proxy',
      allowedDestinations: 'selected',
      allowedHosts: [{ value: 'api.example.com' }],
      allowedPorts: [{ value: '443' }, { value: '80' }],
      volumes: [],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.network_isolation).toBe(true)
    expect(result.permission_profile).toEqual({
      network: {
        outbound: {
          allow_host: ['api.example.com'],
          allow_port: [443, 80],
          insecure_allow_all: false,
        },
      },
    })
  })

  it('sends host networking mode when network access is set to host', () => {
    const data: FormSchemaLocalMcp = {
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      image: 'test-image',
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'host',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.network_isolation).toBe(false)
    expect(result.permission_profile).toEqual({
      network: { mode: 'host' },
    })
  })

  it('filters out empty environment variables', () => {
    const data: FormSchemaLocalMcp = {
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      image: 'test-image',
      cmd_arguments: [],
      envVars: [
        { name: 'VALID_VAR', value: 'valid-value' },
        { name: 'EMPTY_VAR', value: '' },
        { name: 'WHITESPACE_VAR', value: '   ' },
      ],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.env_vars).toEqual({ VALID_VAR: 'valid-value' })
  })

  it('handles volumes correctly', () => {
    const data: FormSchemaLocalMcp = {
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      image: 'test-image',
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [
        { host: '/host1', container: '/container1' },
        { host: '/host2', container: '/container2', accessMode: 'ro' },
      ],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.volumes).toEqual([
      '/host1:/container1',
      '/host2:/container2:ro',
    ])
  })

  it('works without secrets parameter', () => {
    const data: FormSchemaLocalMcp = {
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      image: 'test-image',
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.secrets).toEqual([])
  })

  it('includes tools field when provided', () => {
    const data: FormSchemaLocalMcp = {
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      image: 'test-image',
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
      tools: ['tool1', 'tool2', 'tool3'],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.tools).toEqual(['tool1', 'tool2', 'tool3'])
  })

  it('excludes tools field when not provided', () => {
    const data: FormSchemaLocalMcp = {
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      image: 'test-image',
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.tools).toBeUndefined()
  })

  it('converts empty tools array correctly', () => {
    const data: FormSchemaLocalMcp = {
      name: 'test-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'docker_image',
      group: 'default',
      image: 'test-image',
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
      tools: [],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.tools).toEqual([])
  })

  it('includes tools for package manager type', () => {
    const data: FormSchemaLocalMcp = {
      name: 'npm-server',
      transport: 'stdio',
      proxy_mode: 'streamable-http',
      type: 'package_manager',
      group: 'default',
      protocol: 'npx',
      package_name: 'my-package',
      cmd_arguments: [],
      envVars: [],
      secrets: [],
      networkAccess: 'none',
      allowedDestinations: 'anywhere',
      allowedHosts: [],
      allowedPorts: [],
      volumes: [],
      tools: ['tool1', 'tool2'],
    }

    const result = prepareUpdateLocalWorkloadData(data)

    expect(result.tools).toEqual(['tool1', 'tool2'])
  })
})
