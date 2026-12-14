import { app, nativeTheme, session } from 'electron'
import { getDb } from '../db/database'
import { runMigrations } from '../db/migrator'
import { reconcileFromStore } from '../db/reconcile-from-store'
import { bootstrapChatRuntime } from '../chat/runtime/lifecycle'
import { resetUpdateState, initAutoUpdate } from '../auto-update'
import { validateCliAlignment, handleValidationResult } from '../cli'
import {
  setCliValidationResult,
  setCliValidationPromise,
  getTray,
} from '../app-state'
import { initTray, safeTrayDestroy } from '../system-tray'
import { createApplicationMenu } from '../menu'
import {
  startToolhive,
  isToolhiveRunning,
  stopToolhive,
} from '../toolhive-manager'
import {
  startConfiguredLlmProxyIfNeeded,
  stopOwnedProxy,
} from '../chat/providers/thv-llm'
import { registerApiFetchHandlers } from '../unix-socket-fetch'
import { getMainWindow, createMainWindow, hideMainWindow } from '../main-window'
import { extractDeepLinkFromArgs, handleDeepLink } from '../deep-links'
import { getCspString } from '../csp'
import log from '../logger'

export function register() {
  app.whenReady().then(async () => {
    // Register CSP header handler once before loading the window, with a
    // precomputed CSP string rather than rebuilding it on every response.
    const cspHeader =
      process.env.NODE_ENV === 'development'
        ? null
        : [getCspString(import.meta.env.VITE_SENTRY_DSN)]

    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      if (!cspHeader) {
        return callback({ responseHeaders: details.responseHeaders })
      }
      return callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': cspHeader,
        },
      })
    })

    // Initialize SQLite database, run migrations, and reconcile from electron-store
    // synchronously first so downstream startup tasks can safely read settings.
    let dbReady = false
    try {
      getDb()
      runMigrations()
      reconcileFromStore()
      dbReady = true
    } catch (err) {
      log.error('[DB] Database initialization failed:', err)
    }

    resetUpdateState()

    // Register IPC handlers for renderer -> main -> thv API bridge before
    // creating the window so the renderer can talk to the socket immediately.
    registerApiFetchHandlers()

    // Overlap independent startup work instead of running a strict serial
    // waterfall: ToolHive daemon spawn, chat runtime bootstrap, CLI alignment
    // validation, and BrowserWindow creation can all make progress concurrently.
    const chatRuntimePromise = dbReady
      ? bootstrapChatRuntime().catch((err) => {
          log.error('[DB] Chat runtime initialization failed:', err)
        })
      : Promise.resolve()

    const shouldValidateCli =
      app.isPackaged || process.env.FORCE_CLI_VALIDATION === 'true'
    const cliValidationPromise = shouldValidateCli
      ? (async () => {
          const validation = await validateCliAlignment()
          const result = await handleValidationResult(validation)
          setCliValidationResult(result)
          log.info(`CLI validation result: ${result.status}`)
        })().catch((err) => {
          log.error('CLI alignment validation failed:', err)
        })
      : (() => {
          log.info('Skipping CLI alignment validation in dev mode')
          setCliValidationResult({ status: 'valid' })
          return Promise.resolve()
        })()
    setCliValidationPromise(cliValidationPromise)

    // Initialize tray and menu synchronously before starting ToolHive so
    // startToolhive can update tray status as soon as the process spawns.
    try {
      initTray({ toolHiveIsRunning: false })
      log.info('System tray initialized successfully')
      createApplicationMenu()
    } catch (error) {
      log.error('Failed to initialize system tray: ', error)
    }

    // Initialize auto-update system
    initAutoUpdate({
      mainWindowGetter: () => getMainWindow(),
      windowCreator: () => createMainWindow(),
    })

    // Spawn ToolHive immediately in parallel with chat bootstrap and CLI validation.
    const toolhiveStartPromise = startToolhive()
    void startConfiguredLlmProxyIfNeeded()

    // Ensure the local SQLite/Effect chat runtime is ready before opening the
    // window so immediate Playground IPC calls never observe a half-booted state.
    await chatRuntimePromise

    // Create main window concurrently with ToolHive spawn and CLI validation.
    try {
      const mainWindow = await createMainWindow()

      if (mainWindow) {
        mainWindow.webContents.on('before-input-event', (event, input) => {
          const isCmdQ =
            process.platform === 'darwin' &&
            input.meta &&
            input.key.toLowerCase() === 'q'
          const isCtrlQ =
            process.platform !== 'darwin' &&
            input.control &&
            input.key.toLowerCase() === 'q'

          if (isCmdQ || isCtrlQ) {
            event.preventDefault()
            log.info('CmdOrCtrl+Q pressed, hiding window')
            try {
              hideMainWindow()
            } catch (error) {
              log.error('Failed to hide window on keyboard shortcut:', error)
            }
          }
        })

        mainWindow.webContents.once('did-finish-load', () => {
          log.info('Main window did-finish-load event triggered')
        })

        // Windows-specific: Handle system shutdown/restart/logout
        if (process.platform === 'win32') {
          mainWindow.on('session-end', (event) => {
            log.info(
              `[session-end] Windows session ending (reasons: ${event.reasons.join(', ')}), forcing cleanup...`
            )
            stopOwnedProxy()
            stopToolhive()
            safeTrayDestroy()
          })
        }
      }
    } catch (error) {
      log.error('Failed to create main window:', error)
    }

    await Promise.all([
      toolhiveStartPromise,
      chatRuntimePromise,
      cliValidationPromise,
    ])

    // Handle deep link URL from initial cold launch (Windows/Linux).
    // On macOS this is handled by the 'open-url' event in will-finish-launching.
    if (process.platform !== 'darwin') {
      const initialDeepLink = extractDeepLinkFromArgs(process.argv)
      if (initialDeepLink) {
        log.info(`[deep-link] Cold start with deep link: ${initialDeepLink}`)
        // TODO: Evaluate if pollWindowReady is sufficient for cold start or if
        // we need an explicit readiness signal from the renderer
        handleDeepLink(initialDeepLink)
      }
    }

    // Non-Windows platforms: refresh tray icon when theme changes
    nativeTheme.on('updated', () => {
      if (getTray() && process.platform !== 'win32') {
        try {
          getTray()?.destroy()
          initTray({ toolHiveIsRunning: isToolhiveRunning() })
        } catch (error) {
          log.error('Failed to update tray after theme change: ', error)
        }
      }
    })
  })
}
