import { getExplicitWorktreeIdSelector } from '../../../workspaces/catalog/runtime-worktree-selection'
import { splitWorktreeId } from '../../../../../shared/worktree/id'
import { getLocalWorktreeCatalogVersion } from '../../../../workspaces/catalog/local-worktree-scan-generation'
import { defineMethod, type RpcContext } from '../../core'
import { BoundedMap } from '../../../../../shared/collections/bounded-map'
import type { RemoveWorktreeResult } from '../../../../../shared/worktree/create-types'
import { readCallerStoreInstallationId } from '../../../hosts/platform-probe/host-descriptor'
import { getCanonicalUserDataPath } from '../../../../persistence/loading-store/user-data-path'
import { resolveWorktreeCatalogSnapshot } from '../../workspace-client-views/worktree-catalog-snapshot'
import { coarsenWorktreePsActivity } from '../../workspace-client-views/worktree-ps-coarse-activity'
import { markWorktreePsOtherClientRows } from '../../workspace-client-views/worktree-ps-other-client-marks'
import { supportsWorktreeVisibilitySourceDefaults } from '../../workspace-client-views/worktree-visibility-client-capability'
import {
  projectWorktreeListRemovals,
  projectWorktreePsRemovals
} from '../../workspace-client-views/worktree-removal-marker-projection'
import { snapshotPendingWorktreeRemovals } from '../../../../workspaces/removal/worktree-removal-listing'
import {
  WorktreeDetectedListParams,
  WorktreeListParams,
  WorktreePsParams
} from '../../../../../shared/rpc-contract/workspaces/worktree-params'

// Keep the exact branch outcome for a lost reply. A fresh listing alone cannot reconstruct it.
type RemovalReceipt = { worktreeId: string; hostId: string; result: RemoveWorktreeResult }
type PendingReceipt = Promise<RemovalReceipt | undefined>
const removalReceipts = new WeakMap<
  RpcContext['runtime'],
  BoundedMap<string, RemovalReceipt | PendingReceipt>
>()

function receiptKey(context: RpcContext, id: string): string {
  return JSON.stringify([context.pairedDeviceId, id])
}

export async function worktreeRemovalReply(
  context: RpcContext,
  worktree: string | { selector: string; receiptId?: string },
  hostId: string | undefined,
  removal: Promise<RemoveWorktreeResult>
) {
  const selector = typeof worktree === 'string' ? worktree : worktree.selector
  // Parse id: selectors for repo stamping; resolving again scans and rejects ids shared by hosts. Leave other selectors unstamped.
  const explicitWorktreeId = getExplicitWorktreeIdSelector(selector)
  const repoId = explicitWorktreeId ? splitWorktreeId(explicitWorktreeId)?.repoId : undefined
  const reply = removal.then((result) => {
    return {
      removed: result.removing !== true,
      ...result,
      ...(repoId ? { catalogVersion: getLocalWorktreeCatalogVersion(repoId) } : {})
    }
  })
  if (typeof worktree !== 'string' && worktree.receiptId && explicitWorktreeId && hostId) {
    let receipts = removalReceipts.get(context.runtime)
    if (!receipts) {
      receipts = new BoundedMap({
        maxEntries: 128,
        maxBytes: 4 * 1024 * 1024,
        sizeOf: (item) =>
          item instanceof Promise
            ? 256
            : 256 +
              item.worktreeId.length * 2 +
              (item.result.warning?.length ?? 0) * 2 +
              1024 * (item.result.nestedPreservedBranches?.length ?? 0)
      })
      removalReceipts.set(context.runtime, receipts)
    }
    const key = receiptKey(context, worktree.receiptId)
    // Git may unlist a checkout before the branch decision is made. Let recovery join that deletion.
    const pending = reply.then(
      (result) => (result.removed ? { worktreeId: explicitWorktreeId, hostId, result } : undefined),
      () => undefined
    )
    receipts.set(key, pending)
    const receipt = await pending
    if (receipts.peek(key) === pending) {
      receipts.delete(key)
      if (receipt) {
        receipts.set(key, receipt)
      }
    }
  }
  return reply
}

export const WORKTREE_CATALOG_METHODS = [
  defineMethod({
    name: 'worktree.ps',
    permission: 'workspace',
    params: WorktreePsParams,
    handler: async (params, context) => {
      const pendingAtScan = snapshotPendingWorktreeRemovals()
      const result = markWorktreePsOtherClientRows(
        projectWorktreePsRemovals(
          await context.runtime.getWorktreePs(
            params.limit,
            supportsWorktreeVisibilitySourceDefaults(
              context,
              params.supportsWorktreeVisibilitySourceDefaults
            ),
            params.includeAgentWait === true
          ),
          context,
          pendingAtScan
        ),
        context
      )
      // Why: legacy callers keep exact activity; only snapshot pollers are coarsened.
      if (params.afterSnapshotId === undefined && params.acceptRowDelta !== true) {
        // A reader of several hosts joins their cross-machine parents by it (`worktree ps --since`).
        // The id only decorates rows; a host that can't read it still lists them.
        const installationId = await Promise.resolve()
          .then(() =>
            readCallerStoreInstallationId(
              context.runtime.getRuntimeId(),
              getCanonicalUserDataPath()
            )
          )
          .catch(() => undefined)
        return installationId ? { ...result, installationId } : result
      }
      // Why: pollers get activity at poll-friendly granularity so the id survives terminal output.
      return resolveWorktreeCatalogSnapshot(coarsenWorktreePsActivity(result), params)
    }
  }),
  defineMethod({
    name: 'worktree.list',
    permission: 'workspace',
    params: WorktreeListParams,
    handler: async (params, context) => {
      const pendingAtScan = snapshotPendingWorktreeRemovals()
      return projectWorktreeListRemovals(
        await context.runtime.listManagedWorktrees(
          params.repo,
          params.limit,
          supportsWorktreeVisibilitySourceDefaults(context)
        ),
        context,
        pendingAtScan
      )
    }
  }),
  defineMethod({
    name: 'worktree.listRetiredNames',
    permission: 'workspace',
    params: WorktreeDetectedListParams,
    handler: async (params, { runtime }) => runtime.listRetiredWorktreeNames(params.repo)
  }),
  defineMethod({
    name: 'worktree.detectedList',
    permission: 'workspace',
    params: WorktreeDetectedListParams,
    handler: async (params, context) => {
      const removalReceipt = params.removalReceiptId
        ? await removalReceipts
            .get(context.runtime)
            ?.get(receiptKey(context, params.removalReceiptId))
        : undefined
      const pendingAtScan = snapshotPendingWorktreeRemovals()
      const result = projectWorktreeListRemovals(
        await context.runtime.listDetectedManagedWorktrees(
          params.repo,
          undefined,
          supportsWorktreeVisibilitySourceDefaults(context)
        ),
        context,
        pendingAtScan
      )
      return removalReceipt ? { ...result, removalReceipt } : result
    }
  })
]
