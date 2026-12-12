import React from 'react'
import { cn } from '@/lib/class-names'
import type { PRComment } from '../../../../../shared/github/comments/comment-types'
import type { GitHubAssignableUser } from '../../../../../shared/github/pull-requests/pull-request-types'
import type {
  GitHubWorkItem,
  GitHubWorkItemDetails
} from '../../../../../shared/github/work-items/work-item-types'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import { ConversationTab } from '../discuss-item/conversation-tab'
import { GHEditSection } from '../edit-item-fields/gh-edit-section'
import type { GitHubItemDialogProjectOrigin } from '../load-item-details/github-item-dialog-types'
import { createWorkItemDetailsUpdateCallbacks } from '../load-item-details/work-item-details-cache'

export function GitHubItemDialogIssueBody({
  workItem,
  acceptedRefresh,
  displayWorkItem,
  repoPath,
  effectiveRepoId,
  sourceContext,
  projectOrigin,
  details,
  detailsCacheKey,
  loading,
  detailsLoaded,
  localState,
  localLabels,
  onStateChange,
  onLabelsChange,
  onMutated,
  onUse,
  onOpenOrUse,
  attachedWorkspaceLabel,
  onCommentAdded,
  onReviewRequestsChange,
  canUseDetailsRepoContext
}: {
  acceptedRefresh?: number
  workItem: GitHubWorkItem
  displayWorkItem: GitHubWorkItem | null
  repoPath: string | null
  effectiveRepoId: string | null
  sourceContext?: TaskSourceContext | null
  projectOrigin?: GitHubItemDialogProjectOrigin
  details: GitHubWorkItemDetails | null
  detailsCacheKey: string | null
  loading: boolean
  detailsLoaded: boolean
  localState: GitHubWorkItem['state']
  localLabels: string[]
  onStateChange: (state: GitHubWorkItem['state']) => void
  onLabelsChange: (labels: string[]) => void
  onMutated: () => void
  onUse: (item: GitHubWorkItem) => void
  onOpenOrUse: (item: GitHubWorkItem) => void
  attachedWorkspaceLabel: string | null
  onCommentAdded: (comment: PRComment) => void
  onReviewRequestsChange?: (
    itemKey: { id: string; repoId: string },
    reviewRequests: GitHubAssignableUser[]
  ) => void
  canUseDetailsRepoContext: boolean
}): React.JSX.Element {
  const item = displayWorkItem ?? workItem
  const showFieldEditors = Boolean(canUseDetailsRepoContext || projectOrigin)
  const body = details?.body ?? ''
  const comments = details?.comments ?? []
  const timelineItems = details?.timelineItems ?? []
  const files = details?.files ?? []
  const checks = details?.checks ?? []

  return (
    <div className="@container/issue-body scrollbar-sleek h-full min-h-0 overflow-y-auto bg-background">
      <div
        className={cn(
          'grid min-w-0 grid-cols-1 items-start py-2 @lg/issue-body:px-2',
          showFieldEditors && '@4xl/issue-body:grid-cols-[minmax(0,1fr)_18.75rem]'
        )}
      >
        <ConversationTab
          item={item}
          repoPath={repoPath}
          repoId={effectiveRepoId}
          sourceContext={sourceContext}
          body={body}
          bodyImageUrls={details?.bodyImageUrls}
          comments={comments}
          timelineItems={timelineItems}
          files={files}
          headSha={details?.headSha}
          baseSha={details?.baseSha}
          loading={loading}
          detailsLoaded={detailsLoaded}
          checks={checks}
          localState={localState}
          onStateChange={onStateChange}
          projectOrigin={projectOrigin}
          onMutated={onMutated}
          {...createWorkItemDetailsUpdateCallbacks(
            detailsCacheKey,
            workItem,
            onReviewRequestsChange
          )}
          onCommentAdded={onCommentAdded}
        />
        {showFieldEditors && (
          <aside className="mx-4 min-w-0 border-t border-border py-4 @4xl/issue-body:mt-4 @4xl/issue-body:border-t-0 @4xl/issue-body:border-l @4xl/issue-body:py-0 @4xl/issue-body:pl-4">
            <GHEditSection
              item={item}
              acceptedRefresh={acceptedRefresh}
              repoPath={repoPath}
              repoId={effectiveRepoId}
              sourceContext={sourceContext}
              projectOrigin={projectOrigin}
              localState={localState}
              localLabels={localLabels}
              onStateChange={onStateChange}
              onLabelsChange={onLabelsChange}
              onMutated={onMutated}
              assignees={
                details
                  ? (details.item.assignees?.map((user) => user.login) ?? details.assignees ?? [])
                  : displayWorkItem?.assignees?.map((user) => user.login)
              }
              onUse={onUse}
              onOpenOrUse={onOpenOrUse}
              attachedWorkspaceLabel={attachedWorkspaceLabel}
              layout="sidebar"
            />
          </aside>
        )}
      </div>
    </div>
  )
}
