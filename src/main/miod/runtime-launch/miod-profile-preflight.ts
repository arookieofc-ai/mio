import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preflightProfileStateRuntime } from '../../persistence/profile-state/startup/profile-state-runtime-preflight'
import { fileSha256 } from '../../node-runtime/pinned-runtime-materializer'
import {
  MIOD_PROFILE_PREFLIGHT_TIMEOUT_MS,
  parseMiodProfilePreflight,
  miodProfilePreflightResponseSchema,
  type MiodProfilePreflightResponse
} from '../../../shared/remote-runtime/miod-distribution/miod-profile-preflight'
import { readMiodArtifactIdentity } from '../artifact-slots/miod-artifact-identity'
import { MIOD_EXIT_CONFIGURATION } from '../serve-startup/miod-configuration-exit'
import {
  MIOD_STARTUP_PREFLIGHT_ENTRY,
  MIOD_VERSION_FILENAME
} from '../../../shared/remote-runtime/miod-distribution/miod-artifacts'
import { MIOD_NODE_RUNTIME_IDENTITY } from '../../../shared/remote-runtime/miod-distribution/miod-node-runtime-identity'
import { runProcess } from '@mio/process-host'
import { preflightMiodNativeRuntime } from '../native-runtime/miod-runtime-native-preflight'
import { miodCompileCacheEnv } from './miod-compile-cache'
import {
  consumeMiodStartupQualification,
  discardMiodStartupQualification,
  isQualifiableMiodSlot,
  miodStartupQualificationKey,
  recordMiodStartupQualification
} from './miod-startup-qualification'
import {
  isRunningAsBundledMiodRuntime,
  MiodBundledRuntimeError,
  resolveBundledMiodSlot
} from './miod-bundled-runtime'

declare const MIOD_STARTUP_PREFLIGHT_SHA256: string

let pendingQualification: { directory: string; key: string } | null = null
// The last marker write; recording fails open, so it never rejects.
let markerRecording: Promise<void> = Promise.resolve()

/** Qualify packaged startup before touching profile indexes, data-root locks or imports. */
export async function preflightBundledMiodStartup(): Promise<boolean> {
  const directory = await resolveBundledMiodSlot()
  if (!(await isRunningAsBundledMiodRuntime(directory))) {
    return false
  }
  const identity = await readInstalledVersion(directory)
  // Windows' child also proves the process identity table, which depends on host services.
  const key =
    process.platform === 'win32' || !isQualifiableMiodSlot(directory)
      ? null
      : await miodStartupQualificationKey(directory, identity).catch(() => null)
  if (key && (await consumeMiodStartupQualification(directory, key))) {
    pendingQualification = { directory, key }
    return true
  }
  try {
    await runStartupPreflightChild(directory, identity)
  } catch (error) {
    if (key) {
      await discardMiodStartupQualification(directory)
    }
    throw error
  }
  pendingQualification = key ? { directory, key } : null
  return false
}

/** node-pty failed to load at spawn: the next launch must re-probe and report why. */
export async function discardBundledMiodStartupQualification(): Promise<void> {
  pendingQualification = null
  // A record still renaming its marker into place would recreate it after an earlier unlink.
  await markerRecording
  const directory = await resolveBundledMiodSlot()
  if (process.platform !== 'win32' && isQualifiableMiodSlot(directory)) {
    await discardMiodStartupQualification(directory)
  }
}

/** A launch whose node-pty probe did not pass must not let the next one skip either probe. */
export function forgetBundledMiodStartupQualification(): void {
  pendingQualification = null
}

async function runStartupPreflightChild(directory: string, identity: string): Promise<void> {
  const entry = join(directory, MIOD_STARTUP_PREFLIGHT_ENTRY)
  if ((await fileSha256(entry)) !== MIOD_STARTUP_PREFLIGHT_SHA256) {
    throw new MiodBundledRuntimeError('The startup preflight does not match the Mio server')
  }
  const nonce = randomUUID()
  // Keep disposable SQLite ownership and native state out of the serving process.
  const result = await runProcess({
    program: process.execPath,
    args: [entry, nonce],
    env: { ...process.env, MIO_BACKGROUND_LAUNCH: '1', ...miodCompileCacheEnv(directory) },
    timeoutMs: MIOD_PROFILE_PREFLIGHT_TIMEOUT_MS,
    maxOutputBytes: 64 * 1024,
    terminationBarrier: true
  })
  if (result.code !== 0 || result.timedOut || result.outputTruncated) {
    const Failure = result.code === MIOD_EXIT_CONFIGURATION ? MiodBundledRuntimeError : Error
    throw new Failure(`The bundled Mio runtime failed readiness: ${result.stderr}`)
  }
  try {
    parseMiodProfilePreflight(result.stdout, nonce, MIOD_NODE_RUNTIME_IDENTITY, identity)
  } catch (cause) {
    throw new MiodBundledRuntimeError('The bundled runtime returned invalid readiness identity', {
      cause
    })
  }
}

/** Call once readiness is published: only a launch that got there lets the next one skip. */
export async function confirmBundledMiodStartupQualified(): Promise<void> {
  const qualified = pendingQualification
  pendingQualification = null
  if (qualified) {
    markerRecording = recordMiodStartupQualification(qualified.directory, qualified.key)
    await markerRecording
  }
}

export async function runMiodProfilePreflight(
  nonce: string | undefined,
  options: { nativeFeatures?: boolean; servedUserDataPath?: string } = {}
): Promise<void> {
  const checkedNonce = z.string().uuid().parse(nonce)
  const directory = await resolveBundledMiodSlot()
  let artifactVersion: string
  try {
    artifactVersion = await readMiodArtifactIdentity(directory)
  } catch (cause) {
    throw new MiodBundledRuntimeError('The bundled Mio artifacts are incomplete or altered', {
      cause
    })
  }
  const result = await preflightProfileStateRuntime()
  // Host Node rollback launchers do not serve the bundled slot.
  if (await isRunningAsBundledMiodRuntime(directory)) {
    await preflightMiodNativeRuntime(options)
  }
  const response: MiodProfilePreflightResponse = {
    type: 'mio_profile_state_ready',
    nonce: checkedNonce,
    runtime: 'node',
    runtimeVersion: process.versions.node,
    artifactVersion,
    ...result,
    ...(options.servedUserDataPath === undefined
      ? {}
      : { liveDaemonProtocols: await readServedDaemonProtocols(options.servedUserDataPath) })
  }
  console.log(JSON.stringify(response))
}

/** The served data root, never this probe's own, decides which daemons a restart must reach. */
async function readServedDaemonProtocols(servedUserDataPath: string): Promise<number[] | null> {
  // A failed probe leaves the crossing unverifiable; it must not fail the candidate itself.
  try {
    // Import lazily: startup preflight loads this module and needs no daemon code.
    const [{ listLiveDaemonProtocols }, { daemonRuntimeDirFor }, protocol] = await Promise.all([
      import('../../daemon/launch/daemon-generation-liveness'),
      import('../../daemon/endpoint/publication/daemon-runtime-dir'),
      import('../../daemon/protocol/daemon-protocol-version')
    ])
    return await listLiveDaemonProtocols(daemonRuntimeDirFor(servedUserDataPath), [
      protocol.PROTOCOL_VERSION,
      ...protocol.PREVIOUS_DAEMON_PROTOCOL_VERSIONS
    ])
  } catch {
    return null
  }
}

async function readInstalledVersion(directory: string): Promise<string> {
  try {
    return miodProfilePreflightResponseSchema
      .unwrap()
      .shape.artifactVersion.parse(
        (await readFile(join(directory, MIOD_VERSION_FILENAME), 'utf8')).trim()
      )
  } catch (cause) {
    throw new MiodBundledRuntimeError('The installed Mio artifact version is missing or invalid', {
      cause
    })
  }
}
