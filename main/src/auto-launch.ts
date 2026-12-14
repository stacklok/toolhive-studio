import { app } from 'electron'
import path from 'node:path'
import { existsSync, writeFileSync, unlinkSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import log from './logger'
import { AUTO_LAUNCH_DESKTOP_FILENAME } from '@common/app-info'

interface DesktopEntry {
  Type: string
  Name: string
  Exec: string
  Hidden: string
  NoDisplay: string
  'X-GNOME-Autostart-enabled': string
  Comment: string
}

export function createDesktopEntry(execPath: string): string {
  const entry: DesktopEntry = {
    Type: 'Application',
    Name: app.getName(),
    Exec: `"${execPath}" --hidden`,
    Hidden: 'false',
    NoDisplay: 'false',
    'X-GNOME-Autostart-enabled': 'true',
    Comment: `${app.getName()} Auto-Launch`,
  }

  return Object.entries(entry)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')
    .concat('\n')
}

const AUTO_LAUNCH_CACHE_TTL_MS = 30_000

let cachedAutoLaunch: {
  platform: NodeJS.Platform
  value: boolean
  updatedAt: number
} | null = null

export function setAutoLaunch(enabled: boolean) {
  let succeeded = true

  if (process.platform === 'darwin') {
    app.setLoginItemSettings({
      openAtLogin: enabled,
    })
  }

  if (process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: process.execPath,
      args: ['--hidden'],
    })
  }

  if (process.platform === 'linux') {
    const desktopPath = path.join(homedir(), '.config', 'autostart')
    const desktopFile = path.join(
      desktopPath,
      `${AUTO_LAUNCH_DESKTOP_FILENAME}.desktop`
    )

    if (enabled) {
      if (!existsSync(desktopPath)) {
        mkdirSync(desktopPath, { recursive: true })
      }

      try {
        const desktopEntry = `[Desktop Entry]\n${createDesktopEntry(process.execPath)}`
        writeFileSync(desktopFile, desktopEntry)
        log.info(`Created autostart file: ${desktopFile}`)
      } catch (error) {
        succeeded = false
        log.error('Failed to create autostart file: ', error)
      }
    } else {
      try {
        if (existsSync(desktopFile)) {
          unlinkSync(desktopFile)
          log.info(`Removed autostart file: ${desktopFile}`)
        }
      } catch (error) {
        succeeded = false
        log.error('Failed to remove autostart file: ', error)
      }
    }
  }

  if (succeeded) {
    cachedAutoLaunch = {
      platform: process.platform,
      value: enabled,
      updatedAt: Date.now(),
    }
  } else {
    cachedAutoLaunch = null
  }
}

export function getAutoLaunchStatus(): boolean {
  if (
    cachedAutoLaunch &&
    cachedAutoLaunch.platform === process.platform &&
    Date.now() - cachedAutoLaunch.updatedAt < AUTO_LAUNCH_CACHE_TTL_MS
  ) {
    return cachedAutoLaunch.value
  }

  let value: boolean
  if (process.platform === 'linux') {
    const desktopFile = path.join(
      homedir(),
      '.config',
      'autostart',
      `${AUTO_LAUNCH_DESKTOP_FILENAME}.desktop`
    )
    value = existsSync(desktopFile)
  } else if (process.platform === 'win32') {
    // For Windows, we need to pass the same path and args that were used in setAutoLaunch
    // to get the correct status
    const settings = app.getLoginItemSettings({
      path: process.execPath,
      args: ['--hidden'],
    })
    value = settings.openAtLogin
  } else {
    // For macOS, no parameters needed
    const settings = app.getLoginItemSettings()
    value = settings.openAtLogin
  }

  cachedAutoLaunch = {
    platform: process.platform,
    value,
    updatedAt: Date.now(),
  }
  return value
}
