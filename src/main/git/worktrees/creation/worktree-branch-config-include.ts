import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import {
  getErrorCode,
  gitExecOptions,
  type GitWorktreeExecOptions
} from '../worktree-operation-options'

const BRANCH_CONFIG_PROBE_TIMEOUT_MS = 5_000

/** A detached checkout cannot stand in for a branch that may load different Git config. */
export async function hasBranchConditionalConfigInclude(
  worktreePath: string,
  options: GitWorktreeExecOptions
): Promise<boolean> {
  try {
    await gitExecFileAsync(
      ['config', '--includes', '--name-only', '--get-regexp', '^includeif\\.onbranch:.*\\.path$'],
      { ...gitExecOptions(worktreePath, options), timeout: BRANCH_CONFIG_PROBE_TIMEOUT_MS }
    )
    return true
  } catch (error) {
    options.signal?.throwIfAborted()
    // Git exits 1 when no key matches; other failures are not evidence either way.
    if (getErrorCode(error) !== '1') {
      throw error
    }
    return false
  }
}
