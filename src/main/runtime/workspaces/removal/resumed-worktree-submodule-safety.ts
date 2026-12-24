import type { GitWorktreeExecOptions } from '../../../git/worktrees/worktree-operation-options'
import { assertLinkedWorktreeSubmoduleStorePreserved } from '../../../git/worktrees/removal/prunable-worktree-registration-removal'
import { assertWorktreeCleanForRemoval } from '../../../git/worktrees/removal/worktree-removal-preflight'
import { captureAcceptedCheckoutGuard } from '../../../workspaces/removal/worktree-removal-gitdir-identity'

/** Only an explicit submodule confirmation on a forced removal may discard submodule work. */
export type SubmoduleRemovalWaiver = { force: boolean; discardSubmoduleWork?: boolean }

function discardsSubmoduleWork(waiver: SubmoduleRemovalWaiver): boolean {
  return waiver.force && waiver.discardSubmoduleWork === true
}

/** Recheck immediately before a removal whose teardown may have created submodule work. */
export async function assertResumedSubmodulesSafe(
  repoPath: string,
  worktreePath: string,
  waiver: SubmoduleRemovalWaiver,
  options: GitWorktreeExecOptions
): Promise<void> {
  if (discardsSubmoduleWork(waiver)) {
    return
  }
  const { markerOptions } = await captureAcceptedCheckoutGuard(worktreePath, options)
  if (markerOptions.forbidAnyMarker) {
    // Git can drop a missing checkout's submodule repositories even without --force.
    await assertLinkedWorktreeSubmoduleStorePreserved(repoPath, worktreePath, waiver, options)
  } else if (waiver.force) {
    await assertWorktreeCleanForRemoval(worktreePath, true, options)
  }
}
