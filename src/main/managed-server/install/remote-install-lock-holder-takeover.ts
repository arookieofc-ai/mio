import type { RemoteInstallTransport } from './remote-install-transport'
import { execHostCommand } from '../../ssh/remote-exec/remote-host-exec'
import { isUnconfirmedSshCommandTermination } from '../../ssh/remote-exec/remote-exec-command'
import type { RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import {
  tryStealInstallLockCommand,
  type InstallLockOwnerFile
} from './remote-install-lock-commands'
import {
  installLockHolderExitedProbeCommand,
  installLockOwnedByCommand,
  parseInstallLockHolderExit,
  type InstallLockHolderExit
} from './remote-install-lock-holder-commands'
import { removeOwnedInstallLockCommand } from './remote-install-lock-owner-commands'

/** A contender's view of a flock-backed lock across probes; one per acquire attempt.
 * `stealUnanswered`: a steal failed without an answer, so it may have committed. */
export type HolderTakeoverState = { gone: InstallLockHolderExit | null; stealUnanswered?: boolean }

async function releaseOwnedLock(
  conn: RemoteInstallTransport,
  host: RemoteHostPlatform,
  lockDir: string,
  owner: InstallLockOwnerFile
): Promise<void> {
  await execHostCommand(conn, host, removeOwnedInstallLockCommand(host, lockDir, owner)).catch(
    (error) => {
      if (isUnconfirmedSshCommandTermination(error)) {
        throw error
      }
    }
  )
}

async function answered(
  work: Promise<string>,
  fallback: string,
  onError?: () => void
): Promise<string> {
  try {
    return await work
  } catch (error) {
    if (isUnconfirmedSshCommandTermination(error)) {
      throw error
    }
    onError?.()
    return fallback
  }
}

/** Steal output once the same lock generation read gone on two probes, else null. The steal
 * itself rechecks under its mutex with the holder file exclusively locked. */
export async function tryTakeOverExitedHolder(
  conn: RemoteInstallTransport,
  host: RemoteHostPlatform,
  lockDir: string,
  owner: InstallLockOwnerFile,
  state: HolderTakeoverState,
  staleAfterSeconds: number,
  signal?: AbortSignal
): Promise<string | null> {
  // A steal whose answer was lost may have made this owner the lock's: then the lock is ours.
  if (state.stealUnanswered) {
    const owned = (
      await answered(
        execHostCommand(conn, host, installLockOwnedByCommand(lockDir, owner), { signal }),
        ''
      )
    ).trim()
    if (owned === 'OWNED') {
      state.stealUnanswered = false
      state.gone = null
      return 'HOLDER_EXITED_OK'
    }
    if (owned === 'NOT_OWNED') {
      state.stealUnanswered = false
    }
  }
  if (state.stealUnanswered && signal?.aborted) {
    await releaseOwnedLock(conn, host, lockDir, owner)
    signal.throwIfAborted()
  }
  const seen = parseInstallLockHolderExit(
    await answered(
      execHostCommand(conn, host, installLockHolderExitedProbeCommand(lockDir, owner.fileName), {
        signal
      }),
      ''
    )
  )
  const confirmed =
    seen !== null && state.gone?.dirKey === seen.dirKey && state.gone.token === seen.token
  state.gone = seen
  if (!confirmed) {
    return null
  }
  signal?.throwIfAborted()
  let steal: string
  try {
    steal = await execHostCommand(
      conn,
      host,
      tryStealInstallLockCommand(host, lockDir, staleAfterSeconds, owner, undefined, seen)
    )
  } catch (error) {
    if (isUnconfirmedSshCommandTermination(error)) {
      throw error
    }
    state.stealUnanswered = true
    if (signal?.aborted) {
      await releaseOwnedLock(conn, host, lockDir, owner)
      signal.throwIfAborted()
    }
    return null
  }
  if (steal.trim().endsWith('OK')) {
    state.gone = null
    return steal
  }
  signal?.throwIfAborted()
  return null
}
