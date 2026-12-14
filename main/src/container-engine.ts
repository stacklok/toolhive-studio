import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { platform } from 'node:os'
import log from './logger'
import { createEnhancedPath } from './utils/enhanced-path'

const execFileAsync = promisify(execFile)
const CONTAINER_CHECK_TIMEOUT_MS = 10_000

interface ContainerEngineStatus {
  docker: boolean
  podman: boolean
  available: boolean
}

let inFlightCheck: Promise<ContainerEngineStatus> | null = null

const tryBinary = async (binary: string, args: string[]): Promise<boolean> => {
  try {
    // createEnhancedPath() is a superset of process.env.PATH, so invoking
    // execFile once with enhanced PATH avoids both shell overhead and double-spawning.
    await execFileAsync(binary, args, {
      windowsHide: true,
      timeout: CONTAINER_CHECK_TIMEOUT_MS,
      env: { ...process.env, PATH: createEnhancedPath() },
    })
    return true
  } catch {
    return false
  }
}

const getCommandName = (base: string): string =>
  platform() === 'win32' ? `${base}.exe` : base

const checkDocker = (): Promise<boolean> =>
  tryBinary(getCommandName('docker'), ['ps'])

const checkPodman = (): Promise<boolean> =>
  tryBinary(getCommandName('podman'), ['ps'])

const createStatus = (
  docker: boolean,
  podman: boolean
): ContainerEngineStatus => ({
  docker,
  podman,
  available: docker || podman,
})

export const checkContainerEngine =
  async (): Promise<ContainerEngineStatus> => {
    if (inFlightCheck) return inFlightCheck

    inFlightCheck = (async () => {
      const [docker, podman] = await Promise.allSettled([
        checkDocker(),
        checkPodman(),
      ]).then((results) =>
        results.map((result) => {
          if (result.status === 'rejected') return false
          return result.value
        })
      )

      const status = createStatus(!!docker, !!podman)

      if (!status.available) {
        log.warn('No container engines detected')
      }

      return status
    })().finally(() => {
      inFlightCheck = null
    })

    return inFlightCheck
  }
