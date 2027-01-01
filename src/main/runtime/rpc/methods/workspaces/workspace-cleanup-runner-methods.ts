import {
  WorkspaceCleanupCodexHistoryDiskUsageParams,
  WorkspaceCleanupPreviewParams,
  WorkspaceCleanupReleaseCodexHistoryDiskUsageParams,
  WorkspaceCleanupReportUnsavedEditorsParams,
  WorkspaceCleanupRunNowParams
} from '../../../../../shared/rpc-contract/workspace-cleanup/workspace-cleanup-runner-params'
import { ensureWorkspaceCleanupRunner } from '../../../../workspaces/cleanup/workspace-cleanup-runner-registry'
import { reportClientUnsavedEditors } from '../../../../workspaces/cleanup/workspace-cleanup-client-unsaved-editors'
import {
  getCodexHistoryDiskUsage,
  releaseCodexHistoryDiskUsage
} from '../../../../codex/history/disk-usage/codex-history-disk-usage'
import { workspaceMethod } from '../method-by-permission'
import type { RpcContext } from '../../core'

// Ids come from clients, so one socket can't release another's read.
function codexHistoryConsumer(connectionId: string | undefined, consumerId: string): string {
  return connectionId ? JSON.stringify([connectionId, consumerId]) : consumerId
}

/** A window that reloads, crashes or disconnects never sends its release; its connection does. */
async function readCodexHistoryDiskUsage(
  consumerId: string | undefined,
  { runtime, connectionId, signal }: RpcContext
): ReturnType<typeof getCodexHistoryDiskUsage> {
  const settings = runtime.requireStore().getSettings()
  if (!consumerId) {
    return getCodexHistoryDiskUsage(settings)
  }
  const consumer = codexHistoryConsumer(connectionId, consumerId)
  let waiting = true
  const release = (): void => {
    if (waiting) {
      releaseCodexHistoryDiskUsage(consumer)
    }
  }
  const usage = getCodexHistoryDiskUsage(settings, consumer)
  const registration = runtime.registerOwnedSubscriptionCleanup(
    `codex-history-disk-usage:${consumer}`,
    release,
    connectionId
  )
  signal?.addEventListener('abort', release, { once: true })
  if (signal?.aborted) {
    release()
  }
  try {
    return await usage
  } finally {
    waiting = false
    signal?.removeEventListener('abort', release)
    registration.releaseIfCurrent()
  }
}

/** The cleanup runner of the host that owns the repos; clients merge hosts themselves. */
export const WORKSPACE_CLEANUP_RUNNER_METHODS = [
  workspaceMethod(
    'workspaceCleanup.preview',
    WorkspaceCleanupPreviewParams,
    async (params, { runtime }) =>
      (await ensureWorkspaceCleanupRunner(runtime)).preview(params.rules)
  ),
  workspaceMethod(
    'workspaceCleanup.runNow',
    WorkspaceCleanupRunNowParams,
    async (params, { runtime }) =>
      (await ensureWorkspaceCleanupRunner(runtime)).runNow(params.trigger ?? 'run-now')
  ),
  workspaceMethod('workspaceCleanup.report', null, async (_params, { runtime }) =>
    (await ensureWorkspaceCleanupRunner(runtime)).report()
  ),
  workspaceMethod(
    'workspaceCleanup.codexHistoryDiskUsage',
    WorkspaceCleanupCodexHistoryDiskUsageParams,
    (params, ctx) => readCodexHistoryDiskUsage(params.consumerId, ctx)
  ),
  workspaceMethod(
    'workspaceCleanup.releaseCodexHistoryDiskUsage',
    WorkspaceCleanupReleaseCodexHistoryDiskUsageParams,
    (params, { connectionId }) => {
      releaseCodexHistoryDiskUsage(codexHistoryConsumer(connectionId, params.consumerId))
      return { released: true }
    }
  ),
  workspaceMethod(
    'workspaceCleanup.reportUnsavedEditors',
    WorkspaceCleanupReportUnsavedEditorsParams,
    (params, { runtime, connectionId, signal }) => {
      // Socket-scoped: without a live connection nothing would clear the report.
      if (!connectionId || signal?.aborted) {
        return { recorded: false }
      }
      reportClientUnsavedEditors(runtime, connectionId, params.reporterId ?? '', params.worktreeIds)
      return { recorded: true }
    }
  )
]
