import { access, readFile, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { constants } from 'node:os'
import { spawnProcess } from '@mio/process-host'
import { resolveMiodEntryScript } from '../host-runtime/miod-app-paths'
import { MIOD_EXIT_CONFIGURATION } from '../serve-startup/miod-configuration-exit'
import {
  MIOD_NODE_RUNTIME_MARKER_FILENAME,
  MIOD_SERVER_TARGET_FILENAME,
  MIOD_VERSION_FILENAME,
  miodNodeRuntimeRelativePath
} from '../../../shared/remote-runtime/miod-distribution/miod-artifacts'
import { NODE_RUNTIME_PIN, nodeRuntimeAsset } from '../../../shared/node-runtime/node-runtime-pin'

export class MiodBundledRuntimeError extends Error {}
export const MIOD_BUNDLED_LAUNCHER_ENV = 'MIO_BUNDLED_LAUNCHER_CHANNEL'

async function pathExists(path: string): Promise<boolean> {
  return await access(path).then(
    () => true,
    () => false
  )
}

/** Null for unpackaged entries; reject torn/foreign runtime references in packaged slots. */
export async function resolveBundledMiodRuntime(directory: string): Promise<string | null> {
  const markerPath = join(directory, MIOD_NODE_RUNTIME_MARKER_FILENAME)
  const targetPath = join(directory, MIOD_SERVER_TARGET_FILENAME)
  const [hasMarker, hasTarget, hasVersion] = await Promise.all([
    pathExists(markerPath),
    pathExists(targetPath),
    pathExists(join(directory, MIOD_VERSION_FILENAME))
  ])
  if (!hasMarker && !hasTarget && !hasVersion) {
    return null
  }
  if (!hasTarget) {
    throw new MiodBundledRuntimeError('The bundled Mio runtime target is missing')
  }
  if (!hasMarker) {
    throw new MiodBundledRuntimeError('The bundled Mio runtime reference is missing')
  }
  const target = (await readFile(targetPath, 'utf8')).trim()
  // Compat targets use the same Node version built for older glibc.
  const asset = nodeRuntimeAsset(target)
  if (!asset) {
    throw new MiodBundledRuntimeError(`The bundled Mio runtime target is invalid: ${target}`)
  }
  const executableSha256 = (await readFile(markerPath, 'utf8')).trim()
  // Validate the exact runtime pin: this marker becomes a path segment.
  if (executableSha256 !== asset.executableSha256) {
    throw new MiodBundledRuntimeError(
      `The bundled Mio runtime reference does not name Node ${NODE_RUNTIME_PIN.version}`
    )
  }
  const runtime = join(directory, ...miodNodeRuntimeRelativePath(target, executableSha256))
  if (!(await pathExists(runtime))) {
    throw new MiodBundledRuntimeError('The bundled Mio runtime is missing')
  }
  return runtime
}

export async function resolveBundledMiodSlot(script = process.argv[1]): Promise<string> {
  return dirname(await realpath(resolveMiodEntryScript(script)))
}

export async function isRunningAsBundledMiodRuntime(directory: string): Promise<boolean> {
  const runtime = await resolveBundledMiodRuntime(directory)
  return runtime !== null && (await realpath(process.execPath)) === (await realpath(runtime))
}

/** Reject substituted runtimes before opening profile state. */
export async function assertMiodServerRuntime(): Promise<void> {
  if (Number(process.versions.node.split('.')[0]) < 24) {
    throw new MiodBundledRuntimeError('The Mio server requires Node.js 24 or newer')
  }
  const directory = await resolveBundledMiodSlot()
  const runtime = await resolveBundledMiodRuntime(directory)
  if (runtime && !(await isRunningAsBundledMiodRuntime(directory))) {
    throw new MiodBundledRuntimeError('Start the Mio server with its bundled Node.js runtime')
  }
  if (runtime && process.versions.node !== NODE_RUNTIME_PIN.version) {
    throw new MiodBundledRuntimeError(
      `The bundled Mio runtime must be Node ${NODE_RUNTIME_PIN.version}`
    )
  }
}

/** Hand old service commands to pinned Node before they can open profile state. */
export async function handoffToBundledMiod(): Promise<boolean> {
  const script = process.argv[1]
  if (!script) {
    return false
  }
  const entry = await realpath(script)
  const runtime = await resolveBundledMiodRuntime(dirname(entry))
  if (!runtime) {
    return false
  }
  if ((await realpath(process.execPath)) === (await realpath(runtime))) {
    if (process.versions.node !== NODE_RUNTIME_PIN.version) {
      throw new MiodBundledRuntimeError(
        `The bundled Mio runtime must be Node ${NODE_RUNTIME_PIN.version}`
      )
    }
    return false
  }
  const child = spawnProcess({
    program: runtime,
    args: [entry, ...process.argv.slice(2)],
    env: { ...process.env, [MIOD_BUNDLED_LAUNCHER_ENV]: '1' },
    // Detach so Windows child jobs cannot kill the runtime before launcher-disconnect cleanup.
    detached: true,
    stdio: ['inherit', 'inherit', 'inherit', 'ipc']
  })
  // Node resets nohup; stop through INT/TERM or owner loss instead.
  const ignoreHangup = (): void => {}
  if (process.platform !== 'win32') {
    process.on('SIGHUP', ignoreHangup)
  }
  const forwards = (['SIGINT', 'SIGTERM'] as const).map((signal) => {
    const forward = (): void => {
      if (process.platform === 'win32') {
        // Detached Windows children have their own console; disconnect allows durable shutdown.
        if (child.connected) {
          child.disconnect()
        }
      } else {
        child.kill(signal)
      }
    }
    process.on(signal, forward)
    return { signal, forward }
  })
  const cleanup = (): void => {
    process.off('SIGHUP', ignoreHangup)
    for (const { signal, forward } of forwards) {
      process.off(signal, forward)
    }
  }
  child.once('error', (error) => {
    cleanup()
    console.error('miod: could not start the bundled runtime:', error.message)
    process.exit(MIOD_EXIT_CONFIGURATION)
  })
  child.once('exit', (code, signal) => {
    cleanup()
    if (signal && process.platform !== 'win32') {
      process.kill(process.pid, signal)
      return
    }
    process.exit(code ?? (signal ? 128 + constants.signals[signal] : 1))
  })
  return true
}
