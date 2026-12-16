import type { WorktreeMetaBatchUpdate } from './worktree-meta-update-options'
import type { WorktreeSlice } from '../worktree-slice-contract'
import { runtimeTargetForWorktreeOwner } from '../listing/worktree-owner-target'
import type { WorktreeSliceGet, WorktreeSliceSet } from '../listing/worktree-slice-types'
import { prepareWorktreeMetaUpdate } from './worktree-meta-update-application'
import { getRepoIdFromWorktreeId } from '../../../../../../shared/worktree/id'
import {
  applyWorktreeCatalogMetaBatch,
  findKnownWorktreeById,
  getFolderWorkspaceMetaUpdates
} from '../listing/detected-worktree-meta'
import { persistWorktreeMeta } from './worktree-meta-persist'
import { withPendingSidebarRowWrites } from '@/components/sidebar/sidebar-feed/sidebar-pending-layer'
import { isRuntimeSelectorNotFoundError } from '../listing/runtime-worktree-rpc-errors'
import { parseWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { getIndexedWorktreeById, getIndexedWorktreesById } from '../listing/worktree-catalog-index'
import {
  selectDetectedWorktreesByRepo,
  selectWorktreesByRepo
} from '../../../workspaces/catalog/workspace-record-fields'

function getKnownOwnerHostIds(
  state: ReturnType<WorktreeSliceGet>,
  worktreeId: string
): ExecutionHostId[] {
  const hostIds = new Set<ExecutionHostId>()
  for (const worktree of getIndexedWorktreesById(selectWorktreesByRepo(state), worktreeId)) {
    const hostId = parseExecutionHostId(worktree.hostId)?.id
    if (hostId) {
      hostIds.add(hostId)
    }
  }
  return [...hostIds]
}

export function createUpdateWorktreesMeta(
  set: WorktreeSliceSet,
  get: WorktreeSliceGet
): WorktreeSlice['updateWorktreesMeta'] {
  const update: WorktreeSlice['updateWorktreesMeta'] = async (updates) => {
    if (updates.length === 0) {
      return
    }

    const gitWorktreeUpdates: WorktreeMetaBatchUpdate[] = []
    const folderWorkspaceUpdates: {
      folderWorkspaceId: string
      updates: ReturnType<typeof getFolderWorkspaceMetaUpdates>
    }[] = []
    for (const entry of updates) {
      const scope = parseWorkspaceKey(entry.worktreeId)
      if (scope?.type === 'folder') {
        const folderUpdates = getFolderWorkspaceMetaUpdates(entry.updates)
        if (Object.keys(folderUpdates).length > 0) {
          folderWorkspaceUpdates.push({
            folderWorkspaceId: scope.folderWorkspaceId,
            updates: folderUpdates
          })
        }
      } else {
        gitWorktreeUpdates.push(entry)
      }
    }

    set((s) => {
      const changes = gitWorktreeUpdates.map(prepareWorktreeMetaUpdate)
      const visible = selectWorktreesByRepo(s)
      const detected = selectDetectedWorktreesByRepo(s)
      const { nextWorktrees, nextDetectedWorktrees } = applyWorktreeCatalogMetaBatch(
        visible,
        detected,
        changes
      )
      return nextWorktrees === visible && nextDetectedWorktrees === detected
        ? s
        : {
            ...(nextWorktrees !== visible
              ? { worktreesByRepo: nextWorktrees, sortEpoch: s.sortEpoch + 1 }
              : {}),
            ...(nextDetectedWorktrees !== detected
              ? { detectedWorktreesByRepo: nextDetectedWorktrees }
              : {})
          }
    })

    await Promise.all([
      ...folderWorkspaceUpdates.map(({ folderWorkspaceId, updates }) =>
        get().updateFolderWorkspace(folderWorkspaceId, updates)
      ),
      ...gitWorktreeUpdates.map(async ({ worktreeId, updates, executionHostId }) => {
        try {
          const state = get()
          const catalog = selectWorktreesByRepo(state)
          const persistForHost = (hostId: ExecutionHostId): Promise<void> => {
            const first = getIndexedWorktreeById(catalog, worktreeId)
            const worktree =
              first?.hostId === hostId
                ? first
                : getIndexedWorktreesById(catalog, worktreeId).find(
                    (candidate) => candidate.hostId === hostId
                  )
            return persistWorktreeMeta(
              runtimeTargetForWorktreeOwner(state, worktreeId, hostId),
              worktreeId,
              updates,
              hostId,
              worktree?.identity?.key
            )
          }
          if (executionHostId) {
            await persistForHost(executionHostId)
            return
          }
          const ownerHostIds = getKnownOwnerHostIds(state, worktreeId)
          await (ownerHostIds.length === 0
            ? persistWorktreeMeta(
                runtimeTargetForWorktreeOwner(state, worktreeId),
                worktreeId,
                updates
              )
            : Promise.all(ownerHostIds.map(persistForHost)))
        } catch (err) {
          if (isRuntimeSelectorNotFoundError(err)) {
            void get().fetchWorktrees(getRepoIdFromWorktreeId(worktreeId))
            return
          }
          console.error('Failed to update worktree meta:', err)
          void get().fetchWorktrees(getRepoIdFromWorktreeId(worktreeId))
        }
      })
    ])
  }
  return (updates) =>
    withPendingSidebarRowWrites(
      () =>
        updates.map((entry) => ({
          ...entry,
          executionHostId:
            entry.executionHostId ?? findKnownWorktreeById(get(), entry.worktreeId)?.hostId
        })),
      () => update(updates)
    )
}
