import type { TaskPageComposerActionsModel } from '../../use-task-page-composer-actions'
import {
  getGitHubPRStateChips,
  getGitHubPRWhoChips,
  getIssueTaskQueryPresets
} from '@/components/task-page/task-page-localized-options'
import PRFilterDropdowns, {
  PRFilterPills,
  getPRFilterPills
} from '@/components/github/PRFilterDropdowns'
import { RailPagePrimaryButton, RailPageRefreshButton } from '@/components/rail-page/RailPageHeader'
import { RailPageSearch } from '@/components/rail-page/RailPageSearch'
import { TaskPageListBands } from '../../ListBands'
import { TaskPageRepositoryScope } from '../../RepositoryScope'
import { TaskPageGitHubRepositoryNavigation } from '../RepositoryNavigation'
import { TaskPageGitHubViews } from './ModeControls'
import {
  getDefaultPresetForGitHubTaskKind,
  getGitHubTaskKind,
  normalizeGitHubTaskPreset
} from '../../../../../../shared/work-items/task-github-search'
import { getTaskPresetQuery } from '../../../../../../shared/work-items/task-preset-query'
import { parseTaskQuery } from '../../../../../../shared/work-items/task-query'
import { Search, X, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { resolveNewIssueOpenSeed } from '@/components/task-page/task-page-new-issue-draft'
import { useAppStore } from '@/store/index'
import { useShallow } from 'zustand/react/shallow'
import { getGitHubRepoRoutingTarget } from '@/lib/work-items/github/github-source-runtime-context'
import { hasUpstreamCandidateDivergence, hasDivergentSources } from '../../task-page-draft-storage'
import IssueSourceIndicator from '@/components/github/IssueSourceIndicator'
import IssueSourceSelector, { issueSourceChipClass } from '@/components/github/IssueSourceSelector'
import RepoBadgeLabel from '@/components/repo/RepoBadgeLabel'
import { repoMatchesHostIdentity } from '@/store/repos/repo-host-identity'
import { deriveGitHubTaskPreset } from './task-page-preset-highlight'
import {
  deriveGitHubPRStateChip,
  deriveGitHubPRWhoChip,
  gitHubPRWhoChange
} from './task-page-pr-chips'

function FilterChip({
  label,
  active,
  onSelect,
  onSetDefault
}: {
  label: string
  active: boolean
  onSelect: () => void
  /** Right-click saves this chip as the default Tasks view. */
  onSetDefault?: () => void
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'outline'}
      size="toolbar"
      aria-pressed={active}
      onClick={onSelect}
      onContextMenu={(event) => {
        if (onSetDefault) {
          event.preventDefault()
          onSetDefault()
        }
      }}
    >
      {label}
    </Button>
  )
}
export function TaskPageGitHubListChrome({
  model
}: {
  model: TaskPageComposerActionsModel
}): React.JSX.Element | null {
  const t = useTranslate()
  const {
    setIssueSourcePreference,
    selectedRepos,
    taskSearchInput,
    appliedTaskSearch,
    taskSearchInputRef,
    perRepoSourceState,
    githubSourceDisplayState,
    handleRefreshGithubTasks,
    newIssueTargetRepo,
    activeGithubTaskKind,
    appliedTaskQuery,
    loadedGitHubAuthorLogins,
    primaryGithubFilterSlug,
    applyPRFilterChange,
    handleTaskSearchChange,
    handleSetDefaultTaskPreset,
    handleResetGithubTaskSearch,
    handleTaskSearchKeyDown,
    githubTasksBusy
  } = model
  const isPullRequests = activeGithubTaskKind === 'prs'
  const initialQuery = getTaskPresetQuery(getDefaultPresetForGitHubTaskKind(activeGithubTaskKind))
  const savedPreset = normalizeGitHubTaskPreset(model.settings?.defaultTaskViewPreset)
  const savedQuery = getTaskPresetQuery(savedPreset)
  const defaultQuery =
    getGitHubTaskKind(savedPreset, savedQuery) === activeGithubTaskKind ? savedQuery : initialQuery
  const defaultFilters = parseTaskQuery(defaultQuery)
  const pills = getPRFilterPills(appliedTaskQuery, defaultFilters, t)
  // Why: filter metadata for the primary slug is read from the host that owns the repo it came from.
  const primaryGithubFilterSource = perRepoSourceState.find((state) =>
    isPullRequests ? state.sources?.prs : state.sources?.issues
  )
  const { repoId, hostId } = primaryGithubFilterSource ?? {}
  const primaryGithubFilterTarget = useAppStore(
    useShallow((s) => getGitHubRepoRoutingTarget(s, repoId, null, hostId))
  )
  const views = <TaskPageGitHubViews model={model} />
  const scope = <TaskPageRepositoryScope model={model} />
  const repositoryNavigation = <TaskPageGitHubRepositoryNavigation model={model} />
  if (model.githubMode !== 'items') {
    // Notifications are account-wide, so the repository scope would not filter anything.
    return (
      <TaskPageListBands
        model={model}
        scope={model.githubMode === 'notifications' ? undefined : scope}
        actions={model.githubMode === 'project' ? repositoryNavigation : undefined}
        views={views}
      />
    )
  }
  const stateLabel = t('auto.components.github.PRFilterDropdowns.13b3ac0a84', 'Status')
  const showLabel = t('auto.components.github.PRFilterDropdowns.show', 'Show')
  const presetLabel = t('auto.components.TaskPage.issueFilterPreset', 'Preset')
  const resetSearchLabel = t('auto.components.TaskPage.githubResetSearch', 'Reset search')
  const canResetSearch = taskSearchInput !== initialQuery || appliedTaskSearch !== initialQuery
  const activeState = deriveGitHubPRStateChip(appliedTaskQuery)
  const activeWho = deriveGitHubPRWhoChip(appliedTaskQuery)
  const assignedToMe = appliedTaskQuery.assignee?.toLowerCase() === '@me'
  const highlightedPreset = deriveGitHubTaskPreset(activeGithubTaskKind, appliedTaskQuery)
  const presets = isPullRequests ? undefined : (
    <div
      role="group"
      aria-label={presetLabel}
      className="flex flex-wrap items-center gap-1.5 border-b border-border p-2"
    >
      <span aria-hidden className="text-xs text-muted-foreground">
        {presetLabel}
      </span>
      {getIssueTaskQueryPresets().map(({ id, label, query }) => (
        <FilterChip
          key={id}
          label={label}
          active={highlightedPreset === id}
          onSelect={() => {
            model.filteredDraftResumeRef.current = null
            model.setTaskSearchInput(query)
            model.setAppliedTaskSearch(query)
            model.setActiveTaskPreset(id)
            model.setTaskResumeState({ githubItemsPreset: id, githubItemsQuery: query })
            model.setTaskRefreshNonce((current) => current + 1)
          }}
          onSetDefault={() => handleSetDefaultTaskPreset(id)}
        />
      ))}
    </div>
  )
  const sourceNotices = (() => {
    // Why: show the source-slug chip only when the selector can't render (no upstream to toggle); otherwise it duplicates the selector.
    const rows = githubSourceDisplayState.filter(
      (s) => hasUpstreamCandidateDivergence(s) || hasDivergentSources(s)
    )
    if (rows.length === 0) {
      return null
    }
    return (
      <div className="flex flex-wrap items-center gap-2">
        {rows.map((s) => {
          // Why the host: a twin's rows share the id (and maybe the path); each row has its own preference.
          const repo = selectedRepos.find((r) => repoMatchesHostIdentity(r, s.repoId, s.hostId))
          const showRepoBadgeLabel = selectedRepos.length > 1 && repo
          const selectorRenderable = hasUpstreamCandidateDivergence(s)
          // Why: render the indicator standalone — it has its own chip styles, so nesting it in our chip would double-border it.
          if (!selectorRenderable && hasDivergentSources(s)) {
            return (
              <IssueSourceIndicator
                key={s.sourceKey}
                issues={s.sources.issues}
                prs={s.sources.prs}
                localRepo={
                  showRepoBadgeLabel && repo
                    ? {
                        displayName: repo.displayName,
                        color: repo.badgeColor
                      }
                    : undefined
                }
              />
            )
          }
          if (!selectorRenderable || !repo) {
            return null
          }
          // The selector renders a div; keep a block wrapper to avoid invalid nesting.
          return (
            <div key={s.sourceKey} className={issueSourceChipClass}>
              {showRepoBadgeLabel ? (
                <RepoBadgeLabel
                  name={repo.displayName}
                  color={repo.badgeColor}
                  repo={repo}
                  className="text-[10px] text-muted-foreground"
                />
              ) : null}
              <IssueSourceSelector
                preference={repo.issueSourcePreference}
                origin={s.sources.originCandidate}
                upstream={s.sources.upstreamCandidate}
                issueSource={s.sources.issues}
                onChange={(next) => {
                  void setIssueSourcePreference(repo.id, repo.path, next, s.hostId)
                }}
              />
            </div>
          )
        })}
      </div>
    )
  })()
  return (
    <TaskPageListBands
      model={model}
      scope={scope}
      views={views}
      actions={
        <>
          <RailPageRefreshButton
            busy={githubTasksBusy}
            busyCursor
            onRefresh={handleRefreshGithubTasks}
            label={
              githubTasksBusy
                ? t('auto.components.TaskPage.6ffa6be99f', 'Refreshing GitHub work')
                : t('auto.components.TaskPage.ff53631e6f', 'Refresh GitHub work')
            }
            tooltip={
              githubTasksBusy
                ? t('auto.components.TaskPage.31f81cc334', 'Refreshing GitHub work…')
                : undefined
            }
          />
          <RailPagePrimaryButton
            label={t('common.new', 'New')}
            icon={<Plus className="size-3.5" />}
            aria-label={t('auto.components.TaskPage.d3d0998b7d', 'New GitHub issue')}
            disabled={!newIssueTargetRepo}
            onClick={() => {
              // Why: restore a non-empty draft (accidental dismissal recoverable); empty default guards a stale draft after a repo change.
              const seed = resolveNewIssueOpenSeed({
                draft: useAppStore.getState().newIssueDraft,
                selectedRepoIds: selectedRepos.map((r) => r.id)
              })
              model.setNewIssueTitle(seed.title)
              model.setNewIssueBody(seed.body)
              model.setNewIssueLabels(seed.labels)
              model.setNewIssueAssignees(seed.assignees)
              model.setNewIssueRepoId(seed.repoId)
              model.setNewIssueOpen(true)
            }}
          />
        </>
      }
      controls={
        <div
          className={cn(
            'flex min-w-0 items-center gap-1.5 @min-[40rem]/rail-page:w-[min(50cqi,32rem)]',
            isPullRequests && '@min-[56rem]/rail-page:w-[min(70cqi,52rem)]'
          )}
        >
          <RailPageSearch
            inputRef={taskSearchInputRef}
            hasValue={canResetSearch}
            className="min-w-0 @min-[40rem]/rail-page:flex-1"
          >
            <div className="relative w-full min-w-0">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                ref={taskSearchInputRef}
                data-github-items-search-input
                role="searchbox"
                aria-label={
                  isPullRequests
                    ? t('auto.components.TaskPage.eee4df4c66', 'Search GitHub PRs...')
                    : t('auto.components.TaskPage.b15ceb409d', 'Search GitHub issues...')
                }
                placeholder={
                  isPullRequests
                    ? t('auto.components.TaskPage.githubPrSearchExample', 'Try author:@me')
                    : t('auto.components.TaskPage.githubIssueSearchExample', 'Try label:bug')
                }
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                value={taskSearchInput}
                onChange={handleTaskSearchChange}
                onKeyDown={handleTaskSearchKeyDown}
                variant="code"
                density="compact"
                surface="background"
                inset="leadingIcon"
                adornment={canResetSearch ? 'trailing' : 'shortcut'}
              />
              {canResetSearch ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost-muted"
                      size="icon-xs"
                      aria-label={resetSearchLabel}
                      onClick={() => {
                        taskSearchInputRef.current?.focus({ preventScroll: true })
                        handleResetGithubTaskSearch()
                      }}
                      className="absolute right-0.5 top-1/2 -translate-y-1/2"
                    >
                      <X />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent sideOffset={4}>{resetSearchLabel}</TooltipContent>
                </Tooltip>
              ) : null}
            </div>
          </RailPageSearch>
          <PRFilterDropdowns
            parsed={appliedTaskQuery}
            defaultFilters={defaultFilters}
            kind={activeGithubTaskKind}
            authorLogins={loadedGitHubAuthorLogins}
            primarySlug={primaryGithubFilterSlug}
            ownerTarget={primaryGithubFilterTarget}
            onChange={applyPRFilterChange}
            onSetDefaultPreset={handleSetDefaultTaskPreset}
            activeCount={pills.length}
            presets={presets}
          />
        </div>
      }
      notices={
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <div role="group" aria-label={stateLabel} className="flex flex-wrap gap-1.5">
              {getGitHubPRStateChips()
                .filter(({ id }) => isPullRequests || id !== 'merged')
                .map(({ id, label }) => (
                  <FilterChip
                    key={id}
                    label={label}
                    active={activeState === id}
                    onSelect={() => {
                      if (activeState !== id) {
                        applyPRFilterChange({ state: id })
                      }
                    }}
                  />
                ))}
            </div>
            {isPullRequests ? (
              <div role="group" aria-label={showLabel} className="flex flex-wrap gap-1.5">
                {getGitHubPRWhoChips()
                  .filter(({ id }) => id !== 'everyone')
                  .map(({ id, label }) => (
                    <FilterChip
                      key={id}
                      label={label}
                      active={activeWho === id}
                      onSelect={() =>
                        applyPRFilterChange(gitHubPRWhoChange(activeWho === id ? 'everyone' : id))
                      }
                    />
                  ))}
              </div>
            ) : (
              <FilterChip
                label={t('auto.components.TaskPage.94f0339621', 'Assigned to me')}
                active={assignedToMe}
                onSelect={() => applyPRFilterChange({ assignee: assignedToMe ? null : '@me' })}
              />
            )}
          </div>
          {pills.length > 0 ? <PRFilterPills pills={pills} onChange={applyPRFilterChange} /> : null}
          <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
            {sourceNotices}
            {repositoryNavigation}
          </div>
        </>
      }
    />
  )
}
