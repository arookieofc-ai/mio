import type { ComposerTargetState } from './composer-target-state-contract'
import type { ComposerExternalSyncState } from './composer-external-sync-contract'
import type { ComposerSourceState } from './composer-source-state-contract'
import { useSourceIdentityActions } from './linked-work-items/source-identity-actions'
import { useComposerAttachmentDropState } from './attachments/composer-attachment-drop-state'
import { useTargetChangeActions } from './workspace-target/target-change-actions'
import { useProjectTargetActions } from './workspace-target/project-target-actions'
import { useBranchStartPointActions } from './workspace-start-point/branch-start-point-actions'
import { useGitHubProviderSelection } from './linked-work-items/github-provider-selection'
import { useGitLabProviderSelection } from './linked-work-items/gitlab-provider-selection'
import { useWorkItemSourceActions } from './workspace-start-point/work-item-source-actions'
import { useIssueSourceActions } from './linked-work-items/issue-source-actions'
import { useComposerNavigationActions } from './card-projection/composer-navigation-actions'

export function useComposerSourceState(
  target: ComposerTargetState,
  external: ComposerExternalSyncState
): ComposerSourceState {
  const sourceIdentityActions = useSourceIdentityActions(
    target,
    external.githubSourceApplication.applyLinkedWorkItem
  )
  const attachmentDropState = useComposerAttachmentDropState(target)
  const targetChangeActions = useTargetChangeActions(target)
  const projectTargetActions = useProjectTargetActions(target, targetChangeActions.handleRepoChange)
  const branchStartPointActions = useBranchStartPointActions(target, {
    applyLinkedGitLabWorkItem: sourceIdentityActions.applyLinkedGitLabWorkItem,
    applyLinkedWorkItem: external.githubSourceApplication.applyLinkedWorkItem,
    handleRepoChange: targetChangeActions.handleRepoChange
  })
  const githubProviderSelection = useGitHubProviderSelection(target, {
    applyLinkedWorkItem: external.githubSourceApplication.applyLinkedWorkItem,
    handleBaseBranchPrSelect: branchStartPointActions.handleBaseBranchPrSelect
  })
  const gitlabProviderSelection = useGitLabProviderSelection(target, {
    applyLinkedGitLabWorkItem: sourceIdentityActions.applyLinkedGitLabWorkItem,
    handleBaseBranchMrSelect: branchStartPointActions.handleBaseBranchMrSelect
  })
  const workItemSourceActions = useWorkItemSourceActions(target)
  const issueSourceActions = useIssueSourceActions(target)
  const composerNavigationActions = useComposerNavigationActions(target)
  return {
    sourceIdentityActions,
    attachmentDropState,
    targetChangeActions,
    projectTargetActions,
    branchStartPointActions,
    githubProviderSelection,
    gitlabProviderSelection,
    workItemSourceActions,
    issueSourceActions,
    composerNavigationActions
  }
}
