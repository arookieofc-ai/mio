import type { SourceControlPanelState } from '../panel/use-panel-state'
import type { HostedReviewInfo } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import {
  resolveSourceControlBaseRef,
  resolveSourceControlCompareBaseRef,
  resolveSourceControlPickerBaseRef
} from '../../../../../../shared/source-control/decisions/source-control-base-ref-resolution'
import { useSourceControlBaseRefDefault } from './use-base-ref-default'

export function useSourceControlBaseRefs(
  {
    activeRepoConnectionId,
    activeRepoExecutionHostId,
    activeRepoId,
    isGitBranchVisible: isBranchVisible,
    isFolder,
    remoteStatus,
    settings,
    activeRepo,
    activeWorktree
  }: SourceControlPanelState,
  hostedReview: HostedReviewInfo | null
) {
  const activeRepoWorktreeBaseRef = activeRepo?.worktreeBaseRef
  const activeWorktreeBaseRef = activeWorktree?.baseRef
  const defaultBaseRef = useSourceControlBaseRefDefault({
    activeRepoConnectionId,
    activeRepoExecutionHostId,
    activeRepoId,
    isBranchVisible,
    isFolder
  })

  const normalizedWorktreeBaseRef = activeWorktreeBaseRef?.trim() || null
  const normalizedRepoBaseRef = activeRepoWorktreeBaseRef?.trim() || null
  const baseRefOwnedByWorktree = normalizedWorktreeBaseRef !== null
  const pinnedBaseRef = normalizedWorktreeBaseRef ?? normalizedRepoBaseRef

  const effectiveBaseRef = resolveSourceControlBaseRef({
    worktreeBaseRef: normalizedWorktreeBaseRef,
    reviewBaseRefName: hostedReview?.baseRefName,
    repoBaseRef: normalizedRepoBaseRef,
    defaultBaseRef
  })
  // Keep comparison separate from the effectiveBaseRef used for PR/rebase targets.
  const compareBaseRef = resolveSourceControlCompareBaseRef({
    enabled: settings?.sourceControlCompareAgainstUpstream ?? false,
    worktreeBaseRef: normalizedWorktreeBaseRef,
    repoBaseRef: normalizedRepoBaseRef,
    upstreamName: remoteStatus?.upstreamName ?? null,
    fallbackBaseRef: effectiveBaseRef
  })
  const pickerBaseRef = resolveSourceControlPickerBaseRef({
    pinnedBaseRef,
    effectiveBaseRef
  })

  return {
    baseRefOwnedByWorktree,
    compareBaseRef,
    defaultBaseRef,
    effectiveBaseRef,
    normalizedRepoBaseRef,
    normalizedWorktreeBaseRef,
    pickerBaseRef,
    pinnedBaseRef
  }
}
