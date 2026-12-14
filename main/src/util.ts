import { app, BrowserWindow } from 'electron'
import { existsSync, readFile } from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'
import log from './logger'
import { delay } from '../../utils/delay'

export function getAppVersion(): string {
  if (process.env.SENTRY_RELEASE) {
    return process.env.SENTRY_RELEASE
  }
  return app.getVersion()
}

const MAX_WINDOW_READY_WAIT_MS = 10_000

export async function pollWindowReady(
  window: BrowserWindow,
  deadline = Date.now() + MAX_WINDOW_READY_WAIT_MS
): Promise<void> {
  if (!window || window.isDestroyed()) {
    return
  }
  if (window.isVisible() && !window.webContents.isLoading()) {
    log.info('Window is ready and visible')
    return
  }
  if (Date.now() >= deadline) {
    log.warn('Timed out waiting for window to become ready')
    throw new Error('Timed out waiting for window to become ready')
  }

  await delay(50)
  return pollWindowReady(window, deadline)
}

export function isOfficialReleaseBuild(): boolean {
  try {
    const version = getAppVersion()
    return /^\d+\.\d+\.\d+$/.test(version)
  } catch {
    log.error('Failed to get app version')
    return false
  }
}

function getToolhiveDataPath(): string {
  const home = homedir()
  const paths: Partial<Record<NodeJS.Platform, string>> = {
    win32: path.join(home, 'AppData', 'Local', 'Toolhive'),
    darwin: path.join(home, 'Library', 'Application Support', 'Toolhive'),
    linux: path.join(home, '.local', 'share', 'toolhive'),
  }

  return paths[process.platform] || app.getPath('userData')
}

let cachedInstanceId: string | null = null

export async function getInstanceId() {
  if (cachedInstanceId) {
    return cachedInstanceId
  }

  try {
    const userDataPath = getToolhiveDataPath()
    const updatesFilePath = path.join(userDataPath, 'updates.json')
    if (!existsSync(updatesFilePath)) {
      log.warn(`Updates file does not exist: ${updatesFilePath}`)
      return ''
    }

    const content = await new Promise<string>((resolve, reject) => {
      readFile(updatesFilePath, 'utf8', (err, data) => {
        if (err) reject(err)
        else resolve(data)
      })
    })

    const updatesData = JSON.parse(content)
    const instanceId = updatesData?.instance_id
    if (typeof instanceId === 'string' && instanceId.length > 0) {
      cachedInstanceId = instanceId
    }
    return instanceId
  } catch (error) {
    log.error('Failed to retrieve instance_id:', error)
    return ''
  }
}
