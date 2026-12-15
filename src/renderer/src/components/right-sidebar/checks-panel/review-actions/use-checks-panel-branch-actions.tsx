import { useCallback, useRef, useState } from 'react'

import type { ChecksPanelControllerState } from '../panel/use-checks-panel-controller-state'
import { runWithFinally } from '@/lib/run-with-finally'
import { useConfirmForcePush } from '../../source-control/sync/use-confirm-force-push'

type ChecksPanelBranchActionsInput = Pick<
  ChecksPanelControllerState,
  | 'activeConnectionId'
  | 'activeWorktree'
  | 'activeWorktreeId'
  | 'fetchUpstreamStatus'
  | 'isPublishingBranch'
  | 'isRemoteOperationActive'
  | 'isSyncingBranch'
  | 'ownerTarget'
  | 'pullBranch'
  | 'pushBranch'
  | 'setGitStatusRefreshNonce'
  | 'setIsPublishingBranch'
  | 'setIsSyncingBranch'
  | 'syncBranch'
>

export function useChecksPanelBranchActions(model: ChecksPanelBranchActionsInput) {
  const {
    activeConnectionId,
    activeWorktree,
    activeWorktreeId,
    fetchUpstreamStatus,
    isPublishingBranch,
    isRemoteOperationActive,
    isSyncingBranch,
    ownerTarget,
    pullBranch,
    pushBranch,
    setGitStatusRefreshNonce,
    setIsPublishingBranch,
    setIsSyncingBranch,
    syncBranch
  } = model
  const [isForcePushingBranch, setIsForcePushingBranch] = useState(false)
  const [isPullingBranch, setIsPullingBranch] = useState(false)
  const confirmForcePush = useConfirmForcePush()
  // Claimed synchronously so Pull cannot start while Force Push is still confirming (state lags a render).
  const pullOrForcePushInFlightRef = useRef(false)
  const pushBeforeCreatePullRequest = useCallback(async (): Promise<boolean> => {
    if (!activeWorktreeId || !activeWorktree?.path) {
      return false
    }
    const connectionId = activeConnectionId ?? undefined
    try {
      await pushBranch(
        activeWorktreeId,
        activeWorktree.path,
        false,
        connectionId,
        activeWorktree.pushTarget,
        { runtimeTarget: ownerTarget }
      )
      await fetchUpstreamStatus(activeWorktreeId, activeWorktree.path, connectionId, undefined, {
        runtimeTarget: ownerTarget
      })
      return true
    } catch {
      return false
    }
  }, [
    activeConnectionId,
    activeWorktree,
    activeWorktreeId,
    fetchUpstreamStatus,
    ownerTarget,
    pushBranch
  ])

  const runBranchAction = useCallback(
    async (
      action: 'publish' | 'sync',
      busy: boolean,
      setBusy: (value: boolean) => void
    ): Promise<void> => {
      if (!activeWorktreeId || !activeWorktree?.path || busy || isRemoteOperationActive) {
        return
      }
      const connectionId = activeConnectionId ?? undefined
      setBusy(true)
      await runWithFinally(
        async () => {
          try {
            await (action === 'publish'
              ? pushBranch(
                  activeWorktreeId,
                  activeWorktree.path,
                  true,
                  connectionId,
                  activeWorktree.pushTarget,
                  { runtimeTarget: ownerTarget }
                )
              : syncBranch(
                  activeWorktreeId,
                  activeWorktree.path,
                  connectionId,
                  activeWorktree.pushTarget,
                  { runtimeTarget: ownerTarget }
                ))
            await fetchUpstreamStatus(
              activeWorktreeId,
              activeWorktree.path,
              connectionId,
              activeWorktree.pushTarget,
              { runtimeTarget: ownerTarget }
            )
          } catch {
            // Store remote actions already surface branch operation errors.
          }
        },
        () => {
          // The new upstream state determines which review-creation actions are available.
          setGitStatusRefreshNonce((value) => value + 1)
          setBusy(false)
        }
      )
    },
    [
      activeWorktree,
      activeWorktreeId,
      activeConnectionId,
      fetchUpstreamStatus,
      isRemoteOperationActive,
      ownerTarget,
      pushBranch,
      syncBranch,
      setGitStatusRefreshNonce
    ]
  )
  const handlePublishBranch = useCallback(
    () => runBranchAction('publish', isPublishingBranch, setIsPublishingBranch),
    [runBranchAction, isPublishingBranch, setIsPublishingBranch]
  )
  const handleSyncBranch = useCallback(
    () => runBranchAction('sync', isSyncingBranch, setIsSyncingBranch),
    [runBranchAction, isSyncingBranch, setIsSyncingBranch]
  )
  // Diverged twins: Pull merges both versions; a conflict surfaces through the git status refresh.
  const handlePullBranch = useCallback(async (): Promise<void> => {
    if (
      !activeWorktreeId ||
      !activeWorktree?.path ||
      isPullingBranch ||
      isForcePushingBranch ||
      isRemoteOperationActive ||
      pullOrForcePushInFlightRef.current
    ) {
      return
    }
    const connectionId = activeConnectionId ?? undefined
    pullOrForcePushInFlightRef.current = true
    setIsPullingBranch(true)
    await runWithFinally(
      async () => {
        try {
          await pullBranch(
            activeWorktreeId,
            activeWorktree.path,
            connectionId,
            activeWorktree.pushTarget,
            { runtimeTarget: ownerTarget }
          )
          await fetchUpstreamStatus(
            activeWorktreeId,
            activeWorktree.path,
            connectionId,
            activeWorktree.pushTarget,
            { runtimeTarget: ownerTarget }
          )
        } catch {
          // Store remote actions already surface the pull failure toast.
        }
      },
      () => {
        pullOrForcePushInFlightRef.current = false
        setGitStatusRefreshNonce((value) => value + 1)
        setIsPullingBranch(false)
      }
    )
  }, [
    activeWorktree,
    activeWorktreeId,
    activeConnectionId,
    fetchUpstreamStatus,
    isForcePushingBranch,
    isPullingBranch,
    isRemoteOperationActive,
    ownerTarget,
    pullBranch,
    setGitStatusRefreshNonce
  ])
  const handleForcePushBranch = useCallback(async (): Promise<void> => {
    if (
      !activeWorktreeId ||
      !activeWorktree?.path ||
      isForcePushingBranch ||
      isPullingBranch ||
      isRemoteOperationActive ||
      pullOrForcePushInFlightRef.current
    ) {
      return
    }
    const connectionId = activeConnectionId ?? undefined
    pullOrForcePushInFlightRef.current = true
    const confirmed = await confirmForcePush({
      worktreeId: activeWorktreeId,
      worktreePath: activeWorktree.path,
      connectionId,
      runtimeTarget: ownerTarget,
      pushTarget: activeWorktree.pushTarget,
      branch: activeWorktree.branch
    }).catch(() => false)
    if (!confirmed) {
      pullOrForcePushInFlightRef.current = false
      return
    }
    setIsForcePushingBranch(true)
    await runWithFinally(
      async () => {
        try {
          await pushBranch(
            activeWorktreeId,
            activeWorktree.path,
            false,
            connectionId,
            activeWorktree.pushTarget,
            { forceWithLease: true, runtimeTarget: ownerTarget }
          )
          await fetchUpstreamStatus(
            activeWorktreeId,
            activeWorktree.path,
            connectionId,
            activeWorktree.pushTarget,
            { runtimeTarget: ownerTarget }
          )
        } catch {
          // Store remote actions already surface the force push failure toast.
        }
      },
      () => {
        // The new upstream state determines which review-creation actions are available.
        pullOrForcePushInFlightRef.current = false
        setGitStatusRefreshNonce((value) => value + 1)
        setIsForcePushingBranch(false)
      }
    )
  }, [
    activeWorktree,
    activeWorktreeId,
    activeConnectionId,
    confirmForcePush,
    fetchUpstreamStatus,
    isForcePushingBranch,
    isPullingBranch,
    isRemoteOperationActive,
    ownerTarget,
    pushBranch,
    setGitStatusRefreshNonce
  ])
  return {
    pushBeforeCreatePullRequest,
    handlePublishBranch,
    handleSyncBranch,
    handlePullBranch,
    handleForcePushBranch,
    isPullingBranch,
    isForcePushingBranch
  }
}

export type ChecksPanelBranchActionsState = ReturnType<typeof useChecksPanelBranchActions>
