import { randomUUID } from 'node:crypto'
import { WorkspaceCleanupScanParams } from '../../../../../shared/rpc-contract/workspace-cleanup/workspace-cleanup-scan-params'
import { scanWorkspaceCleanup } from '../../../../ipc/workspace-cleanup/workspace-cleanup-scan'
import { hasTargetedWorkspaceCleanupScan } from '../../../../ipc/workspace-cleanup/workspace-cleanup-scan-targets'
import { backfillWorkspaceCleanupPRCache } from '../../../../ipc/workspace-cleanup/workspace-cleanup-pr-backfill'
import { readWorkspaceCleanupScanSnapshot } from '../../../../workspaces/cleanup/workspace-cleanup-scan-snapshot'
import { persistWorkspaceCleanupScanReply } from '../../../../workspaces/cleanup/workspace-cleanup-scan-reply'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'
import { defineMethod, defineStreamingMethod } from '../../core'

/** The same scan desktop IPC runs, over the repos this host owns; clients merge hosts themselves. */
export const WORKSPACE_CLEANUP_SCAN_METHOD = defineMethod({
  name: 'workspaceCleanup.scan',
  permission: 'workspace',
  params: WorkspaceCleanupScanParams,
  handler: async (params, { runtime, signal }) => {
    // Hidden rows aren't polled by the sidebar; refresh stale linked PRs first, bounded.
    await backfillWorkspaceCleanupPRCache({
      store: runtime.requireStore(),
      runtime,
      worktreeIds: params.worktreeIds,
      signal
    })
    return scanWorkspaceCleanup(runtime.requireStore(), params, {
      signal,
      getOrchestrationDb: () => runtime.getExistingOrchestrationDb()
    })
  }
})

/** Streams scan progress ticks and final result; closing the stream aborts host work. */
export const WORKSPACE_CLEANUP_SCAN_STREAM_METHOD = defineStreamingMethod({
  name: 'workspaceCleanup.scanStream',
  permission: 'workspace',
  params: WorkspaceCleanupScanParams,
  handler: async (params, ctx, emit) => {
    const store = ctx.runtime.requireStore()
    const scanArgs = { ...params, scanId: params.scanId ?? randomUUID() }
    const controller = new AbortController()
    const frame = ctx.requestId ? `:${ctx.requestId}` : ''
    const stream = bindStructuredAgentSessionStream(
      ctx,
      `workspaceCleanup.scanStream:${ctx.connectionId ?? 'local'}${frame}:${scanArgs.scanId}`,
      () => controller.abort()
    )
    if (stream.isClosed()) {
      return
    }
    const targeted = hasTargetedWorkspaceCleanupScan(scanArgs)
    try {
      // Hidden rows aren't polled by the sidebar; refresh stale linked PRs first, bounded.
      await backfillWorkspaceCleanupPRCache({
        store,
        runtime: ctx.runtime,
        worktreeIds: params.worktreeIds,
        signal: controller.signal
      })
      if (stream.isClosed()) {
        return
      }
      const result = await scanWorkspaceCleanup(store, scanArgs, {
        signal: controller.signal,
        getOrchestrationDb: () => ctx.runtime.getExistingOrchestrationDb(),
        onProgress: (progress) => {
          if (!stream.isClosed()) {
            emit({ kind: 'progress', progress })
          }
        }
      })
      if (stream.isClosed()) {
        return
      }
      // Persist only fleet scans: even empty targeted results would wipe the broad snapshot.
      const snapshotDirectory = store.getProfileStorageDirectory?.()
      const reply =
        !targeted && snapshotDirectory
          ? await persistWorkspaceCleanupScanReply(snapshotDirectory, scanArgs, result)
          : result
      if (stream.isClosed()) {
        return
      }
      emit({ kind: 'result', result: reply })
    } catch (error) {
      // Client disconnect or cancel aborted host work; nothing remains to answer.
      if (controller.signal.aborted && stream.isClosed()) {
        return
      }
      throw error
    } finally {
      stream.close()
    }
  }
})

/** The host's last broad scan snapshot, persisted by its own scans. */
export const WORKSPACE_CLEANUP_CACHED_SCAN_METHOD = defineMethod({
  name: 'workspaceCleanup.getCachedScan',
  permission: 'workspace',
  params: null,
  handler: (_params, { runtime }) => {
    const snapshotDirectory = runtime.requireStore().getProfileStorageDirectory?.()
    return snapshotDirectory ? readWorkspaceCleanupScanSnapshot(snapshotDirectory) : null
  }
})

export const WORKSPACE_CLEANUP_SCAN_METHODS = [
  WORKSPACE_CLEANUP_SCAN_METHOD,
  WORKSPACE_CLEANUP_SCAN_STREAM_METHOD,
  WORKSPACE_CLEANUP_CACHED_SCAN_METHOD
] as const
