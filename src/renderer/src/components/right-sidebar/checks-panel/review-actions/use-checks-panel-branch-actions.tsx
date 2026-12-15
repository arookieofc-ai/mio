import { useCallback, useState } from 'react'

import type { ChecksPanelControllerState } from '../panel/use-checks-panel-controller-state'
import { runWithFinally } from '@/lib/run-with-finally'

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
    pushBranch,
    setGitStatusRefreshNonce,
    setIsPublishingBranch,
    setIsSyncingBranch,
    syncBranch
  } = model
  const [isForcePushingBranch, setIsForcePushingBranch] = useState(false)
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
  const handleForcePushBranch = useCallback(async (): Promise<void> => {
    if (
      !activeWorktreeId ||
      !activeWorktree?.path ||
      isForcePushingBranch ||
      isRemoteOperationActive
    ) {
      return
    }
    const connectionId = activeConnectionId ?? undefined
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
        setGitStatusRefreshNonce((value) => value + 1)
        setIsForcePushingBranch(false)
      }
    )
  }, [
    activeWorktree,
    activeWorktreeId,
    activeConnectionId,
    fetchUpstreamStatus,
    isForcePushingBranch,
    isRemoteOperationActive,
    ownerTarget,
    pushBranch,
    setGitStatusRefreshNonce
  ])
  return {
    pushBeforeCreatePullRequest,
    handlePublishBranch,
    handleSyncBranch,
    handleForcePushBranch,
    isForcePushingBranch
  }
}

export type ChecksPanelBranchActionsState = ReturnType<typeof useChecksPanelBranchActions>
