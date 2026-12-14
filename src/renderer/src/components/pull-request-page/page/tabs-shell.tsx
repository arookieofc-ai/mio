import React from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import {
  resolvePullRequestRepo,
  type ItemDialogTab
} from '@/components/github/github-work-item-identity'
import { useTranslate } from '@/i18n/use-translate'
import type {
  GitHubAssignableUser,
  GitHubPRFile
} from '../../../../../shared/github/pull-requests/pull-request-types'
import type {
  GitHubWorkItem,
  GitHubWorkItemDetails
} from '../../../../../shared/github/work-items/work-item-types'
import type { PRCheckDetail } from '../../../../../shared/github/checks/check-types'
import type { PRComment } from '../../../../../shared/github/comments/comment-types'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type { PullRequestPageProjectOrigin } from '../page-types'
import {
  createWorkItemDetailsUpdateCallbacks,
  patchCachedPRChecks
} from '@/components/github-item-dialog/load-item-details/work-item-details-cache'
import { ChecksPanelLoadingAnnouncement } from '@/components/right-sidebar/checks-panel/presentation/checks-panel-loading-announcement'
import { ConversationTab } from '../conversation/tab'
import { ChecksTab } from '../checks/tab'
import { PRFilesByCommit } from '../files/browse-files'
import { PRFilesLoading } from '../files/files-loading'
import { PRCommitsTab } from '../commits/tab'
import { PullRequestTabBar } from './tab-bar'
import { canUseGitHubRepoContext } from '@/lib/work-items/github/github-source-runtime-context'

export function PullRequestPageTabs({
  tab,
  onTabChange,
  workItem,
  displayWorkItem,
  repoPath,
  effectiveRepoId,
  sourceContext,
  projectOrigin,
  body,
  bodyImageUrls,
  comments,
  files,
  filesUnavailable,
  checks,
  loading,
  detailsLoaded,
  details,
  localState,
  setLocalState,
  detailsCacheKey,
  pendingViewedPaths,
  invalidateCurrentDetailsCache,
  appendOptimisticComment,
  handlePRFileViewedChange,
  onReviewRequestsChange
}: {
  tab: ItemDialogTab
  onTabChange: (value: ItemDialogTab) => void
  workItem: GitHubWorkItem
  displayWorkItem: GitHubWorkItem | null
  repoPath: string | null
  effectiveRepoId: string | null
  sourceContext?: TaskSourceContext | null
  projectOrigin: PullRequestPageProjectOrigin | undefined
  body: string
  bodyImageUrls?: Record<string, string>
  comments: PRComment[]
  files: GitHubPRFile[]
  filesUnavailable: boolean
  checks: PRCheckDetail[]
  loading: boolean
  detailsLoaded: boolean
  details: GitHubWorkItemDetails | null
  localState: GitHubWorkItem['state']
  setLocalState: (state: GitHubWorkItem['state']) => void
  detailsCacheKey: string | null
  pendingViewedPaths: ReadonlySet<string>
  invalidateCurrentDetailsCache: () => void
  appendOptimisticComment: (comment: PRComment) => void
  handlePRFileViewedChange: (path: string, viewed: boolean) => Promise<boolean>
  onReviewRequestsChange?: (
    itemKey: { id: string; repoId: string },
    reviewRequests: GitHubAssignableUser[]
  ) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [selectedCommitOid, setSelectedCommitOid] = React.useState<string | null>(null)
  const hasSelectedCommit = details?.commits?.some((commit) => commit.oid === selectedCommitOid)
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => onTabChange(value as ItemDialogTab)}
      className="flex h-full min-h-0 flex-col gap-0"
    >
      {/* Why: stays mounted across tabs so one polite status covers a sustained cold read. */}
      <ChecksPanelLoadingAnnouncement
        loading={loading && !detailsLoaded}
        reviewKey={detailsCacheKey ?? ''}
      />
      <PullRequestTabBar
        showCommits={workItem.type === 'pr'}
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
            bodyImageUrls={bodyImageUrls}
            comments={comments}
            timelineItems={details?.timelineItems}
            files={files}
            headSha={details?.headSha}
            baseSha={details?.baseSha}
            loading={loading}
            detailsLoaded={detailsLoaded}
            checks={checks}
            participants={details?.participants ?? []}
            localState={localState}
            onStateChange={setLocalState}
            projectOrigin={projectOrigin}
            onMutated={invalidateCurrentDetailsCache}
            {...createWorkItemDetailsUpdateCallbacks(
              detailsCacheKey,
              workItem,
              onReviewRequestsChange
            )}
            onCommentAdded={appendOptimisticComment}
          />
        </TabsContent>

        <TabsContent value="commits" className="mt-0">
          <PRCommitsTab
            commits={details?.commits}
            commitCount={details?.commitCount}
            prUrl={workItem.url}
            loading={loading && !detailsLoaded}
            onRetry={invalidateCurrentDetailsCache}
            onSelectCommit={
              canUseGitHubRepoContext(repoPath, sourceContext)
                ? (oid) => {
                    setSelectedCommitOid(oid)
                    onTabChange('files')
                  }
                : undefined
            }
          />
        </TabsContent>

        <TabsContent value="checks" className="mt-0">
          <ChecksTab
            item={workItem}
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
          {loading && files.length === 0 && !hasSelectedCommit ? (
            <PRFilesLoading />
          ) : filesUnavailable && files.length === 0 && !hasSelectedCommit ? (
            // Why: fetch failed (rate limit/auth/unresolved remote); offer retry instead of implying the PR is empty.
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <div className="text-[12px] text-muted-foreground">
                {t(
                  'auto.components.PullRequestPage.filesUnavailable',
                  "Couldn't load changed files."
                )}
              </div>
              <Button variant="outline" size="sm" onClick={invalidateCurrentDetailsCache}>
                <RefreshCw className="size-3.5" />
                {t('auto.components.PullRequestPage.filesRetry', 'Retry')}
              </Button>
            </div>
          ) : files.length === 0 && !detailsLoaded ? (
            // Why: no read is running or owed (e.g. no repo route), so nothing confirms the PR changed no files.
            <div className="px-4 py-10 text-center text-[12px] text-muted-foreground">
              {t(
                'auto.components.sidebar.worktreeCardPrDisplay.prDetailsUnavailable',
                'PR details unavailable'
              )}
            </div>
          ) : files.length === 0 && !details?.commits?.length ? (
            <div className="px-4 py-10 text-center text-[12px] text-muted-foreground">
              {t('auto.components.PullRequestPage.6ad2c1ab9c', 'No files changed.')}
            </div>
          ) : (
            <PRFilesByCommit
              selectedOid={selectedCommitOid ?? undefined}
              onSelectCommit={setSelectedCommitOid}
              files={files}
              comments={comments}
              repoPath={repoPath ?? ''}
              repoId={effectiveRepoId ?? ''}
              sourceContext={sourceContext}
              prNumber={workItem.number}
              prRepo={resolvePullRequestRepo(workItem, projectOrigin)}
              prUrl={workItem.url}
              reviewScopeKey={detailsCacheKey ?? undefined}
              commits={details?.commits}
              commitCount={details?.commitCount}
              headSha={details?.headSha}
              baseSha={details?.baseSha}
              pendingViewedPaths={pendingViewedPaths}
              onCommentAdded={appendOptimisticComment}
              onViewedChange={handlePRFileViewedChange}
              onReviewSubmitted={
                localState === 'merged' || localState === 'closed'
                  ? undefined
                  : invalidateCurrentDetailsCache
              }
            />
          )}
        </TabsContent>
      </div>
    </Tabs>
  )
}
