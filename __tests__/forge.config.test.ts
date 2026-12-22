import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const { cpSyncMock, prunePrebuildsMock } = vi.hoisted(() => ({
  cpSyncMock: vi.fn(),
  prunePrebuildsMock: vi.fn(),
}))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    cpSync: cpSyncMock,
  }
})

vi.mock('../utils/prune-better-sqlite3-prebuilds', () => ({
  pruneBetterSqlite3Prebuilds: prunePrebuildsMock,
}))

import config from '../forge.config'

/**
 * Regression test for: Fedora RPM install conflicts with podman-docker
 * because the RPM hard-requires Docker.
 *
 * The previous config declared `requires: ['docker >= 20.10']`, which on
 * Fedora forces dnf to install moby-engine. moby-engine declares
 * `Provides: docker`, but it conflicts with the `podman-docker` package
 * that users running Podman as their container runtime have installed.
 *
 * ToolHive supports Podman as a runtime, so the RPM must not hard-pin
 * the `docker` package as the only acceptable dependency.
 */
describe('forge.config — RPM maker dependency', () => {
  it('does not hard-require the docker package (would conflict with podman-docker on Fedora)', async () => {
    // Class instances of MakerRpm expose `name === 'rpm'`; plain-object
    // makers would use `name === '@electron-forge/maker-rpm'`.
    const rpmMaker = config.makers?.find(
      (m) =>
        (m as { name?: string }).name === 'rpm' ||
        (m as { name?: string }).name === '@electron-forge/maker-rpm'
    )

    expect(rpmMaker, 'RPM maker should be registered').toBeDefined()

    // MakerBase stores the user-provided config on `configOrConfigFetcher`
    // until `prepareConfig()` is called (which copies it to `config`).
    await (
      rpmMaker as unknown as { prepareConfig: (arch: string) => Promise<void> }
    ).prepareConfig('x64')

    const rpmConfig = (
      rpmMaker as unknown as { config: { options?: { requires?: string[] } } }
    ).config
    const requires = rpmConfig.options?.requires ?? []

    const hardDockerRequire = requires.find((r) =>
      /^docker(\s|$|>=|<=|=|>|<)/.test(r)
    )
    expect(
      hardDockerRequire,
      `RPM "Requires: ${hardDockerRequire}" forces moby-engine on Fedora and conflicts with podman-docker. Use a boolean dependency or remove the requirement so Podman setups can install the RPM.`
    ).toBeUndefined()
  })
})

describe('forge.config — packageAfterCopy native modules', () => {
  it('copies better-sqlite3 and prunes prebuilds to the build target', async () => {
    cpSyncMock.mockClear()
    prunePrebuildsMock.mockClear()

    const hook = config.hooks?.packageAfterCopy
    expect(hook).toBeTypeOf('function')

    await hook!({} as never, '/build/path', '34.0.0', 'linux', 'arm64')

    expect(cpSyncMock).toHaveBeenCalledTimes(1)
    expect(cpSyncMock).toHaveBeenCalledWith(
      path.join(process.cwd(), 'node_modules', 'better-sqlite3'),
      path.join('/build/path', 'node_modules', 'better-sqlite3'),
      expect.objectContaining({ recursive: true, dereference: true })
    )
    expect(prunePrebuildsMock).toHaveBeenCalledWith(
      path.join('/build/path', 'node_modules', 'better-sqlite3', 'prebuilds'),
      'linux',
      'arm64'
    )
  })
})

describe('forge.config — DMG maker per-arch naming', () => {
  it('resolves architecture-suffixed DMG filenames while keeping the app volume title', async () => {
    const dmgMaker = config.makers?.find(
      (m) => (m as { name?: string }).name === 'dmg'
    ) as
      | {
          prepareConfig: (arch: string) => Promise<void>
          config: { name?: string; title?: string }
        }
      | undefined

    expect(dmgMaker, 'DMG maker should be registered').toBeDefined()

    await dmgMaker!.prepareConfig('arm64')
    expect(dmgMaker!.config.name).toBe('ToolHive-arm64')
    expect(dmgMaker!.config.title).toBe('ToolHive')

    await dmgMaker!.prepareConfig('x64')
    expect(dmgMaker!.config.name).toBe('ToolHive-x64')
    expect(dmgMaker!.config.title).toBe('ToolHive')
  })
})
