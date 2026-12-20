import { access, mkdir, open, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import {
  setRuntimeBrowserUnavailableCause,
  type RuntimeBrowserCommandsFactory,
  type RuntimeBrowserUnavailableCause
} from '../../runtime/browser/installation/runtime-browser-commands-factory'
import type { RuntimeMobileSessionBrowserTab } from '../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import { installedEgoLiteCandidates } from './chromium/ego-lite-candidates'
import { ExternalChromiumBrowserProcess } from './chromium/external-chromium-browser-process'
import type { ExternalChromiumLaunch } from './chromium/external-chromium-browser-session'
import { resolveMiodAgentBrowserBinary } from './miod-agent-browser-binary'
import { ElectronServeBrowserProcess } from './electron/electron-serve-browser-process'
import {
  openWindowsBrowserInstallPark,
  watchMiodBrowserInstallPark
} from './miod-browser-install-park'
import { openServeBundlePark } from '../../../shared/remote-runtime/serve-supervisor/serve-bundle-park'
import { MIOD_BROWSER_PARK_LABEL } from '../../../shared/remote-runtime/serve-supervisor/serve-bundle-coordination'
import { errorMessage } from '../../../shared/errors/error-message'
import { MIO_SERVE_APPIMAGE_ENV } from '../../../shared/remote-runtime/serve-supervisor/miod-server-launch-env'

export type MiodBrowserProvider = {
  kind: 'electron' | 'chromium'
  factory: RuntimeBrowserCommandsFactory
  isAvailable(): boolean
  supportsGoogleCookieClear?(): boolean
  getEngineDefaultProfileId?(): Promise<string | null>
  /** Live engine pages in a workspace, listed to clients with the session tabs. */
  listEngineSessionTabs?(worktreeId: string): readonly RuntimeMobileSessionBrowserTab[]
  stop(): Promise<void>
}

export type MiodBrowserProviderOptions = {
  userDataPath: string
  signal?: AbortSignal
  environment?: NodeJS.ProcessEnv
  resolveInstalledElectronExecutable?: () => Promise<string | null>
  resolveAgentBrowserBinary?: () => string | null | Promise<string | null>
}

type ExecutableProbe = 'ok' | 'missing' | 'not_executable'

class MiodBrowserCleanupError extends AggregateError {}

async function cleanupFailedProvider(
  processHandle: { stop(): Promise<void> },
  startupError: unknown
): Promise<never> {
  try {
    await processHandle.stop()
  } catch (cleanupError) {
    throw new MiodBrowserCleanupError([startupError, cleanupError], 'miod_browser_cleanup_failed')
  }
  throw startupError
}

async function probeExecutable(path: string): Promise<ExecutableProbe> {
  const mode = process.platform === 'win32' ? constants.F_OK : constants.X_OK
  try {
    await access(path, mode)
    return 'ok'
  } catch {
    if (mode === constants.F_OK) {
      return 'missing'
    }
  }
  try {
    await access(path, constants.F_OK)
    return 'not_executable'
  } catch {
    return 'missing'
  }
}

export function installedElectronCandidates(
  platform: NodeJS.Platform,
  homePath: string,
  environment: NodeJS.ProcessEnv
): string[] {
  const joinPath = platform === 'win32' ? win32.join : posix.join
  if (platform === 'darwin') {
    return [
      '/Applications/Mio.app/Contents/MacOS/Mio',
      joinPath(homePath, 'Applications', 'Mio.app', 'Contents', 'MacOS', 'Mio')
    ]
  }
  if (platform === 'win32') {
    return [
      ...(environment.LOCALAPPDATA
        ? [joinPath(environment.LOCALAPPDATA, 'Programs', 'Mio', 'Mio.exe')]
        : []),
      ...(environment.ProgramFiles ? [joinPath(environment.ProgramFiles, 'Mio', 'Mio.exe')] : [])
    ]
  }
  const servedAppImage = environment[MIO_SERVE_APPIMAGE_ENV]
  return [
    joinPath(homePath, '.local', 'bin', 'mio'),
    '/usr/local/bin/mio',
    '/usr/bin/mio',
    '/opt/Mio/mio',
    // Last: hosts where an installer copy already works keep it.
    ...(servedAppImage && posix.isAbsolute(servedAppImage) ? [servedAppImage] : [])
  ]
}

async function isScriptShim(path: string): Promise<boolean> {
  try {
    const handle = await open(await realpath(path), 'r')
    try {
      const head = Buffer.alloc(2)
      const { bytesRead } = await handle.read(head, 0, 2, 0)
      return bytesRead === 2 && head[0] === 0x23 && head[1] === 0x21
    } finally {
      await handle.close()
    }
  } catch {
    return true
  }
}

/** Require installer-owned paths or the AppImage serve runs from; never guess other AppImage locations. */
export function resolveInstalledElectronExecutable(
  candidates: string[] = installedElectronCandidates(process.platform, homedir(), process.env)
): Promise<string | null> {
  return firstInstalledExecutable(candidates)
}

async function firstInstalledExecutable(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    if ((await probeExecutable(candidate)) === 'ok' && !(await isScriptShim(candidate))) {
      return candidate
    }
  }
  return null
}

async function startProvider(
  agentBrowserPath: string,
  launch: ExternalChromiumLaunch,
  userDataPath: string,
  signal?: AbortSignal
): Promise<MiodBrowserProvider> {
  const processHandle = new ExternalChromiumBrowserProcess(agentBrowserPath, launch, userDataPath)
  try {
    await processHandle.start(signal)
  } catch (error) {
    return cleanupFailedProvider(processHandle, error)
  }
  return {
    kind: launch.provider,
    factory: (host) => processHandle.createCommands(host),
    isAvailable: () => processHandle.isAvailable(),
    stop: () => processHandle.stop()
  }
}

async function startElectronServeProvider(
  executablePath: string,
  userDataPath: string,
  signal?: AbortSignal,
  environment?: NodeJS.ProcessEnv
): Promise<MiodBrowserProvider> {
  const processHandle = new ElectronServeBrowserProcess(executablePath, userDataPath)
  // Register for macOS bundle replacement and Windows installer locks.
  const park =
    openWindowsBrowserInstallPark({ env: environment }) ??
    (await openServeBundlePark({
      executable: executablePath,
      label: MIOD_BROWSER_PARK_LABEL,
      env: environment
    }))
  // Launching the app while an installer replaces it fails or aborts the install; the watcher starts it once the hold ends.
  const parked = park ? await park.holds() : false
  signal?.throwIfAborted()
  if (!parked) {
    try {
      await processHandle.start(signal)
    } catch (error) {
      return cleanupFailedProvider(processHandle, error)
    }
  }
  const helper = {
    pid: () => processHandle.pid(),
    stop: () => processHandle.stop(),
    start: async (restartSignal: AbortSignal) => {
      try {
        await processHandle.start(restartSignal)
      } catch (error) {
        await processHandle.stop()
        throw error
      }
    }
  }
  const installPark = park ? watchMiodBrowserInstallPark(helper, { park, parked }) : null
  return {
    kind: 'electron',
    supportsGoogleCookieClear: () => processHandle.supportsGoogleCookieClear(),
    getEngineDefaultProfileId: () => processHandle.getEngineDefaultProfileId(),
    listEngineSessionTabs: (worktreeId) => processHandle.sessionTabsForWorktree(worktreeId),
    factory: (host) => processHandle.createCommands(host),
    isAvailable: () => processHandle.isAvailable(),
    stop: async () => {
      await installPark?.close()
      await processHandle.stop()
    }
  }
}

export async function resolveMiodBrowserProvider(
  options: MiodBrowserProviderOptions
): Promise<MiodBrowserProvider | null> {
  const environment = options.environment ?? process.env
  if (options.signal?.aborted) {
    return null
  }
  await mkdir(options.userDataPath, { recursive: true, mode: 0o700 })

  const declined = (cause: RuntimeBrowserUnavailableCause): null => {
    setRuntimeBrowserUnavailableCause(cause)
    return null
  }

  const installedElectronExecutable = await (
    options.resolveInstalledElectronExecutable ?? resolveInstalledElectronExecutable
  )()
  if (options.signal?.aborted) {
    return null
  }
  // Defer Electron failure: configured Chromium may succeed or provide a more actionable cause.
  let electronFailure: RuntimeBrowserUnavailableCause | null = null
  if (installedElectronExecutable) {
    try {
      setRuntimeBrowserUnavailableCause(null)
      return await startElectronServeProvider(
        installedElectronExecutable,
        options.userDataPath,
        options.signal,
        environment
      )
    } catch (error) {
      if (error instanceof MiodBrowserCleanupError) {
        throw error
      }
      if (options.signal?.aborted) {
        return null
      }
      console.warn('[miod] Installed Electron browser provider unavailable:', error)
      electronFailure = { reason: 'electron_start_failed', detail: errorMessage(error) }
    }
  }

  const configuredExecutable = environment.MIO_BROWSER_EXECUTABLE?.trim()
  const chromiumExecutable =
    configuredExecutable ||
    (await firstInstalledExecutable(
      installedEgoLiteCandidates(process.platform, homedir(), environment)
    ))
  if (options.signal?.aborted) {
    return null
  }
  if (!chromiumExecutable) {
    return declined(electronFailure ?? { reason: 'unconfigured' })
  }

  const agentBrowserPath = await (
    options.resolveAgentBrowserBinary ?? resolveMiodAgentBrowserBinary
  )()
  if (!agentBrowserPath) {
    return declined({ reason: 'driver_missing' })
  }

  const probe = configuredExecutable ? await probeExecutable(configuredExecutable) : 'ok'
  if (options.signal?.aborted) {
    return null
  }
  if (probe !== 'ok') {
    return declined({
      reason: probe === 'missing' ? 'executable_not_found' : 'executable_not_executable',
      detail: chromiumExecutable
    })
  }

  try {
    setRuntimeBrowserUnavailableCause(null)
    return await startProvider(
      agentBrowserPath,
      { executablePath: chromiumExecutable, provider: 'chromium' },
      // The state path also keys the driver session. Keep auto-detected Ego Lite separate from explicit browsers.
      configuredExecutable ? options.userDataPath : join(options.userDataPath, 'ego-lite'),
      options.signal
    )
  } catch (error) {
    if (error instanceof MiodBrowserCleanupError) {
      throw error
    }
    if (options.signal?.aborted) {
      return null
    }
    console.warn('[miod] External Chromium browser provider unavailable:', error)
    return declined({ reason: 'chromium_start_failed', detail: errorMessage(error) })
  }
}
