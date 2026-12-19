import type {
  GitExecOptionsForWorktree,
  GitWorktreeExecOptions
} from '../worktree-operation-options'
import { gitExecOptions } from '../worktree-operation-options'

export function gitCleanupOptions(
  cwd: string,
  options: GitWorktreeExecOptions
): GitExecOptionsForWorktree {
  // Cancellation must not strand a partial move; cleanup has its own bound.
  return gitExecOptions(cwd, { ...options, signal: undefined })
}
