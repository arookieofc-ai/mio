import type { SourceControlLinkedReviews } from './use-linked-reviews'
import type { SourceControlPanelState } from '../panel/use-panel-state'
import { useEffect } from 'react'
import { isWindowVisible } from '@/lib/window-activity/window-visibility-interval'

export function useSourceControlReviewPushTarget(
  {
    activeWorktree,
    activeWorktreeId,
    ensureHostedReviewPushTarget,
    isGitBranchVisible: isBranchVisible,
    isFolder
  }: SourceControlPanelState,
  { hasResolvableReviewPushTargetLink }: SourceControlLinkedReviews
): void {
  useEffect(() => {
    if (
      !isWindowVisible() ||
      !isBranchVisible ||
      isFolder ||
      !activeWorktreeId ||
      activeWorktree?.pushTarget ||
      !hasResolvableReviewPushTargetLink
    ) {
      return
    }
    void ensureHostedReviewPushTarget(activeWorktreeId)
  }, [
    activeWorktree?.pushTarget,
    activeWorktreeId,
    ensureHostedReviewPushTarget,
    hasResolvableReviewPushTargetLink,
    isBranchVisible,
    isFolder
  ])
}
