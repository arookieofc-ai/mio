import { readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isNonNullObject as isRecord } from '../../../shared/validation/is-record'
import { durableWriteTempPath, writeFileDurable } from '../../filesystem/durable-file-write'
import { loadWindowsNativeRegistry } from '../../windows/windows-native-registry'
import { readSystemBootId } from '../../system/system-boot'
import { unlinkOwnedDaemonPidFileAsync } from './daemon-owned-artifact-cleanup'

const PREFIX = 'node-daemon-run-'
const SUFFIX = '.json'
const PRIVATE_FILE_MODE = 0o600

type NodeDaemonSession = {
  bootId: string
  // Fast Startup can preserve the boot identity across a Windows sign-out.
  windowsLogonId?: string
}

export type NodeDaemonRun = NodeDaemonSession & {
  launchNonce: string
  pid: number
  startedAtMs: number
  linuxStartTicks?: string
  socketPath: string
  tokenPath: string
  /** The app version that started it, which may since have been updated. */
  appVersion?: string
}

export type NodeDaemonRunRecord = {
  end: () => Promise<void>
}

function isSafeLaunchNonce(launchNonce: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(launchNonce)
}

const recordPath = (runtimeDir: string, launchNonce: string): string =>
  join(runtimeDir, `${PREFIX}${launchNonce}${SUFFIX}`)

export async function readNodeDaemonSession(
  knownBootId?: string
): Promise<NodeDaemonSession | null> {
  if (process.platform !== 'linux' && process.platform !== 'win32') {
    return null
  }
  const bootId = knownBootId ?? (await readSystemBootId())
  if (!bootId) {
    return null
  }
  if (process.platform === 'linux') {
    return { bootId }
  }
  try {
    const windowsLogonId = loadWindowsNativeRegistry().readLogonSid?.()
    return windowsLogonId ? { bootId, windowsLogonId } : null
  } catch {
    return null
  }
}

// Only the launcher that claimed this exact record may count its crash.
export function claimExitedNodeDaemon(runtimeDir: string, run: NodeDaemonRun): Promise<boolean> {
  if (!isSafeLaunchNonce(run.launchNonce)) {
    return Promise.resolve(false)
  }
  return unlinkOwnedDaemonPidFileAsync(
    recordPath(runtimeDir, run.launchNonce),
    run.pid,
    run.launchNonce
  )
}

/** For a daemon that this app stops: it may have no time to remove its own marker. */
export async function removeNodeDaemonRun(
  runtimeDir: string,
  launchNonce: string | null | undefined
): Promise<void> {
  if (launchNonce && isSafeLaunchNonce(launchNonce)) {
    await rm(recordPath(runtimeDir, launchNonce), { force: true }).catch(() => {})
  }
}

export async function readNodeDaemonRuns(runtimeDir: string): Promise<NodeDaemonRun[]> {
  const names = await readdir(runtimeDir).catch((): string[] => [])
  const runs = await Promise.all(
    names
      .filter((name) => name.startsWith(PREFIX) && name.endsWith(SUFFIX))
      .map(async (name) => {
        const run = await readRun(join(runtimeDir, name))
        return run && name === `${PREFIX}${run.launchNonce}${SUFFIX}` ? run : null
      })
  )
  return runs.filter((run) => run !== null)
}

async function readRun(path: string): Promise<NodeDaemonRun | null> {
  try {
    const run: unknown = JSON.parse(await readFile(path, 'utf8'))
    return isRecord(run) &&
      typeof run.launchNonce === 'string' &&
      isSafeLaunchNonce(run.launchNonce) &&
      typeof run.pid === 'number' &&
      Number.isSafeInteger(run.pid) &&
      run.pid > 0 &&
      typeof run.startedAtMs === 'number' &&
      Number.isFinite(run.startedAtMs) &&
      run.startedAtMs > 0 &&
      typeof run.bootId === 'string' &&
      run.bootId.length > 0 &&
      typeof run.socketPath === 'string' &&
      run.socketPath.length > 0 &&
      typeof run.tokenPath === 'string' &&
      run.tokenPath.length > 0
      ? {
          launchNonce: run.launchNonce,
          pid: run.pid,
          startedAtMs: run.startedAtMs,
          bootId: run.bootId,
          socketPath: run.socketPath,
          tokenPath: run.tokenPath,
          ...(typeof run.appVersion === 'string' && run.appVersion.length > 0
            ? { appVersion: run.appVersion }
            : {}),
          ...(typeof run.linuxStartTicks === 'string' && run.linuxStartTicks.length > 0
            ? { linuxStartTicks: run.linuxStartTicks }
            : {}),
          ...(typeof run.windowsLogonId === 'string' && run.windowsLogonId.length > 0
            ? { windowsLogonId: run.windowsLogonId }
            : {})
        }
      : null
  } catch {
    return null
  }
}

export async function startNodeDaemonRun(
  runtimeDir: string,
  run: NodeDaemonRun
): Promise<NodeDaemonRunRecord | null> {
  const { launchNonce } = run
  if (!isSafeLaunchNonce(launchNonce)) {
    return null
  }
  const path = recordPath(runtimeDir, launchNonce)
  try {
    await writeFileDurable(durableWriteTempPath(path), path, JSON.stringify(run), PRIVATE_FILE_MODE)
  } catch {
    // A full disk must not keep the daemon from serving.
    return null
  }
  return {
    end: async () => {
      await unlinkOwnedDaemonPidFileAsync(path, run.pid, launchNonce)
    }
  }
}
