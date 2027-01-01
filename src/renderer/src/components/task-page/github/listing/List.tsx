import { RailPageScroll } from '@/components/rail-page/RailPage'
import type { TaskPageComposerActionsModel } from '../../use-task-page-composer-actions'
import { useAppStore } from '@/store/index'
import { filterDraftLabel, filterStateLabel } from '@/components/github/PRFilterSections'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { CircleDot, GitPullRequest, LoaderCircle } from 'lucide-react'
import { TaskPageGitHubRows } from './Rows'
import { PaginationBar } from '../../PaginationBar'
import { supersedeGitHubListScrollRestore } from './task-page-github-list-scroll-restore'
export function TaskPageGitHubList({
  model
}: {
  model: TaskPageComposerActionsModel
}): React.JSX.Element | null {
  const t = useTranslate()
  const {
    githubListPending,
    tasksError,
    failedCount,
    githubUnavailable,
    githubResumeContextKey,
    pages,
    setCurrentPage,
    currentPageRef,
    githubListScrollRef,
    githubListScrollTopRef,
    pendingGithubScrollRestoreRef,
    githubListRestoreWriteRef,
    taskListPositionRef,
    retryingSourceKeys,
    handleRetryIssuesFetch,
    activeGithubTaskKind,
    softHiddenVisibleCount,
    showGitHubTaskSkeletons,
    totalPages,
    handleLoadNextPage
  } = model
  const isPullRequestList = activeGithubTaskKind === 'prs'
  const KindIcon = isPullRequestList ? GitPullRequest : CircleDot
  const listKind = isPullRequestList
    ? t('auto.components.TaskPage.backToPullRequests', 'Pull requests')
    : t('auto.components.TaskPage.dfc0c79bd8', 'Issues')
  const { draft, state } = model.appliedTaskQuery
  const stateLabel =
    isPullRequestList && draft
      ? filterDraftLabel(t)
      : state && state !== 'all'
        ? filterStateLabel(state, t)
        : null
  const visibleCount = model.filteredWorkItems.length
  const showPagination =
    !showGitHubTaskSkeletons && totalPages > 1 && (visibleCount > 0 || softHiddenVisibleCount > 0)
  const resultsLabel = showGitHubTaskSkeletons
    ? t('auto.components.TaskPage.githubListLoading', 'Loading results…')
    : visibleCount > 0 || showPagination
      ? t('auto.components.TaskPage.githubListPageCount', '{{count}} on this page', {
          count: visibleCount
        })
      : null

  return (
    <section
      aria-label={listKind}
      className="@container mx-(--rail-page-gutter) my-3 flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background"
    >
      <div className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border bg-muted/40 rail-page-row-gutter py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <KindIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <h2 className="text-sm font-semibold">{listKind}</h2>
          {stateLabel ? (
            <span className="border-s border-border ps-2 text-xs text-muted-foreground">
              {stateLabel}
            </span>
          ) : null}
        </div>
        <span role="status" className="text-xs tabular-nums text-muted-foreground">
          {resultsLabel}
        </span>
      </div>

      <RailPageScroll
        containerGutter
        ref={githubListScrollRef}
        data-task-list-scroll="github"
        className="min-h-0 flex-initial overflow-auto scrollbar-sleek scrollbar-sleek-lg"
        onScroll={(event) => {
          const state = useAppStore.getState()
          if (state.activeView !== 'tasks' || state.taskPageData.openGitHubWorkItem) {
            return
          }
          const scrollTop = event.currentTarget.scrollTop
          // Ignore restore echoes but let real scrolls supersede pending restores so position saving can resume.
          if (
            !supersedeGitHubListScrollRestore({
              scrollTop,
              pendingRestoreRef: pendingGithubScrollRestoreRef,
              restoreWriteRef: githubListRestoreWriteRef
            })
          ) {
            return
          }
          githubListScrollTopRef.current = scrollTop
          taskListPositionRef.current = {
            contextKey: githubResumeContextKey,
            page: currentPageRef.current,
            scrollTop
          }
        }}
      >
        {tasksError ? (
          <div
            role="alert"
            className="border-b border-border rail-page-row-gutter py-4 text-sm wrap-anywhere text-destructive"
          >
            {tasksError}
          </div>
        ) : null}

        {!tasksError && githubUnavailable ? (
          // Why: name the GitHub outage explicitly so an empty list isn't misread as an Mio bug; takes priority over the count banner.
          <div
            role="alert"
            className="border-b border-border/50 bg-destructive/10 rail-page-row-gutter py-3 text-sm text-destructive"
          >
            {t(
              'auto.components.TaskPage.75a38d7df8',
              'GitHub data is temporarily unavailable. Its API may be down, rate-limited, or unreachable. Please try again shortly.'
            )}
          </div>
        ) : null}

        {!tasksError && !githubUnavailable && failedCount > 0 ? (
          // Why: per-repo partial-failure signal, distinct from a hard IPC reject (tasksError); the two are mutually exclusive.
          <div className="border-b border-status-warning-border bg-status-warning-background rail-page-row-gutter py-3 text-sm text-status-warning-text">
            {t(
              'auto.components.TaskPage.projectsFailedToLoad',
              '{{failed}} of {{count}} projects failed to load',
              {
                failed: failedCount,
                count: model.selectedRepos.length,
                defaultValue_one: '{{failed}} of {{count}} project failed to load'
              }
            )}
          </div>
        ) : null}

        {model.perRepoSourceState
          .filter((s) => s.error)
          .map((s) => {
            const err = s.error!
            // Why: Retry re-fetches force=true via the shared refresh nonce, invalidating any still-failing in-flight request first.
            return (
              <div
                key={`source-err-${s.repoId}`}
                role="alert"
                // Why: aria-atomic re-announces the whole banner on a new same-repo error SRs would otherwise miss (stable key → text-only diff).
                aria-atomic="true"
                className="flex items-center justify-between gap-3 border-b border-border/50 bg-destructive/10 rail-page-row-gutter py-3 text-sm text-destructive"
              >
                <span className="min-w-0 wrap-anywhere">
                  {t('auto.components.TaskPage.0c0de0fc0e', "Couldn't load issues from")}{' '}
                  <span className="font-mono">
                    {err.source.owner}/{err.source.repo}
                  </span>{' '}
                  — {err.message}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => handleRetryIssuesFetch(s.sourceKey)}
                  disabled={githubListPending || retryingSourceKeys.has(s.sourceKey)}
                >
                  {retryingSourceKeys.has(s.sourceKey) ? (
                    <span className="flex items-center gap-1">
                      <LoaderCircle className="h-3 w-3 animate-spin" />
                      {t('auto.components.TaskPage.5b6b2af943', 'Retrying…')}
                    </span>
                  ) : (
                    t('auto.components.TaskPage.0bfbf62f75', 'Retry')
                  )}
                </Button>
              </div>
            )
          })}

        {model.unresolvedSourceRepos.map((r) => (
          // Why: null-source repos (#9660) render empty like genuine zero — name the repo and offer Retry so a transient resolve blip is recoverable.
          <div
            key={`source-unresolved-${r.repoId}`}
            role="status"
            aria-atomic="true"
            className="flex items-center justify-between gap-3 border-b border-border/50 bg-muted/40 rail-page-row-gutter py-3 text-sm text-muted-foreground"
          >
            <span className="min-w-0 wrap-anywhere">
              {t(
                'auto.components.TaskPage.noGithubSourceDetected',
                'No GitHub source detected for'
              )}{' '}
              <span className="font-mono">{r.label}</span> —{' '}
              {t(
                'auto.components.TaskPage.noGithubSourceDetectedHint',
                'it may have no GitHub remote, or the source could not be resolved.'
              )}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => handleRetryIssuesFetch(r.sourceKey)}
              disabled={githubListPending || retryingSourceKeys.has(r.sourceKey)}
            >
              {retryingSourceKeys.has(r.sourceKey) ? (
                <span className="flex items-center gap-1">
                  <LoaderCircle className="h-3 w-3 animate-spin" />
                  {t('auto.components.TaskPage.5b6b2af943', 'Retrying…')}
                </span>
              ) : (
                t('auto.components.TaskPage.0bfbf62f75', 'Retry')
              )}
            </Button>
          </div>
        ))}

        {showGitHubTaskSkeletons ? (
          <div aria-hidden="true" className="divide-y divide-border/40">
            {Array.from({ length: 12 }, (_, index) => (
              <div
                key={index}
                className="flex min-h-14 min-w-0 flex-wrap items-start gap-x-4 gap-y-1.5 rail-page-row-gutter py-2.5"
              >
                <div className="flex min-w-0 flex-[1_1_18rem] items-start gap-2.5 motion-safe:animate-pulse">
                  <div className="mt-0.5 size-4 shrink-0 rounded-full bg-muted" />
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5">
                    <div className="h-3.5 w-3/5 rounded bg-muted" />
                    <div className="h-3 w-2/5 rounded bg-muted/70" />
                  </div>
                </div>
                <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1.5 motion-safe:animate-pulse pointer-coarse:[&>div]:h-9">
                  <div className="h-6 w-12 rounded-md bg-muted/70" />
                  <div className="h-6 w-16 rounded-md bg-muted" />
                  <div className="size-6 rounded-md bg-muted/70 pointer-coarse:w-9" />
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {/* Why: suppress the generic empty state when any error banner is
                    visible (IPC reject via tasksError, cross-repo partial failure
                    via failedCount, or per-repo issue-side error). Showing
                    "No matching GitHub work" next to "Couldn't load issues from X/Y"
                    is contradictory and misleads the user into thinking they
                    typed the wrong query. */}
        {/* Why: soft-hidden membership exits must not look like an empty
                    query when pager/count still implies items remain — but on a
                    single page (totalPages <= 1) there's nothing else to show, so
                    surface the empty state instead of a blank panel. */}
        {!showGitHubTaskSkeletons &&
        visibleCount === 0 &&
        (softHiddenVisibleCount === 0 || totalPages <= 1) &&
        !tasksError &&
        !githubUnavailable &&
        failedCount === 0 &&
        model.unresolvedSourceRepos.length === 0 &&
        model.perRepoSourceState.every((s) => !s.error) ? (
          <div className="px-4 py-10 text-center">
            <p className="text-base font-medium text-foreground">{model.githubEmptyState.title}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {model.githubEmptyState.description}
            </p>
          </div>
        ) : null}

        <TaskPageGitHubRows model={model} />
      </RailPageScroll>

      {/* Why: pagination sits outside the scroll container so it
                  remains pinned at the bottom of the panel rather than
                  hiding below the last row inside the scrolling region. */}
      {showPagination ? (
        <div className="flex-none">
          <PaginationBar
            currentPage={model.currentPage}
            totalPages={totalPages}
            loadingTarget={model.loadingTargetPage}
            disabled={model.githubListRevalidating}
            onPageChange={(page) => {
              pendingGithubScrollRestoreRef.current = null
              githubListScrollTopRef.current = 0
              if (githubListScrollRef.current) {
                githubListScrollRef.current.scrollTop = 0
              }
              if (pages[page] !== null && pages[page] !== undefined) {
                currentPageRef.current = page
                setCurrentPage(page)
              } else {
                void handleLoadNextPage(page)
              }
            }}
          />
        </div>
      ) : null}
    </section>
  )
}
