import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import { nanoid } from 'nanoid'

const mockGetApiV1BetaSkills = vi.hoisted(() => vi.fn())
const mockCreateMainProcessApiClient = vi.hoisted(() =>
  vi.fn(() => ({}) as { __fake__: true })
)
const mockHasToolhiveConnection = vi.hoisted(() => vi.fn(() => true))
const mockLog = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}))
const mockGetEnabledSkills = vi.hoisted(() => vi.fn<() => string[]>(() => []))
const mockPruneEnabledSkillsTo = vi.hoisted(() =>
  vi.fn<(names: readonly string[]) => number>(() => 0)
)

// Authoring SDK endpoints are unused in these tests; stub to avoid surprises.
const mockPostApiV1BetaSkillsBuild = vi.hoisted(() => vi.fn())
const mockGetApiV1BetaSkillsBuilds = vi.hoisted(() => vi.fn())

vi.mock('@common/api/generated/sdk.gen', () => ({
  getApiV1BetaSkills: mockGetApiV1BetaSkills,
  postApiV1BetaSkillsBuild: mockPostApiV1BetaSkillsBuild,
  getApiV1BetaSkillsBuilds: mockGetApiV1BetaSkillsBuilds,
}))
vi.mock('../../../../unix-socket-fetch', () => ({
  createMainProcessApiClient: mockCreateMainProcessApiClient,
  hasToolhiveConnection: mockHasToolhiveConnection,
}))
vi.mock('../../../../logger', () => ({ default: mockLog }))
vi.mock('../../../settings-storage', () => ({
  getEnabledSkills: mockGetEnabledSkills,
  pruneEnabledSkillsTo: mockPruneEnabledSkillsTo,
}))
vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => os.tmpdir()),
  },
}))

import { createSkillsAgentTools } from '../skills'

let homeRoot: string

async function ensureClientSkill(
  homeDir: string,
  clientSubdir: string,
  skillName: string,
  files: Record<string, string>
): Promise<string> {
  const skillDir = path.join(homeDir, clientSubdir, 'skills', skillName)
  await fs.mkdir(skillDir, { recursive: true })
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(skillDir, rel)
    await fs.mkdir(path.dirname(abs), { recursive: true })
    await fs.writeFile(abs, content)
  }
  return skillDir
}

beforeEach(async () => {
  mockGetApiV1BetaSkills.mockReset()
  mockHasToolhiveConnection.mockReset()
  mockHasToolhiveConnection.mockReturnValue(true)
  mockGetEnabledSkills.mockReset()
  mockGetEnabledSkills.mockImplementation(() => [])
  mockPruneEnabledSkillsTo.mockReset()
  mockPruneEnabledSkillsTo.mockImplementation(() => 0)
  mockPostApiV1BetaSkillsBuild.mockReset()
  mockGetApiV1BetaSkillsBuilds.mockReset()
  mockLog.warn.mockClear()
  mockLog.info.mockClear()
  mockLog.error.mockClear()
  homeRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), `skills-home-${nanoid(6)}-`)
  )
})

afterEach(async () => {
  await fs.rm(homeRoot, { recursive: true, force: true }).catch(() => {})
})

interface BuildOptions {
  homeDir?: string
  buildClient?: () => unknown
  /**
   * Override the enabled-skills allow-list seen by the Skills bundle.
   * - `undefined` (default): auto-enable every skill the current API mock
   *   returns, so discovery-agnostic tests behave identically regardless of
   *   the picker state.
   * - `string[]`: exact allow-list used for this build.
   */
  enabled?: string[]
}

async function buildHandle(options: BuildOptions = {}) {
  let enabled: string[]
  if (options.enabled) {
    enabled = options.enabled
  } else {
    const result = (await mockGetApiV1BetaSkills({})) as
      | { data?: { skills?: Array<{ metadata?: { name?: string } }> } }
      | undefined
    enabled = (result?.data?.skills ?? [])
      .map((s) => s.metadata?.name?.trim())
      .filter((n): n is string => !!n)
  }
  mockGetEnabledSkills.mockImplementation(() => enabled)

  return createSkillsAgentTools({
    buildClient: (options.buildClient ?? (() => ({}))) as Parameters<
      typeof createSkillsAgentTools
    >[0] extends infer X
      ? X extends { buildClient?: infer F }
        ? F
        : never
      : never,
    homeDir: options.homeDir ?? homeRoot,
  })
}

describe('skills bundle — list_skills', () => {
  it('reports a friendly error when ToolHive is not running', async () => {
    mockHasToolhiveConnection.mockReturnValue(false)
    const handle = await createSkillsAgentTools({
      buildClient: () => null,
      homeDir: homeRoot,
    })
    const tool = handle.tools.list_skills as unknown as {
      execute: (input: unknown) => Promise<unknown>
    }
    const result = (await tool.execute({})) as { error: string }
    expect(result.error).toMatch(/ToolHive is not running/i)
  })

  it('returns the installed skills returned by ToolHive as variants', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            scope: 'user',
            metadata: {
              name: 'algorithmic-art',
              description: 'Algorithmic art with p5.js',
              version: 'v0.0.1',
            },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const tool = handle.tools.list_skills as unknown as {
      execute: (input: unknown) => Promise<unknown>
    }
    const result = (await tool.execute({})) as {
      skills: Array<{
        name: string
        description: string
        variants: Array<{
          scope: 'user' | 'project'
          projectRoot?: string
          clients: string[]
        }>
      }>
    }
    expect(result.skills).toEqual([
      expect.objectContaining({
        name: 'algorithmic-art',
        description: 'Algorithmic art with p5.js',
        variants: [{ scope: 'user', clients: ['claude-code'] }],
      }),
    ])
  })
})

describe('skills bundle — load_skill', () => {
  it('refuses unknown skills with a clear error', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: { skills: [] },
      error: undefined,
    })
    const handle = await buildHandle()
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'does-not-exist' })) as { error: string }
    expect(result.error).toMatch(/No installed skill/i)
  })

  it('errors when the InstalledSkill record has no clients', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: [],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })) as { error: string }
    expect(result.error).toMatch(/no associated clients/i)
  })

  it('reports every candidate path when no install dir exists', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code', 'cline'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })) as { error: string }
    expect(result.error).toMatch(/Could not find an on-disk install/i)
    expect(result.error).toContain(
      path.join(homeRoot, '.claude', 'skills', 'algorithmic-art')
    )
    expect(result.error).toContain(
      path.join(homeRoot, '.cline', 'skills', 'algorithmic-art')
    )
  })

  it('picks the first client whose install dir exists, in order', async () => {
    await ensureClientSkill(homeRoot, '.cline', 'algorithmic-art', {
      'SKILL.md': '# cline copy\n',
    })
    await ensureClientSkill(homeRoot, '.claude', 'algorithmic-art', {
      'SKILL.md': '# claude copy\n',
    })
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code', 'cline'],
            metadata: {
              name: 'algorithmic-art',
              description: '',
              version: 'v0',
            },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })) as {
      name: string
      version: string
      client: string
      dir: string
      body: string
      files: Array<{ path: string; size: number }>
      cached: boolean
    }
    expect(result.client).toBe('claude-code')
    expect(result.body).toBe('# claude copy\n')
    expect(result.dir).toBe(
      path.join(homeRoot, '.claude', 'skills', 'algorithmic-art')
    )
    expect(result.cached).toBe(false)
  })

  it('falls back to the next client when the first is not materialized on disk', async () => {
    await ensureClientSkill(homeRoot, '.cline', 'algorithmic-art', {
      'SKILL.md': '# cline copy\n',
      'scripts/run.sh': '#!/bin/sh\necho hi\n',
    })
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code', 'cline'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })) as {
      client: string
      body: string
      files: Array<{ path: string }>
    }
    expect(result.client).toBe('cline')
    expect(result.body).toBe('# cline copy\n')
    expect(result.files.map((f) => f.path).sort()).toEqual(
      ['SKILL.md', path.join('scripts', 'run.sh')].sort()
    )
  })

  it('falls back to `.<clientId>` for unknown client identifiers', async () => {
    await ensureClientSkill(homeRoot, '.totally-new-client', 'foo', {
      'SKILL.md': '# new client\n',
    })
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'foo',
            clients: ['totally-new-client'],
            metadata: { name: 'foo', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'foo' })) as {
      client: string
      body: string
      dir: string
    }
    expect(result.client).toBe('totally-new-client')
    expect(result.body).toBe('# new client\n')
    expect(result.dir).toBe(
      path.join(homeRoot, '.totally-new-client', 'skills', 'foo')
    )
  })

  it('returns cached metadata on a second load with cached: true', async () => {
    await ensureClientSkill(homeRoot, '.claude', 'algorithmic-art', {
      'SKILL.md': '# cached\n',
    })
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const exec = handle.tools.load_skill as unknown as {
      execute: (input: unknown) => Promise<unknown>
    }
    const first = (await exec.execute({ name: 'algorithmic-art' })) as {
      cached: boolean
    }
    expect(first.cached).toBe(false)
    const second = (await exec.execute({ name: 'algorithmic-art' })) as {
      cached: boolean
    }
    expect(second.cached).toBe(true)
  })

  it('errors clearly when the install dir is missing SKILL.md', async () => {
    const skillDir = path.join(homeRoot, '.claude', 'skills', 'algorithmic-art')
    await fs.mkdir(skillDir, { recursive: true })
    await fs.writeFile(path.join(skillDir, 'README.md'), 'hi')
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })) as { error: string }
    expect(result.error).toMatch(/No SKILL\.md found/i)
  })

  it('rejects miscased filenames (Skill.md / skill.md) instead of silently passing', async () => {
    // Build the skill dir with a lowercased SKILL file — ToolHive's contract
    // is that the root file must be exactly `SKILL.md`. Audits should treat
    // this as a load failure, not pass it through.
    const skillDir = path.join(homeRoot, '.claude', 'skills', 'algorithmic-art')
    await fs.mkdir(skillDir, { recursive: true })
    await fs.writeFile(path.join(skillDir, 'skill.md'), '# wrong case\n')
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })) as { error: string }
    expect(result.error).toMatch(/No SKILL\.md found/i)
    expect(result.error).toMatch(/case-sensitive/i)
  })

  it('surfaces filesTruncated=false on small skills', async () => {
    await ensureClientSkill(homeRoot, '.claude', 'algorithmic-art', {
      'SKILL.md': '# small\n',
      'scripts/run.sh': '#!/bin/sh\necho hi\n',
    })
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })) as { filesTruncated: boolean }
    expect(result.filesTruncated).toBe(false)
  })

  it('surfaces filesTruncated=true when the bundled-file tree exceeds the cap', async () => {
    // The bundle's TREE_ENTRY_CAP is 1000. Seed >1000 dummy files alongside
    // SKILL.md so walkTree must stop early.
    const files: Record<string, string> = { 'SKILL.md': '# big\n' }
    for (let i = 0; i < 1100; i++) {
      files[`assets/file-${i}.txt`] = `f${i}`
    }
    await ensureClientSkill(homeRoot, '.claude', 'algorithmic-art', files)
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })) as {
      filesTruncated: boolean
      files: Array<{ path: string }>
    }
    expect(result.filesTruncated).toBe(true)
    // The listing was capped, so we shouldn't have all 1101 entries.
    expect(result.files.length).toBeLessThan(1101)
  })

  it('preserves filesTruncated on the cached return path', async () => {
    const files: Record<string, string> = { 'SKILL.md': '# cached big\n' }
    for (let i = 0; i < 1100; i++) {
      files[`assets/file-${i}.txt`] = `f${i}`
    }
    await ensureClientSkill(homeRoot, '.claude', 'algorithmic-art', files)
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    const exec = handle.tools.load_skill as unknown as {
      execute: (input: unknown) => Promise<unknown>
    }
    const first = (await exec.execute({ name: 'algorithmic-art' })) as {
      filesTruncated: boolean
      cached: boolean
    }
    const second = (await exec.execute({ name: 'algorithmic-art' })) as {
      filesTruncated: boolean
      cached: boolean
    }
    expect(first.filesTruncated).toBe(true)
    expect(first.cached).toBe(false)
    expect(second.filesTruncated).toBe(true)
    expect(second.cached).toBe(true)
  })
})

describe('skills bundle — read_skill_file', () => {
  beforeEach(() => {
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
  })

  async function loadDefault() {
    await ensureClientSkill(homeRoot, '.claude', 'algorithmic-art', {
      'SKILL.md': '# default\n',
      'scripts/run.sh': '#!/bin/sh\necho hi\n',
    })
    const handle = await buildHandle()
    await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })
    return handle
  }

  it('returns the file content for a relative path', async () => {
    const handle = await loadDefault()
    const result = (await (
      handle.tools.read_skill_file as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({
      name: 'algorithmic-art',
      path: 'scripts/run.sh',
    })) as { content: string; truncated: boolean }
    expect(result.content).toContain('echo hi')
    expect(result.truncated).toBe(false)
  })

  it('rejects absolute paths', async () => {
    const handle = await loadDefault()
    const result = (await (
      handle.tools.read_skill_file as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({
      name: 'algorithmic-art',
      path: '/etc/passwd',
    })) as { error: string }
    expect(result.error).toMatch(/Invalid path/i)
  })

  it('rejects parent traversal', async () => {
    const handle = await loadDefault()
    const result = (await (
      handle.tools.read_skill_file as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({
      name: 'algorithmic-art',
      path: '../escape',
    })) as { error: string }
    expect(result.error).toMatch(/Invalid path/i)
  })

  it('errors when the skill is not loaded', async () => {
    const handle = await buildHandle()
    const result = (await (
      handle.tools.read_skill_file as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'never-loaded', path: 'foo' })) as { error: string }
    expect(result.error).toMatch(/not loaded/i)
  })

  it('truncates files larger than the cap', async () => {
    const big = Buffer.alloc(300 * 1024, 0x41).toString('utf8')
    await ensureClientSkill(homeRoot, '.claude', 'algorithmic-art', {
      'SKILL.md': '# big\n',
      'big.txt': big,
    })
    const handle = await buildHandle()
    await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })
    const result = (await (
      handle.tools.read_skill_file as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({
      name: 'algorithmic-art',
      path: 'big.txt',
    })) as { truncated: boolean; content: string }
    expect(result.truncated).toBe(true)
    expect(result.content.length).toBe(256 * 1024)
  })
})

describe('skills bundle — list_skill_tree', () => {
  beforeEach(() => {
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
  })

  it('lists every file under the install dir, sorted', async () => {
    await ensureClientSkill(homeRoot, '.claude', 'algorithmic-art', {
      'SKILL.md': '# x\n',
      'scripts/run.sh': '#!/bin/sh\n',
      'templates/page.html': '<html />',
    })
    const handle = await buildHandle()
    await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })
    const result = (await (
      handle.tools.list_skill_tree as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })) as {
      entries: Array<{ path: string; size: number }>
      truncated: boolean
    }
    const paths = result.entries.map((e) => e.path)
    expect(paths).toEqual(
      [
        'SKILL.md',
        path.join('scripts', 'run.sh'),
        path.join('templates', 'page.html'),
      ].sort()
    )
    expect(result.truncated).toBe(false)
  })

  it('errors when the skill is not loaded', async () => {
    const handle = await buildHandle()
    const result = (await (
      handle.tools.list_skill_tree as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'nope' })) as { error: string }
    expect(result.error).toMatch(/not loaded/i)
  })
})

describe('skills bundle — cleanup', () => {
  it('clears the loaded cache without throwing', async () => {
    await ensureClientSkill(homeRoot, '.claude', 'algorithmic-art', {
      'SKILL.md': '# x\n',
    })
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: { name: 'algorithmic-art', description: '' },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art' })
    await expect(handle.cleanup()).resolves.toBeUndefined()
    const result = (await (
      handle.tools.read_skill_file as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'algorithmic-art', path: 'SKILL.md' })) as {
      error: string
    }
    expect(result.error).toMatch(/not loaded/i)
  })
})

describe('skills bundle — instructionsSuffix', () => {
  it('lists installed skills when the API succeeds', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: {
              name: 'algorithmic-art',
              description: 'Algorithmic art with p5.js',
              version: 'v0.0.1',
            },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle()
    expect(handle.instructionsSuffix).toContain('algorithmic-art')
    expect(handle.instructionsSuffix).toContain('Algorithmic art with p5.js')
  })

  it('shows a friendly empty-state message when nothing is installed', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: { skills: [] },
      error: undefined,
    })
    const handle = await buildHandle()
    expect(handle.instructionsSuffix).toContain(
      'No skills are currently installed'
    )
  })

  it('reports the failure reason when the API returns an error', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: undefined,
      error: 'oops',
    })
    const handle = await buildHandle()
    expect(handle.instructionsSuffix).toContain(
      'Could not load installed skills'
    )
    expect(handle.instructionsSuffix).toContain('oops')
  })

  it('prompts the user to enable a skill when some are installed but none selected', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: {
        skills: [
          {
            reference: 'algorithmic-art',
            clients: ['claude-code'],
            metadata: {
              name: 'algorithmic-art',
              description: 'Algorithmic art with p5.js',
              version: 'v0',
            },
          },
        ],
      },
      error: undefined,
    })
    const handle = await buildHandle({ enabled: [] })
    expect(handle.instructionsSuffix).toContain('No skills are enabled')
    expect(handle.instructionsSuffix).toContain('Skills dropdown')
    expect(handle.instructionsSuffix).not.toContain('algorithmic-art')
  })
})

describe('skills bundle — enabled-skills filter', () => {
  const twoSkillsPayload = {
    data: {
      skills: [
        {
          reference: 'algorithmic-art',
          clients: ['claude-code'],
          metadata: {
            name: 'algorithmic-art',
            description: 'Algorithmic art with p5.js',
            version: 'v0',
          },
        },
        {
          reference: 'security-review',
          clients: ['claude-code'],
          metadata: {
            name: 'security-review',
            description: 'Audit diffs for security issues',
            version: 'v1',
          },
        },
      ],
    },
    error: undefined,
  }

  it('returns an empty list_skills result when nothing is enabled', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue(twoSkillsPayload)
    const handle = await buildHandle({ enabled: [] })
    const tool = handle.tools.list_skills as unknown as {
      execute: (input: unknown) => Promise<unknown>
    }
    const result = (await tool.execute({})) as {
      skills: Array<{ name: string }>
    }
    expect(result.skills).toEqual([])
  })

  it('filters list_skills to the enabled allow-list only', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue(twoSkillsPayload)
    const handle = await buildHandle({ enabled: ['security-review'] })
    const tool = handle.tools.list_skills as unknown as {
      execute: (input: unknown) => Promise<unknown>
    }
    const result = (await tool.execute({})) as {
      skills: Array<{ name: string }>
    }
    expect(result.skills.map((s) => s.name)).toEqual(['security-review'])
  })

  it('re-reads the enabled set on each list_skills call (no handle rebuild)', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue(twoSkillsPayload)
    const handle = await buildHandle({ enabled: [] })
    const tool = handle.tools.list_skills as unknown as {
      execute: (input: unknown) => Promise<unknown>
    }
    mockGetEnabledSkills.mockImplementation(() => ['algorithmic-art'])
    const result = (await tool.execute({})) as {
      skills: Array<{ name: string }>
    }
    expect(result.skills.map((s) => s.name)).toEqual(['algorithmic-art'])
  })

  it('load_skill refuses skills that are installed but not enabled', async () => {
    await ensureClientSkill(homeRoot, '.claude', 'security-review', {
      'SKILL.md': '# sec\n',
    })
    mockGetApiV1BetaSkills.mockResolvedValue(twoSkillsPayload)
    const handle = await buildHandle({ enabled: ['algorithmic-art'] })
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'security-review' })) as { error: string }
    expect(result.error).toMatch(/not enabled for this chat/i)
    expect(result.error).toMatch(/Skills picker/i)
  })

  it('load_skill still reports unknown names, even when enabled is empty', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue(twoSkillsPayload)
    const handle = await buildHandle({ enabled: [] })
    const result = (await (
      handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
    ).execute({ name: 'never-heard-of-this' })) as { error: string }
    expect(result.error).toMatch(/No installed skill/i)
  })

  it('prunes stale enabled-skill rows after a successful refresh', async () => {
    mockGetApiV1BetaSkills.mockResolvedValue(twoSkillsPayload)
    await buildHandle({ enabled: [] })
    expect(mockPruneEnabledSkillsTo).toHaveBeenCalledWith([
      'algorithmic-art',
      'security-review',
    ])
  })

  it('prunes against an empty install list when the API refresh returns zero skills', async () => {
    // A successful empty response means the user genuinely has no installed
    // skills (e.g. they uninstalled their last one). The prune must still
    // run so stale rows in `enabled_skills` get wiped — otherwise the
    // toolbar can show non-zero stale counts forever.
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: { skills: [] },
      error: undefined,
    })
    await buildHandle()
    expect(mockPruneEnabledSkillsTo).toHaveBeenCalledWith([])
  })

  it('does not prune when the API refresh errors', async () => {
    // A failed fetch (network blip, ToolHive down) must NOT be allowed to
    // wipe the allow-list — that would lose the user's selections.
    mockGetApiV1BetaSkills.mockResolvedValue({
      data: undefined,
      error: 'boom',
    })
    await buildHandle()
    expect(mockPruneEnabledSkillsTo).not.toHaveBeenCalled()
  })

  it('load_skill rejects a previously-cached skill after it gets disabled', async () => {
    await ensureClientSkill(homeRoot, '.claude', 'algorithmic-art', {
      'SKILL.md': '# art\n',
    })
    mockGetApiV1BetaSkills.mockResolvedValue(twoSkillsPayload)
    const handle = await buildHandle({ enabled: ['algorithmic-art'] })
    const exec = handle.tools.load_skill as unknown as {
      execute: (input: unknown) => Promise<unknown>
    }
    const first = (await exec.execute({ name: 'algorithmic-art' })) as {
      cached: boolean
    }
    expect(first.cached).toBe(false)
    mockGetEnabledSkills.mockImplementation(() => [])
    const second = (await exec.execute({ name: 'algorithmic-art' })) as {
      error?: string
    }
    expect(second.error).toMatch(/not enabled for this chat/i)
  })
})

describe('skills bundle — project-scope installs', () => {
  it('resolves a project-only skill to its projectRoot install and reports scope', async () => {
    const projectRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), `skills-project-${nanoid(6)}-`)
    )
    try {
      await ensureClientSkill(projectRoot, '.claude', 'only-project', {
        'SKILL.md': '# project only\n',
      })
      mockGetApiV1BetaSkills.mockResolvedValue({
        data: {
          skills: [
            {
              reference: 'only-project',
              clients: ['claude-code'],
              scope: 'project',
              project_root: projectRoot,
              metadata: { name: 'only-project', description: 'proj' },
            },
          ],
        },
        error: undefined,
      })
      const handle = await buildHandle()
      const result = (await (
        handle.tools.load_skill as unknown as {
          execute: (input: unknown) => Promise<unknown>
        }
      ).execute({ name: 'only-project' })) as {
        scope: 'user' | 'project'
        projectRoot?: string
        client: string
        dir: string
        body: string
      }
      expect(result.scope).toBe('project')
      expect(result.projectRoot).toBe(projectRoot)
      expect(result.client).toBe('claude-code')
      expect(result.dir).toBe(
        path.join(projectRoot, '.claude', 'skills', 'only-project')
      )
      expect(result.body).toBe('# project only\n')
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true }).catch(() => {})
    }
  })

  it('falls back to a project install when the user install is missing on disk', async () => {
    const projectRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), `skills-project-${nanoid(6)}-`)
    )
    try {
      // Only materialize the project install - the user variant is listed in the
      // API but its home dir is deliberately not created.
      await ensureClientSkill(projectRoot, '.claude', 'shared', {
        'SKILL.md': '# from project\n',
      })
      mockGetApiV1BetaSkills.mockResolvedValue({
        data: {
          skills: [
            {
              reference: 'shared',
              clients: ['claude-code'],
              scope: 'user',
              metadata: { name: 'shared', description: 'shared skill' },
            },
            {
              reference: 'shared',
              clients: ['claude-code'],
              scope: 'project',
              project_root: projectRoot,
              metadata: { name: 'shared', description: 'shared skill' },
            },
          ],
        },
        error: undefined,
      })
      const handle = await buildHandle()
      const result = (await (
        handle.tools.load_skill as unknown as {
          execute: (input: unknown) => Promise<unknown>
        }
      ).execute({ name: 'shared' })) as {
        scope: 'user' | 'project'
        projectRoot?: string
        body: string
      }
      expect(result.scope).toBe('project')
      expect(result.projectRoot).toBe(projectRoot)
      expect(result.body).toBe('# from project\n')
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true }).catch(() => {})
    }
  })

  it('dedups same-name skills installed in two project roots into a single list_skills entry', async () => {
    const projectA = await fs.mkdtemp(
      path.join(os.tmpdir(), `skills-project-a-${nanoid(6)}-`)
    )
    const projectB = await fs.mkdtemp(
      path.join(os.tmpdir(), `skills-project-b-${nanoid(6)}-`)
    )
    try {
      mockGetApiV1BetaSkills.mockResolvedValue({
        data: {
          skills: [
            {
              reference: 'twins',
              clients: ['claude-code'],
              scope: 'project',
              project_root: projectA,
              metadata: { name: 'twins', description: 'twin skill' },
            },
            {
              reference: 'twins',
              clients: ['cline'],
              scope: 'project',
              project_root: projectB,
              metadata: { name: 'twins', description: 'twin skill' },
            },
          ],
        },
        error: undefined,
      })
      const handle = await buildHandle()
      const tool = handle.tools.list_skills as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
      const result = (await tool.execute({})) as {
        skills: Array<{
          name: string
          variants: Array<{
            scope: 'user' | 'project'
            projectRoot?: string
            clients: string[]
          }>
        }>
      }
      expect(result.skills).toHaveLength(1)
      expect(result.skills[0]?.name).toBe('twins')
      const variantRoots = result.skills[0]?.variants.map((v) => v.projectRoot)
      expect(new Set(variantRoots)).toEqual(new Set([projectA, projectB]))
      expect(
        result.skills[0]?.variants.every((v) => v.scope === 'project')
      ).toBe(true)
    } finally {
      await fs.rm(projectA, { recursive: true, force: true }).catch(() => {})
      await fs.rm(projectB, { recursive: true, force: true }).catch(() => {})
    }
  })

  it('lists every candidate across variants when no install dir exists anywhere', async () => {
    const projectRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), `skills-project-${nanoid(6)}-`)
    )
    try {
      mockGetApiV1BetaSkills.mockResolvedValue({
        data: {
          skills: [
            {
              reference: 'ghost',
              clients: ['claude-code'],
              scope: 'user',
              metadata: { name: 'ghost', description: '' },
            },
            {
              reference: 'ghost',
              clients: ['cline'],
              scope: 'project',
              project_root: projectRoot,
              metadata: { name: 'ghost', description: '' },
            },
          ],
        },
        error: undefined,
      })
      const handle = await buildHandle()
      const result = (await (
        handle.tools.load_skill as unknown as {
          execute: (input: unknown) => Promise<unknown>
        }
      ).execute({ name: 'ghost' })) as { error: string }
      expect(result.error).toMatch(/Could not find an on-disk install/i)
      expect(result.error).toContain(
        path.join(homeRoot, '.claude', 'skills', 'ghost')
      )
      expect(result.error).toContain(
        path.join(projectRoot, '.cline', 'skills', 'ghost')
      )
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true }).catch(() => {})
    }
  })
  it('resolves Antigravity user-scope skills under ~/.gemini/config/skills and project-scope under .agents/skills', async () => {
    const projectRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), `skills-antigravity-${nanoid(6)}-`)
    )
    try {
      const userSkillDir = path.join(
        homeRoot,
        '.gemini',
        'config',
        'skills',
        'ag-user-skill'
      )
      await fs.mkdir(userSkillDir, { recursive: true })
      await fs.writeFile(
        path.join(userSkillDir, 'SKILL.md'),
        '# Antigravity user skill\n',
        'utf8'
      )

      const projectSkillDir = path.join(
        projectRoot,
        '.agents',
        'skills',
        'ag-project-skill'
      )
      await fs.mkdir(projectSkillDir, { recursive: true })
      await fs.writeFile(
        path.join(projectSkillDir, 'SKILL.md'),
        '# Antigravity project skill\n',
        'utf8'
      )

      mockGetApiV1BetaSkills.mockResolvedValue({
        data: {
          skills: [
            {
              reference: 'ag-user-skill:latest',
              scope: 'user',
              clients: ['antigravity'],
              metadata: {
                name: 'ag-user-skill',
                description: 'User skill for Antigravity',
              },
            },
            {
              reference: 'ag-project-skill:latest',
              scope: 'project',
              project_root: projectRoot,
              clients: ['antigravity'],
              metadata: {
                name: 'ag-project-skill',
                description: 'Project skill for Antigravity',
              },
            },
          ],
        },
        error: undefined,
      })

      const handle = await buildHandle()
      const loadSkill = handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }

      const userResult = (await loadSkill.execute({
        name: 'ag-user-skill',
      })) as { client: string; scope: string; dir: string; body: string }
      expect(userResult.client).toBe('antigravity')
      expect(userResult.scope).toBe('user')
      expect(userResult.dir).toBe(userSkillDir)
      expect(userResult.body).toBe('# Antigravity user skill\n')

      const projectResult = (await loadSkill.execute({
        name: 'ag-project-skill',
      })) as {
        client: string
        scope: string
        projectRoot: string
        dir: string
        body: string
      }
      expect(projectResult.client).toBe('antigravity')
      expect(projectResult.scope).toBe('project')
      expect(projectResult.projectRoot).toBe(projectRoot)
      expect(projectResult.dir).toBe(projectSkillDir)
      expect(projectResult.body).toBe('# Antigravity project skill\n')
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true }).catch(() => {})
    }
  })

  it('honors PI_CODING_AGENT_DIR for user-scope Pi skills and diagnostic paths while keeping .pi/skills for project scope', async () => {
    const previousPiDir = process.env.PI_CODING_AGENT_DIR
    const customPiDir = await fs.mkdtemp(
      path.join(os.tmpdir(), `skills-pi-override-${nanoid(6)}-`)
    )
    const projectRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), `skills-pi-project-${nanoid(6)}-`)
    )
    try {
      process.env.PI_CODING_AGENT_DIR = customPiDir

      const userSkillDir = path.join(customPiDir, 'skills', 'pi-user-skill')
      await fs.mkdir(userSkillDir, { recursive: true })
      await fs.writeFile(
        path.join(userSkillDir, 'SKILL.md'),
        '# Pi override user skill\n',
        'utf8'
      )

      const projectSkillDir = path.join(
        projectRoot,
        '.pi',
        'skills',
        'pi-project-skill'
      )
      await fs.mkdir(projectSkillDir, { recursive: true })
      await fs.writeFile(
        path.join(projectSkillDir, 'SKILL.md'),
        '# Pi project skill\n',
        'utf8'
      )

      mockGetApiV1BetaSkills.mockResolvedValue({
        data: {
          skills: [
            {
              reference: 'pi-user-skill:latest',
              scope: 'user',
              clients: ['pi'],
              metadata: { name: 'pi-user-skill', description: '' },
            },
            {
              reference: 'pi-project-skill:latest',
              scope: 'project',
              project_root: projectRoot,
              clients: ['pi'],
              metadata: { name: 'pi-project-skill', description: '' },
            },
            {
              reference: 'pi-missing-skill:latest',
              scope: 'user',
              clients: ['pi'],
              metadata: { name: 'pi-missing-skill', description: '' },
            },
          ],
        },
        error: undefined,
      })

      const handle = await buildHandle()
      const loadSkill = handle.tools.load_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }

      const userResult = (await loadSkill.execute({
        name: 'pi-user-skill',
      })) as { client: string; scope: string; dir: string; body: string }
      expect(userResult.client).toBe('pi')
      expect(userResult.scope).toBe('user')
      expect(userResult.dir).toBe(userSkillDir)
      expect(userResult.body).toBe('# Pi override user skill\n')

      const projectResult = (await loadSkill.execute({
        name: 'pi-project-skill',
      })) as { client: string; scope: string; dir: string; body: string }
      expect(projectResult.client).toBe('pi')
      expect(projectResult.scope).toBe('project')
      expect(projectResult.dir).toBe(projectSkillDir)
      expect(projectResult.body).toBe('# Pi project skill\n')

      const missingResult = (await loadSkill.execute({
        name: 'pi-missing-skill',
      })) as { error: string }
      expect(missingResult.error).toContain(
        path.join(customPiDir, 'skills', 'pi-missing-skill')
      )
    } finally {
      if (previousPiDir === undefined) {
        delete process.env.PI_CODING_AGENT_DIR
      } else {
        process.env.PI_CODING_AGENT_DIR = previousPiDir
      }
      await fs.rm(customPiDir, { recursive: true, force: true }).catch(() => {})
      await fs.rm(projectRoot, { recursive: true, force: true }).catch(() => {})
    }
  })
})

describe('skills bundle — build_skill', () => {
  async function createWorkdirWithSkillMd(content: string): Promise<string> {
    const dir = await fs.mkdtemp(
      path.join(os.tmpdir(), `skills-build-${nanoid(6)}-`)
    )
    await fs.writeFile(path.join(dir, 'SKILL.md'), content, 'utf8')
    return dir
  }

  it('builds with a bare tag and returns the scoped reference from ToolHive', async () => {
    const workdir = await createWorkdirWithSkillMd(
      '---\nname: skill-b\ndescription: Second skill\n---\n\n# Skill B\n'
    )
    try {
      mockGetApiV1BetaSkills.mockResolvedValue({
        data: { skills: [] },
        error: undefined,
      })
      mockPostApiV1BetaSkillsBuild.mockResolvedValue({
        data: { reference: 'skill-b:v0.1.0' },
        error: undefined,
      })
      mockGetApiV1BetaSkillsBuilds.mockResolvedValue({
        data: {
          builds: [
            {
              name: 'skill-b',
              tag: 'skill-b:v0.1.0',
              version: 'v0.1.0',
              digest: 'sha256:abc123',
            },
          ],
        },
        error: undefined,
      })

      const handle = await buildHandle()
      const buildTool = handle.tools.build_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
      const result = (await buildTool.execute({
        workdir,
        tag: ' v0.1.0 ',
      })) as { reference?: string; tag?: string; error?: string }

      expect(result.error).toBeUndefined()
      expect(result.reference).toBe('skill-b:v0.1.0')
      expect(result.tag).toBe('skill-b:v0.1.0')
      expect(mockPostApiV1BetaSkillsBuild).toHaveBeenCalledWith(
        expect.objectContaining({
          body: {
            path: workdir,
            tag: 'v0.1.0',
          },
        })
      )
    } finally {
      await fs.rm(workdir, { recursive: true, force: true }).catch(() => {})
    }
  })

  it('surfaces a 409 tag conflict with guidance to pick another tag or confirm force', async () => {
    const workdir = await createWorkdirWithSkillMd(
      '---\nname: skill-b\ndescription: Second skill\n---\n\n# Skill B\n'
    )
    try {
      mockGetApiV1BetaSkills.mockResolvedValue({
        data: { skills: [] },
        error: undefined,
      })
      mockPostApiV1BetaSkillsBuild.mockResolvedValue({
        data: undefined,
        error:
          'tag "skill-a:v0.1.0" already points to a build of skill "skill-a" (building "skill-b"); pass --force to overwrite',
        response: { status: 409 },
      })

      const handle = await buildHandle()
      const buildTool = handle.tools.build_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
      const result = (await buildTool.execute({
        workdir,
        tag: 'skill-a:v0.1.0',
      })) as { error: string }

      expect(result.error).toMatch(/tag conflict/i)
      expect(result.error).toContain('skill-a')
      expect(result.error).toContain('force: true')
    } finally {
      await fs.rm(workdir, { recursive: true, force: true }).catch(() => {})
    }
  })

  it('forwards force: true when explicitly confirmed', async () => {
    const workdir = await createWorkdirWithSkillMd(
      '---\nname: skill-b\ndescription: Second skill\n---\n\n# Skill B\n'
    )
    try {
      mockGetApiV1BetaSkills.mockResolvedValue({
        data: { skills: [] },
        error: undefined,
      })
      mockPostApiV1BetaSkillsBuild.mockResolvedValue({
        data: { reference: 'skill-a:v0.1.0' },
        error: undefined,
      })
      mockGetApiV1BetaSkillsBuilds.mockResolvedValue({
        data: {
          builds: [
            {
              name: 'skill-b',
              tag: 'skill-a:v0.1.0',
              digest: 'sha256:abc123',
            },
          ],
        },
        error: undefined,
      })

      const handle = await buildHandle()
      const buildTool = handle.tools.build_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
      const result = (await buildTool.execute({
        workdir,
        tag: 'skill-a:v0.1.0',
        force: true,
      })) as { reference?: string; error?: string }

      expect(result.error).toBeUndefined()
      expect(result.reference).toBe('skill-a:v0.1.0')
      expect(mockPostApiV1BetaSkillsBuild).toHaveBeenCalledWith(
        expect.objectContaining({
          body: {
            path: workdir,
            tag: 'skill-a:v0.1.0',
            force: true,
          },
        })
      )
    } finally {
      await fs.rm(workdir, { recursive: true, force: true }).catch(() => {})
    }
  })

  it('builds normally when tag is omitted', async () => {
    const workdir = await createWorkdirWithSkillMd(
      '---\nname: skill-b\ndescription: Second skill\n---\n\n# Skill B\n'
    )
    try {
      mockGetApiV1BetaSkills.mockResolvedValue({
        data: { skills: [] },
        error: undefined,
      })
      mockPostApiV1BetaSkillsBuild.mockResolvedValue({
        data: { reference: 'skill-b:latest' },
        error: undefined,
      })
      mockGetApiV1BetaSkillsBuilds.mockResolvedValue({
        data: {
          builds: [
            {
              name: 'skill-b',
              tag: 'skill-b:latest',
              digest: 'sha256:def456',
            },
          ],
        },
        error: undefined,
      })

      const handle = await buildHandle()
      const buildTool = handle.tools.build_skill as unknown as {
        execute: (input: unknown) => Promise<unknown>
      }
      const result = (await buildTool.execute({ workdir })) as {
        reference?: string
        error?: string
      }

      expect(result.error).toBeUndefined()
      expect(result.reference).toBe('skill-b:latest')
      expect(mockPostApiV1BetaSkillsBuild).toHaveBeenCalledWith(
        expect.objectContaining({
          body: { path: workdir },
        })
      )
    } finally {
      await fs.rm(workdir, { recursive: true, force: true }).catch(() => {})
    }
  })
})
