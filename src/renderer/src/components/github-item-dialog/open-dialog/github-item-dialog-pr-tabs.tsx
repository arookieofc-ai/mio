import type React from 'react'
import { ChecksPanelLoadingAnnouncement } from '@/components/right-sidebar/checks-panel/presentation/checks-panel-loading-announcement'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import type { ItemDialogTab } from '@/components/github/github-work-item-identity'
import { PullRequestPageTabs } from '@/components/pull-request-page/page/tabs-shell'
import { PullRequestTabBar } from '@/components/pull-request-page/page/tab-bar'
import { canUseGitHubRepoContext } from '@/lib/work-items/github/github-source-runtime-context'
import { useTranslate } from '@/i18n/use-translate'
import type { PRComment } from '../../../../../shared/github/comments/comment-types'
import type { GitHubAssignableUser } from '../../../../../shared/github/pull-requests/pull-request-types'
import type {
  GitHubWorkItem,
  GitHubWorkItemDetails
} from '../../../../../shared/github/work-items/work-item-types'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import { ChecksTab } from '../inspect-pull-request/checks-tab'
import { ConversationTab } from '../discuss-item/conversation-tab'
import type { GitHubItemDialogProjectOrigin } from '../load-item-details/github-item-dialog-types'
import {
  createWorkItemDetailsUpdateCallbacks,
  patchCachedPRChecks
} from '../load-item-details/work-item-details-cache'

export function GitHubItemDialogPRTabs({
  workItem,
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
  onStateChange,
  onMutated,
  onCommentAdded,
  onReviewRequestsChange,
  tab,
  setTab,
  pendingViewedPaths,
  onViewedChange
}: {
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
  onStateChange: (state: GitHubWorkItem['state']) => void
  onMutated: () => void
  onCommentAdded: (comment: PRComment) => void
  onReviewRequestsChange?: (
    itemKey: { id: string; repoId: string },
    reviewRequests: GitHubAssignableUser[]
  ) => void
  tab: ItemDialogTab
  setTab: (tab: ItemDialogTab) => void
  pendingViewedPaths: ReadonlySet<string>
  onViewedChange: (path: string, viewed: boolean) => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const body = details?.body ?? ''
  const comments = details?.comments ?? []
  const files = details?.files ?? []
  const isPullRequest = workItem.type === 'pr'
  const checks = details?.checks ?? []

  if (isPullRequest && canUseGitHubRepoContext(repoPath, sourceContext)) {
    return (
      <PullRequestPageTabs
        tab={tab}
        onTabChange={setTab}
        workItem={workItem}
        displayWorkItem={displayWorkItem}
        repoPath={repoPath}
        effectiveRepoId={effectiveRepoId}
        sourceContext={sourceContext}
        projectOrigin={projectOrigin}
        body={body}
        bodyImageUrls={details?.bodyImageUrls}
        comments={comments}
        files={files}
        filesUnavailable={details?.filesUnavailable ?? false}
        checks={checks}
        loading={loading || (!detailsLoaded && detailsCacheKey !== null)}
        detailsLoaded={detailsLoaded}
        details={details}
        localState={localState}
        setLocalState={onStateChange}
        detailsCacheKey={detailsCacheKey}
        pendingViewedPaths={pendingViewedPaths}
        invalidateCurrentDetailsCache={onMutated}
        appendOptimisticComment={onCommentAdded}
        handlePRFileViewedChange={onViewedChange}
        onReviewRequestsChange={onReviewRequestsChange}
      />
    )
  }

  const repositoryUnavailable = (
    <div className="px-4 py-10 text-center text-xs text-muted-foreground">
      {t(
        'auto.components.GitHubItemDialog.00f55cc17b',
        'Repository access is unavailable for this pull request.'
      )}
    </div>
  )

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => setTab(value as ItemDialogTab)}
      className="h-full min-h-0"
    >
      {/* Why: stays mounted across tabs so one polite status covers a sustained cold read (same as the PR page). */}
      <ChecksPanelLoadingAnnouncement
        loading={loading && !detailsLoaded}
        reviewKey={detailsCacheKey ?? ''}
      />
      <PullRequestTabBar
        showCommits={isPullRequest}
        showChecks={isPullRequest}
        showFiles={isPullRequest}
        commitCount={details?.commitCount}
        checkCount={details?.checks?.length}
        fileCount={workItem.changedFiles ?? details?.files?.length}
      />

      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek">
        <TabsContent value="conversation" className="mt-0">
          <ConversationTab
            key={detailsCacheKey}
            item={displayWorkItem ?? workItem}
            repoPath={repoPath}
            repoId={effectiveRepoId}
            sourceContext={sourceContext}
            body={body}
            bodyImageUrls={details?.bodyImageUrls}
            comments={comments}
            timelineItems={details?.timelineItems}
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
        </TabsContent>

        {isPullRequest && (
          <>
            <TabsContent value="commits" className="mt-0">
              {repositoryUnavailable}
            </TabsContent>

            <TabsContent value="checks" className="mt-0">
              <ChecksTab
                item={displayWorkItem ?? workItem}
                repoPath={repoPath}
                repoId={effectiveRepoId}
                sourceContext={sourceContext}
                headSha={details?.headSha}
                checks={checks}
                loading={loading || !detailsLoaded}
                variant="page"
                onChecksUpdated={(nextChecks) => {
                  if (detailsCacheKey) {
                    patchCachedPRChecks(detailsCacheKey, nextChecks)
                  }
                }}
              />
            </TabsContent>

            <TabsContent value="files" className="mt-0 h-full min-h-0 overflow-hidden">
              {repositoryUnavailable}
            </TabsContent>
          </>
        )}
      </div>
    </Tabs>
  )
}
