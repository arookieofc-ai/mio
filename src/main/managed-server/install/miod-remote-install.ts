import { randomUUID } from 'node:crypto'
import {
  isMiodExecutableArtifact,
  miodArtifactFilenames
} from '../../../shared/remote-runtime/miod-distribution/miod-artifacts'
import { miodAgentBrowserNativeName } from '../../../shared/remote-runtime/miod-distribution/miod-agent-browser-name'
import type { NodeRuntimeTarget } from '../../../shared/node-runtime/node-runtime-pin'
import { ensureRemoteMiodNodeRuntime } from './miod-remote-node-runtime'
import { recordedRemoteNodeRuntimeProbeCommand } from './miod-remote-node-runtime-recorded-probe'
import { cachedMiodSlotInstalled } from './miod-remote-install-cached-probe'
import {
  execCommand,
  isSshCommandExitError,
  isUnconfirmedSshCommandTermination
} from '../../ssh/remote-exec/remote-exec-command'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import type { MiodHostTransport } from './miod-host-transport'
import {
  joinRemotePath,
  remoteDirname,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'
import { MIOD_INSTALL_MODEL } from './remote-install-model'
import { acquireInstallLock, type InstallLockWait } from './remote-install-lock'
import {
  INSTALL_LOCK_FENCE_EXIT_CODE,
  installLockFenceStatement,
  installLockReleaseGate
} from './remote-install-lock-holder-commands'
import { startInstallLockHolder, type InstallLockHolder } from './remote-install-lock-holder'
import { RELAY_INSTALL_LOCK_NAME } from '../../../shared/remote-runtime/relay/relay-install-lock-name'
import { MIOD_FENCE_OWNER_FILENAME } from '../activation/miod-activation-fence-scope'
import { forgetHeldMiodFence, rememberHeldMiodFence } from '../activation/miod-held-fence-tokens'
import { exitedOwnLockProof } from '../activation/miod-exited-own-lock'
import { miodWindowsBaseDir } from './miod-remote-windows-node'
import { uploadRemoteInstallDirectory, writeRemoteInstallFile } from './remote-install-transfers'
import {
  abandonInstall,
  finalizeInstall,
  isRemoteInstallComplete
} from './remote-versioned-install'
import {
  listNewestOtherSlotStatement,
  mayReuseInstalledMiodSlot,
  parseNewestOtherSlot,
  uploadReusingInstalledSlot
} from './miod-remote-unchanged-files'

export async function installMiodBundle(
  options: {
    conn: MiodHostTransport
    host: RemoteHostPlatform
    localMiodDir: string
    target: NodeRuntimeTarget
    /** Lazily acquire verified runtime bytes only if the host needs them. */
    nodeRuntimeArchive: () => Promise<string>
    /** Offline archive location named when downloads fail. */
    nodeRuntimeOfflineArchivePath?: string
    /** Per-source connect budget for the host's own download fallback. */
    nodeRuntimeHostConnectTimeoutSeconds?: number
    /** WSL opt-in: reuse a matching stat signature previously hashed to this pin. */
    recordedNodeRuntimeProbe?: boolean
    /** WSL opt-in: wait through to stale takeover instead of giving up at the step timeout. */
    localWslHost?: boolean
    /** Another holder keeps the install lock: called at each recheck, then with null once taken. */
    onInstallLockWait?: (wait: InstallLockWait | null) => void
    signal?: AbortSignal
  },
  fullVersion: string,
  remoteDir: string
): Promise<'uploaded' | 'reused'> {
  if (options.recordedNodeRuntimeProbe && (await cachedMiodSlotInstalled(options, remoteDir))) {
    return 'reused'
  }
  // Existing slot bytes are unusable without their referenced runtime.
  await ensureRemoteMiodNodeRuntime({
    conn: options.conn,
    host: options.host,
    slotDir: remoteDir,
    target: options.target,
    archivePath: options.nodeRuntimeArchive,
    offlineArchivePath: options.nodeRuntimeOfflineArchivePath,
    hostConnectTimeoutSeconds: options.nodeRuntimeHostConnectTimeoutSeconds,
    signal: options.signal,
    ...(options.recordedNodeRuntimeProbe
      ? { posixProbeCommand: recordedRemoteNodeRuntimeProbeCommand }
      : {})
  })
  if (
    await isRemoteInstallComplete(options.conn, MIOD_INSTALL_MODEL, remoteDir, options.host, {
      signal: options.signal
    })
  ) {
    return 'reused'
  }
  // Persist the token so a relaunch can prove ownership of an interrupted upload lock.
  const token = randomUUID()
  const owner = { fileName: MIOD_FENCE_OWNER_FILENAME, token }
  await rememberHeldMiodFence(token)
  let waited = false
  // No forget on failure: a lost reply may follow a committed create or steal, and the token is
  // the only proof a relaunch has. Unused entries age out of the store in 24h.
  await acquireInstallLock(options.conn, remoteDir, options.host, {
    signal: options.signal,
    owner,
    // SFTP uploads and chmod leave no host workload after this client exits.
    exitedOwner: exitedOwnLockProof(options, {
      baseDir: miodWindowsBaseDir(options.host, remoteDir),
      guardsStateMutation: false
    }),
    // SSH keeps its bounded wait: a slow live upload elsewhere never refreshes the lock's age.
    ...(options.localWslHost
      ? {
          probeExitedHolder: true,
          waitThroughStaleTakeover: true,
          onWait: (wait: InstallLockWait) => {
            waited = true
            options.onInstallLockWait?.(wait)
          }
        }
      : {})
  })
  if (waited) {
    options.onInstallLockWait?.(null)
  }

  let preserveInstallLock = false
  let holder: InstallLockHolder | null = null
  let conn: MiodHostTransport = options.conn
  let signal = options.signal
  let releaseGate: string | undefined
  let holderLost: AbortSignal | undefined
  let takenOver = false
  // WSL payloads never cross a network, and macOS/Windows hosts keep the plain upload.
  const mayReuse = mayReuseInstalledMiodSlot(options.host, options.localWslHost)
  try {
    const held = await holdInstallLock(options, remoteDir, owner)
    if (held) {
      ;({ holder, conn, signal, releaseGate, holderLost } = held)
    }
    // The listing only costs a round trip on hosts that may reuse; a host with no other slot answers empty.
    const prepared = mayReuse
      ? await execCommand(conn, listNewestOtherSlotStatement(remoteDir), {
          wrapCommand: options.host.commandDialect !== 'powershell',
          signal
        })
      : ''
    // A sibling may have completed deployment while this client waited for the lock.
    if (
      await isRemoteInstallComplete(conn, MIOD_INSTALL_MODEL, remoteDir, options.host, {
        signal
      })
    ) {
      return 'reused'
    }
    const upload = (localDir: string): Promise<void> =>
      uploadRemoteInstallDirectory(conn, localDir, remoteDir, options.host, { signal })
    const installedSlot = parseNewestOtherSlot(prepared)
    await (installedSlot
      ? uploadReusingInstalledSlot({
          conn,
          localDir: options.localMiodDir,
          slot: installedSlot,
          slotDir: joinRemotePath(
            options.host,
            remoteDirname(remoteDir, options.host),
            installedSlot.name
          ),
          stageDir: remoteDir,
          upload,
          signal
        })
      : upload(options.localMiodDir))
    if (options.host.os !== 'win32') {
      await execCommand(
        conn,
        executablePermissionsCommand(options.host, remoteDir, options.target),
        {
          wrapCommand: options.host.commandDialect !== 'powershell',
          signal
        }
      )
    }
    await writeRemoteInstallFile(
      conn,
      options.host,
      joinRemotePath(options.host, remoteDir, MIOD_INSTALL_MODEL.versionFilename),
      fullVersion,
      { signal }
    )
    await finalizeInstall(conn, remoteDir, options.host, { signal, releaseLock: false })
    return 'uploaded'
  } catch (error) {
    preserveInstallLock = isUnconfirmedSshCommandTermination(error)
    if (
      releaseGate !== undefined &&
      isSshCommandExitError(error) &&
      error.exitCode === INSTALL_LOCK_FENCE_EXIT_CODE
    ) {
      takenOver = true
      throw new MiodInstallTakenOverError(error)
    }
    // Transports replace an abort's reason with a generic cancel; name the real one, but keep a
    // more specific failure (such as the distro being terminated).
    if (
      holderLost?.aborted &&
      !options.signal?.aborted &&
      (error === holderLost.reason || (error instanceof Error && error.name === 'AbortError'))
    ) {
      throw new MiodInstallHolderLostError(error)
    }
    throw error
  } finally {
    try {
      if (takenOver) {
        // The lock is the successor's now; nothing of ours is left to remove.
        await forgetHeldMiodFence(token)
      } else if (!preserveInstallLock) {
        // The gate waits on the holder's lock too, so release the holder first.
        holder?.release()
        // Retain ownership proof if interrupted cleanup cannot confirm lock removal.
        // Token-checked: a cleanup that runs after a takeover leaves the successor's lock alone.
        if (await abandonInstall(options.conn, remoteDir, options.host, owner, releaseGate)) {
          await forgetHeldMiodFence(token)
        }
      }
    } finally {
      // A lock left behind is reclaimable once its last fenced command ends.
      holder?.release()
    }
  }
}

/** A fenced install command found another Mio window now owns the install lock. */
export class MiodInstallTakenOverError extends Error {
  constructor(cause: unknown) {
    super(
      'Another Mio window took over installing the Mio server in this distro, so this window stopped its own install. Try connecting again.',
      { cause }
    )
    this.name = 'MiodInstallTakenOverError'
  }
}

/** The guest process holding this install's lock exited mid-install. */
export class MiodInstallHolderLostError extends Error {
  constructor(cause: unknown) {
    super(
      'Mio lost track of its own install in this distro, so it stopped. Try connecting again.',
      { cause }
    )
    this.name = 'MiodInstallHolderLostError'
  }
}

/** WSL: back the lock with a guest kernel lock so a contender can prove this install gone, and
 * fence every install command on it. Null keeps today's unbacked lock. */
async function holdInstallLock(
  options: {
    conn: MiodHostTransport
    host: RemoteHostPlatform
    localWslHost?: boolean
    signal?: AbortSignal
  },
  remoteDir: string,
  owner: { fileName: string; token: string }
): Promise<{
  holder: InstallLockHolder | null
  conn: MiodHostTransport
  signal: AbortSignal | undefined
  releaseGate: string
  holderLost?: AbortSignal
} | null> {
  const withFence = options.conn.withCommandFence
  if (!options.localWslHost || !withFence || options.host.os === 'win32') {
    return null
  }
  const lockDir = joinRemotePath(options.host, remoteDir, RELAY_INSTALL_LOCK_NAME)
  const started = await startInstallLockHolder(options.conn, lockDir, owner, options.signal)
  const fenced = {
    conn: withFence.call(options.conn, installLockFenceStatement(lockDir, owner)),
    releaseGate: installLockReleaseGate(lockDir, owner)
  }
  const { holder } = started
  if (!holder) {
    // No confirmed holder: the lock keeps the age rules, and the fence still catches a takeover.
    return started.fenceable ? { ...fenced, holder: null, signal: options.signal } : null
  }
  // A holder lost mid-install ends this install: its lock is now reclaimable.
  const lost = new AbortController()
  void holder.lost.then(() => lost.abort(new Error('The install lock holder exited.')))
  return {
    ...fenced,
    holder,
    holderLost: lost.signal,
    signal: options.signal ? AbortSignal.any([options.signal, lost.signal]) : lost.signal
  }
}

export function executablePermissionsCommand(
  host: RemoteHostPlatform,
  directory: string,
  target: NodeRuntimeTarget
): string {
  const required = miodArtifactFilenames(target, [])
    .filter(isMiodExecutableArtifact)
    .map((artifact) => joinRemotePath(host, directory, ...artifact.split('/')))
  const browsers = new Set(
    (['glibc', 'musl'] as const).map((libc) =>
      quotePosixShell(
        joinRemotePath(host, directory, miodAgentBrowserNativeName(host.os, host.arch, libc))
      )
    )
  )
  // Restore executable modes lost by SFTP; absent optional browser binaries remain supported.
  return (
    `chmod 755 ${required.map(quotePosixShell).join(' ')} && ` +
    `for executable in ${[...browsers].join(' ')}; do ` +
    'if [ -f "$executable" ]; then chmod 755 "$executable" || exit $?; fi; done'
  )
}
