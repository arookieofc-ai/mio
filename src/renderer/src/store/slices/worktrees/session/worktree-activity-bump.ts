import type { WorktreeSlice } from '../worktree-slice-contract'
import type { FolderWorkspace } from '../../../../../../shared/folder-workspaces/folder-workspace-types'
import { tryRuntimeTargetForWorktreeOwner } from '../listing/worktree-owner-target'
import type { WorktreeSliceGet, WorktreeSliceSet } from '../listing/worktree-slice-types'
import { parseWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import { MIO_SIDEBAR_INPUTS_IS_MAIN } from '../../../../../../shared/sidebar-list/feed/sidebar-inputs-switch'
import { prepareWorktreeMetaUpdate } from '../metadata/worktree-meta-update-application'
import { getRepoIdFromWorktreeId } from '../../../../../../shared/worktree/id'
import {
  applyWorktreeCatalogMetaBatch,
  findKnownWorktreeById
} from '../listing/detected-worktree-meta'
import { getFolderWorkspaceActivityPersistence } from './folder-workspace-activity'
import { warnAmbiguousOwnerOnce } from '@/lib/workspace/ownership/ambiguous-owner-warning'
import { persistWorktreeMeta } from '../metadata/worktree-meta-persist'
import { isRuntimeSelectorNotFoundError } from '../listing/runtime-worktree-rpc-errors'
import { recordWorkspaceActivityBump } from '../../../workspaces/catalog/workspace-activity-revision'
import {
  selectDetectedWorktreesByRepo,
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '../../../workspaces/catalog/workspace-record-fields'

export function createBumpWorktreeActivity(
  set: WorktreeSliceSet,
  get: WorktreeSliceGet
): WorktreeSlice['bumpWorktreeActivity'] {
  return (worktreeId) => {
    // Switch point: the owning host writes Recent stamps; terminal start and exit are not events.
    if (MIO_SIDEBAR_INPUTS_IS_MAIN) {
      return
    }
    const now = Date.now()
    const workspaceScope = parseWorkspaceKey(worktreeId)
    if (workspaceScope?.type === 'folder') {
      // FolderWorkspace owns folder metadata; worktreeMeta folder keys are write-only to folder listings (#10251).
      const folderWorkspaceId = workspaceScope.folderWorkspaceId
      let shouldPersist = false
      set((s) => {
        const folders = selectFolderWorkspaces(s)
        let folderWorkspaces: FolderWorkspace[] | undefined
        for (let index = 0; index < folders.length; index++) {
          const workspace = folders[index]
          if (workspace.id !== folderWorkspaceId) {
            continue
          }
          shouldPersist = true
          if (workspace.lastActivityAt === now) {
            continue
          }
          folderWorkspaces ??= folders.slice()
          folderWorkspaces[index] = { ...workspace, lastActivityAt: now }
        }
        if (!folderWorkspaces) {
          return s
        }
        const isActive = s.activeWorktreeId === worktreeId
        recordWorkspaceActivityBump(folders, folderWorkspaces)
        return {
          folderWorkspaces,
          // Why: active-workspace PTY events are click side-effects, so they must not reorder it.
          ...(isActive ? {} : { sortEpoch: s.sortEpoch + 1 })
        }
      })
      if (shouldPersist) {
        getFolderWorkspaceActivityPersistence(get).record(folderWorkspaceId, now)
      }
      return
    }
    let shouldPersist = false
    set((s) => {
      const worktree = findKnownWorktreeById(s, worktreeId)
      if (!worktree) {
        return s
      }
      shouldPersist = true
      // Active-worktree PTY side effects must not reorder selection; persist activity for the next background sort (PR #209).
      const isActive = s.activeWorktreeId === worktreeId
      const changes = [prepareWorktreeMetaUpdate({ worktreeId, updates: { lastActivityAt: now } })]
      const worktrees = selectWorktreesByRepo(s)
      const detected = selectDetectedWorktreesByRepo(s)
      const { nextWorktrees, nextDetectedWorktrees } = applyWorktreeCatalogMetaBatch(
        worktrees,
        detected,
        changes
      )
      if (nextWorktrees === worktrees && nextDetectedWorktrees === detected) {
        return s
      }
      recordWorkspaceActivityBump(worktrees, nextWorktrees)
      recordWorkspaceActivityBump(detected, nextDetectedWorktrees)
      return {
        ...(nextWorktrees !== worktrees
          ? {
              worktreesByRepo: nextWorktrees,
              ...(isActive ? {} : { sortEpoch: s.sortEpoch + 1 })
            }
          : {}),
        ...(nextDetectedWorktrees !== detected
          ? { detectedWorktreesByRepo: nextDetectedWorktrees }
          : {})
      }
    })

    if (!shouldPersist) {
      return
    }

    const ownerTarget = tryRuntimeTargetForWorktreeOwner(get(), worktreeId)
    if (!ownerTarget) {
      warnAmbiguousOwnerOnce(worktreeId, 'persist worktree activity timestamp')
      return
    }
    void persistWorktreeMeta(ownerTarget, worktreeId, {
      lastActivityAt: now
    }).catch((err) => {
      if (isRuntimeSelectorNotFoundError(err)) {
        return
      }
      console.error('Failed to persist worktree activity timestamp:', err)
      void get().fetchWorktrees(getRepoIdFromWorktreeId(worktreeId))
    })
  }
}
