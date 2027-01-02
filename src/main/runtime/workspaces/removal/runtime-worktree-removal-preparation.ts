import {
  removeWorktreeLinkedPaths,
  restoreWorktreeLinkedPaths
} from '../../../ipc/worktrees/linked-paths/worktree-symlinks'
import { worktreeRemovalLifetime } from '../../../workspaces/removal/worktree-removal-lifetime'
import {
  readCheckoutMarkerState,
  type AcceptedCheckoutGuard
} from '../../../workspaces/removal/worktree-removal-gitdir-identity'
import type { GitWorktreeInfo } from '../../../../shared/worktree/types'
import type { LocalProjectWorktreeGitOptions } from '../../../workspaces/execution-host/project-runtime-git-options'

type RemovalWatcher = { finish: (removed: boolean) => Promise<void> }

export async function prepareWorktreeRemoval(
  args: {
    acquireWatcherRemoval: (path: string) => Promise<RemovalWatcher>
    stopPtys: () => Promise<void>
    beforeCheckoutDelete?: (worktree: GitWorktreeInfo) => Promise<void>
    localOptions: LocalProjectWorktreeGitOptions
  },
  refreshed: GitWorktreeInfo,
  canonicalPath: string,
  checkoutGuard: AcceptedCheckoutGuard,
  linkedPaths: readonly string[]
): Promise<RemovalWatcher> {
  const { localOptions } = args
  const watcher = await args.acquireWatcherRemoval(canonicalPath)
  let removedLinks: Awaited<ReturnType<typeof removeWorktreeLinkedPaths>> = []
  const gate = {
    finish: async (removed: boolean) => {
      const links = removedLinks
      removedLinks = []
      try {
        if (
          !removed &&
          links.length &&
          checkoutGuard.gitdir &&
          !worktreeRemovalLifetime.signal.aborted
        ) {
          const marker = await readCheckoutMarkerState(canonicalPath, localOptions).catch(
            () => null
          )
          if (marker?.kind === 'file' && marker.identity === checkoutGuard.gitdir) {
            await restoreWorktreeLinkedPaths(links)
          }
        }
      } finally {
        await watcher.finish(removed)
      }
    }
  }
  let accepted = false
  try {
    await args.stopPtys()
    await checkoutGuard.verify()
    await args.beforeCheckoutDelete?.(refreshed)
    if (linkedPaths.length > 0) {
      removedLinks = await removeWorktreeLinkedPaths(canonicalPath, linkedPaths)
    }
    accepted = true
  } finally {
    if (!accepted) {
      await gate.finish(false)
    }
  }
  return gate
}
