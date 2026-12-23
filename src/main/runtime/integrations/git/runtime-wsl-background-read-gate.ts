import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import {
  assertWslUncPathRunning,
  guardWslUncPathAccess
} from '../../../wsl/filesystem/wsl-unc-access-gate'

/**
 * Paired phone, web and CLI clients poll Git followers no user is looking at; a stopped distro
 * refuses them (E9), as the desktop IPC twin does. The refusal reaches every client version as a
 * plain `runtime_error` carrying its message.
 */
export async function assertRuntimeReadWslDistroRunning(
  target: { worktree: { path: string }; executionHostId: ExecutionHostId },
  wslDistro?: string | null
): Promise<void> {
  if (target.executionHostId !== LOCAL_EXECUTION_HOST_ID) {
    return
  }
  await assertWslUncPathRunning(target.worktree.path, wslDistro)
}

/**
 * Runs one local read through the WSL gate: passive reads refuse a stopped distro, while a user
 * act (open, Refresh, Retry) may start exactly its distro and clears the stopped hold on settle.
 * Non-local hosts run ungated, as their own runtime gates its own distros.
 */
export async function runRuntimeReadWslDistro<T>(
  target: { worktree: { path: string }; executionHostId: ExecutionHostId },
  wakeWslDistro: boolean,
  wslDistro: string | null | undefined,
  read: () => Promise<T>
): Promise<T> {
  if (target.executionHostId !== LOCAL_EXECUTION_HOST_ID) {
    return read()
  }
  return guardWslUncPathAccess(target.worktree.path, read, {
    wake: wakeWslDistro,
    wslDistro
  })
}
