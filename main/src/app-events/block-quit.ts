import { app } from 'electron'
import {
  getTearingDownState,
  setTearingDownState,
  setQuittingState,
} from '../app-state'
import {
  recreateMainWindowForShutdown,
  sendToMainWindowRenderer,
} from '../main-window'
import { stopToolhive, binPath } from '../toolhive-manager'
import { stopOwnedProxy } from '../chat/providers/thv-llm'
import { stopAllServers } from '../graceful-exit'
import { createMainProcessFetch } from '../unix-socket-fetch'
import { safeTrayDestroy } from '../system-tray'
import { shutdownChatRuntime } from '../chat/runtime/lifecycle'
import log from '../logger'

/** Hold the quit, run teardown, then really exit. */
export async function blockQuit(source: string, event?: Electron.Event) {
  if (getTearingDownState()) return
  setTearingDownState(true)
  setQuittingState(true)
  log.info(`[${source}] initiating graceful teardown...`)

  if (event) {
    event.preventDefault()
  }

  try {
    await stopAllServers(binPath, {
      createFetch: createMainProcessFetch,
      // Only recreate/show the shutdown UI when there are actually running
      // servers to stop, avoiding a 500-1500ms stall on 0-server quits.
      onBeforeStop: async () => {
        try {
          const shutdownWindow = await recreateMainWindowForShutdown()
          if (shutdownWindow) {
            sendToMainWindowRenderer('graceful-exit')
            // Brief yield so the renderer can navigate to /shutdown and paint
            // before workload stop calls begin, without stalling 0-server quits.
            await new Promise((resolve) => setTimeout(resolve, 100))
          }
        } catch (err) {
          log.error('Failed to send graceful-exit message: ', err)
        }
      },
    })
  } catch (err) {
    log.error('Teardown failed: ', err)
  } finally {
    await shutdownChatRuntime()
    stopOwnedProxy()
    // Stop the embedded ToolHive server
    stopToolhive()

    safeTrayDestroy()
    app.quit()
  }
}
