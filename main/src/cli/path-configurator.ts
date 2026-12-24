/**
 * PATH Configuration
 * Shell RC file PATH modification for CLI access (THV-0020)
 */

import {
  existsSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  mkdirSync,
} from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'
import { exec, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as Sentry from '@sentry/electron/main'
import {
  getShellRcFiles,
  LEGACY_BASH_PROFILE_PATH,
  SHELL_PATH_ENTRY,
  SHELL_PATH_MARKERS,
  FISH_PATH_ENTRY,
} from './constants'
import type { PathConfigStatus } from './types'
import log from '../logger'

const execAsyncRaw = promisify(exec)
const execFileAsyncRaw = promisify(execFile)

function expandWindowsEnvVars(value: string): string {
  const envEntries = Object.entries(process.env)
  return value.replace(/%([^%]+)%/g, (match, name: string) => {
    const found = envEntries.find(
      ([k]) => k.toLowerCase() === name.toLowerCase()
    )
    return found?.[1] ?? match
  })
}

/**
 * Reads the Windows HKCU\Environment Path value directly via `reg.exe`
 * (~15-30ms) instead of booting the PowerShell CLR + user profile (~500-2000ms).
 * Falls back to PowerShell with `-NoProfile -NonInteractive` if `reg.exe` fails.
 */
async function readWindowsUserPath(): Promise<string> {
  try {
    const { stdout } = await execFileAsyncRaw(
      'reg.exe',
      ['query', 'HKCU\\Environment', '/v', 'Path'],
      { windowsHide: true, timeout: 5_000 }
    )
    const match = /^\s*Path\s+(REG_(?:EXPAND_)?SZ)\s+(.*)$/im.exec(stdout)
    if (match?.[2] !== undefined) {
      const rawValue = match[2].trim()
      return match[1]!.toUpperCase() === 'REG_EXPAND_SZ'
        ? expandWindowsEnvVars(rawValue)
        : rawValue
    }
  } catch {
    // Fall through to PowerShell
  }

  const { stdout } = await execAsync(
    `powershell -NoProfile -NonInteractive -Command "[Environment]::GetEnvironmentVariable('Path', 'User')"`
  )
  return stdout.trim()
}

// Hide the console window that would otherwise flash on Windows for each call
const execAsync = (command: string) =>
  execAsyncRaw(command, { windowsHide: true })

const escapeRegex = (str: string): string =>
  str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Escape for PowerShell by encoding the command as Base64
// This avoids shell escaping issues entirely
const encodePowerShellCommand = (command: string): string => {
  // PowerShell -EncodedCommand expects UTF-16LE Base64
  const utf16le = Buffer.from(command, 'utf16le')
  return utf16le.toString('base64')
}

const generatePathBlock = (isFish: boolean = false): string => {
  const pathEntry = isFish ? FISH_PATH_ENTRY : SHELL_PATH_ENTRY
  return [SHELL_PATH_MARKERS.start, pathEntry, SHELL_PATH_MARKERS.end].join(
    '\n'
  )
}

const contentHasPathConfig = (content: string): boolean =>
  content.includes(SHELL_PATH_MARKERS.start)

const removePathBlockFromContent = (content: string): string => {
  const blockPattern = new RegExp(
    `\\n*${escapeRegex(SHELL_PATH_MARKERS.start)}[\\s\\S]*?${escapeRegex(SHELL_PATH_MARKERS.end)}\\n*`,
    'g'
  )
  return content.replace(blockPattern, '\n')
}

const detectDefaultShell = async (): Promise<'bash' | 'zsh' | 'fish'> => {
  const shellEnv = process.env.SHELL ?? ''
  const lower = shellEnv.toLowerCase()

  if (lower.includes('zsh')) return 'zsh'
  if (lower.includes('fish')) return 'fish'
  if (lower.includes('bash')) return 'bash'

  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execAsync(
        `dscl . -read /Users/${process.env.USER} UserShell`
      )
      const dscLower = stdout.toLowerCase()
      if (dscLower.includes('zsh')) return 'zsh'
      if (dscLower.includes('fish')) return 'fish'
      if (dscLower.includes('bash')) return 'bash'
    } catch {
      // Ignore detection errors
    }
  }

  return 'bash'
}

const addPathToFile = (filePath: string, isFish: boolean = false): boolean => {
  const dir = path.dirname(filePath)

  try {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }

    if (existsSync(filePath)) {
      const content = readFileSync(filePath, 'utf8')

      if (contentHasPathConfig(content)) {
        log.info(`PATH already configured in: ${filePath}`)
        return true
      }

      const pathBlock = generatePathBlock(isFish)
      appendFileSync(filePath, `\n\n${pathBlock}\n`, 'utf8')
    } else {
      const pathBlock = generatePathBlock(isFish)
      writeFileSync(filePath, `${pathBlock}\n`, 'utf8')
    }

    log.info(`Added PATH configuration to: ${filePath}`)
    return true
  } catch (error) {
    log.error(`Failed to add PATH to ${filePath}: ${error}`)
    return false
  }
}

const removePathFromFile = (filePath: string): boolean => {
  if (!existsSync(filePath)) {
    return true
  }

  try {
    const content = readFileSync(filePath, 'utf8')

    if (!contentHasPathConfig(content)) {
      return true
    }

    const newContent = removePathBlockFromContent(content)
    writeFileSync(filePath, newContent, 'utf8')
    log.info(`Removed PATH configuration from: ${filePath}`)
    return true
  } catch (error) {
    log.error(`Failed to remove PATH from ${filePath}: ${error}`)
    return false
  }
}

async function configureWindowsPath(): Promise<{
  success: boolean
  modifiedFiles: string[]
}> {
  const toolhiveBinPath = path.join(
    process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local'),
    // eslint-disable-next-line no-restricted-syntax -- CLI install path segment — thv-owned directory
    'ToolHive',
    'bin'
  )

  try {
    // Query actual user PATH from Windows
    const userPath = await readWindowsUserPath()
    const isAlreadyConfigured = userPath
      .split(';')
      .some((p) => p.toLowerCase() === toolhiveBinPath.toLowerCase())

    if (isAlreadyConfigured) {
      log.info('Windows PATH already configured')
      return { success: true, modifiedFiles: ['Windows User PATH'] }
    }

    // Add to user PATH using PowerShell with encoded command to prevent injection
    const command = `[Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ';${toolhiveBinPath}', 'User')`
    const encodedCommand = encodePowerShellCommand(command)
    await execAsync(
      `powershell -NoProfile -NonInteractive -EncodedCommand ${encodedCommand}`
    )
    log.info(`Added ${toolhiveBinPath} to Windows user PATH`)
    return { success: true, modifiedFiles: ['Windows User PATH'] }
  } catch (error) {
    log.error(`Failed to configure Windows PATH: ${error}`)
    return { success: false, modifiedFiles: [] }
  }
}

/**
 * Removes the legacy ToolHive PATH block from .bash_profile if present.
 * Previous versions wrote to both .bashrc and .bash_profile for bash users,
 * causing duplicate PATH entries. This runs unconditionally on every launch.
 */
export function cleanupLegacyBashProfile(): void {
  if (
    existsSync(LEGACY_BASH_PROFILE_PATH) &&
    contentHasPathConfig(readFileSync(LEGACY_BASH_PROFILE_PATH, 'utf8'))
  ) {
    removePathFromFile(LEGACY_BASH_PROFILE_PATH)
    log.info('Cleaned up legacy PATH block from .bash_profile')
  }
}

export async function configureShellPath(): Promise<{
  success: boolean
  modifiedFiles: string[]
}> {
  return Sentry.startSpanManual(
    {
      name: 'CLI configure shell PATH',
      op: 'cli.configure_path',
      attributes: {
        'analytics.source': 'tracking',
        'analytics.type': 'event',
        'cli.platform': process.platform,
      },
    },
    async (span) => {
      if (process.platform === 'win32') {
        span.setAttribute('cli.is_windows', true)

        const result = await configureWindowsPath()
        span.setAttribute('cli.path_configured', result.success)
        span.end()
        return result
      }

      const shellRcFiles = getShellRcFiles()
      const modifiedFiles: string[] = []

      const defaultShell = await detectDefaultShell()
      log.info(`Detected default shell: ${defaultShell}`)

      // Record detected shell in span for analytics
      span.setAttribute('cli.detected_shell', defaultShell)

      const defaultShellFiles = shellRcFiles[defaultShell] ?? []
      const isFish = defaultShell === 'fish'

      for (const rcFile of defaultShellFiles) {
        if (addPathToFile(rcFile, isFish)) {
          modifiedFiles.push(rcFile)
        }
      }

      const otherShells = Object.entries(shellRcFiles).filter(
        ([shell]) => shell !== defaultShell
      )

      for (const [shell, files] of otherShells) {
        const shellIsFish = shell === 'fish'

        for (const rcFile of files) {
          if (existsSync(rcFile) && addPathToFile(rcFile, shellIsFish)) {
            if (!modifiedFiles.includes(rcFile)) {
              modifiedFiles.push(rcFile)
            }
          }
        }
      }

      cleanupLegacyBashProfile()

      span.setAttributes({
        'cli.path_configured': true,
        'cli.modified_files_count': modifiedFiles.length,
      })
      span.end()
      return { success: true, modifiedFiles }
    }
  )
}

async function removeWindowsPath(): Promise<{
  success: boolean
  modifiedFiles: string[]
}> {
  const toolhiveBinPath = path.join(
    process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local'),
    // eslint-disable-next-line no-restricted-syntax -- CLI install path segment — thv-owned directory
    'ToolHive',
    'bin'
  )

  try {
    // Remove from user PATH using PowerShell with encoded command to prevent injection
    const pathLower = toolhiveBinPath.toLowerCase()
    const command = `$currentPath = [Environment]::GetEnvironmentVariable('Path', 'User'); $newPath = ($currentPath -split ';' | Where-Object { $_.ToLower() -ne '${pathLower}' }) -join ';'; [Environment]::SetEnvironmentVariable('Path', $newPath, 'User')`
    const encodedCommand = encodePowerShellCommand(command)
    await execAsync(`powershell -EncodedCommand ${encodedCommand}`)
    log.info(`Removed ${toolhiveBinPath} from Windows user PATH`)
    return { success: true, modifiedFiles: ['Windows User PATH'] }
  } catch (error) {
    log.error(`Failed to remove from Windows PATH: ${error}`)
    return { success: false, modifiedFiles: [] }
  }
}

export async function removeShellPath(): Promise<{
  success: boolean
  modifiedFiles: string[]
}> {
  if (process.platform === 'win32') {
    return removeWindowsPath()
  }

  const shellRcFiles = getShellRcFiles()
  const modifiedFiles: string[] = []

  const allFiles = Object.values(shellRcFiles).flat()

  // Include legacy .bash_profile in removal sweep
  if (!allFiles.includes(LEGACY_BASH_PROFILE_PATH)) {
    allFiles.push(LEGACY_BASH_PROFILE_PATH)
  }

  for (const rcFile of allFiles) {
    if (removePathFromFile(rcFile)) {
      modifiedFiles.push(rcFile)
    }
  }

  return { success: true, modifiedFiles }
}

export async function checkPathConfiguration(): Promise<PathConfigStatus> {
  if (process.platform === 'win32') {
    const toolhiveBinPath = path.join(
      process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local'),
      // eslint-disable-next-line no-restricted-syntax -- CLI install path segment — thv-owned directory
      'ToolHive',
      'bin'
    )

    try {
      // Query the actual user PATH from Windows, not process.env.PATH
      const userPath = await readWindowsUserPath()
      const isConfigured = userPath
        .split(';')
        .some((p) => p.toLowerCase() === toolhiveBinPath.toLowerCase())

      return {
        isConfigured,
        modifiedFiles: isConfigured ? ['Windows User PATH'] : [],
        pathEntry: toolhiveBinPath,
      }
    } catch {
      // Fallback to process.env.PATH if PowerShell fails
      const pathEnv = process.env.PATH ?? ''
      const isConfigured = pathEnv
        .split(';')
        .some((p) => p.toLowerCase() === toolhiveBinPath.toLowerCase())

      return { isConfigured, modifiedFiles: [], pathEntry: toolhiveBinPath }
    }
  }

  const shellRcFiles = getShellRcFiles()
  const allFiles = Object.values(shellRcFiles).flat()

  // Include legacy .bash_profile in check sweep
  if (!allFiles.includes(LEGACY_BASH_PROFILE_PATH)) {
    allFiles.push(LEGACY_BASH_PROFILE_PATH)
  }

  const configuredFiles = allFiles.filter((filePath) => {
    if (!existsSync(filePath)) return false
    try {
      const content = readFileSync(filePath, 'utf8')
      return contentHasPathConfig(content)
    } catch {
      return false
    }
  })

  return {
    isConfigured: configuredFiles.length > 0,
    modifiedFiles: configuredFiles,
    pathEntry: SHELL_PATH_ENTRY,
  }
}
