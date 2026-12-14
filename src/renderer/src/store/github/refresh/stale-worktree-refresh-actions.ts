import type { StateCreator } from 'zustand'
import type { AppState } from '../../types'
import type { GitHubSlice } from '../github-slice-contract'
import { hasWorktreeCatalogIndex } from '@/lib/workspace/ownership/worktree-catalog-locations'
import { findFirstIndexedWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner-index'
import { getIndexedReposById } from '../../repos/repository-catalog-index'
import { getWorktreeGitHubIssueRepository } from '../../../../../shared/worktree/github-issue-repository'
import { rightSidebarShowsPullRequestData } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { issueCacheKey } from '../cache/cache-identity'
import { CACHE_TTL } from '../cache/cache-policy'
import { settingsForGitHubRepoOwner } from '../work-items/work-item-routing'
import { selectWorktreesByRepo } from '../../workspaces/catalog/workspace-record-fields'
import { selectDrawsNewWorktreeCards } from '@/store/appearance/worktree-card-style'

const queriedCatalogs = new WeakSet<AppState['worktreesByRepo']>()

function findRefreshSource(state: AppState, worktreeId: string) {
  const catalog = selectWorktreesByRepo(state)
  if (!hasWorktreeCatalogIndex(catalog) && !queriedCatalogs.has(catalog)) {
    queriedCatalogs.add(catalog)
    for (const rows of Object.values(catalog)) {
      const worktree = rows.find((row) => row.id === worktreeId)
      if (worktree) {
        return { worktree, repo: state.repos.find((row) => row.id === worktree.repoId) }
      }
    }
    return undefined
  }
  const worktree = findFirstIndexedWorktree(catalog, worktreeId)
  return worktree && { worktree, repo: getIndexedReposById(state.repos, worktree.repoId)[0] }
}

export const createStaleWorktreeRefreshActions = (
  get: Parameters<StateCreator<AppState>>[1]
): Pick<GitHubSlice, 'refreshGitHubForWorktreeIfStale'> => ({
  // Why: activation is the strongest freshness signal; route through the coordinator to keep coalescing/rate-limit guards.
  refreshGitHubForWorktreeIfStale: (worktreeId) => {
    const state = get()
    const source = findRefreshSource(state, worktreeId)
    if (!source?.repo) {
      return
    }
    const { worktree, repo } = source

    const now = Date.now()
    const branch = worktree.branch.replace(/^refs\/heads\//, '')
    const cardProps = state.worktreeCardProperties ?? []
    const shouldRefreshPR =
      state.groupBy === 'pr-status' ||
      (selectDrawsNewWorktreeCards(state)
        ? cardProps.includes('status')
        : cardProps.includes('pr') || cardProps.some((property: string) => property === 'ci')) ||
      rightSidebarShowsPullRequestData(state)

    if (shouldRefreshPR && !worktree.isBare && branch) {
      get().enqueueGitHubPRRefresh(worktreeId, 'active', 80)
    }

    if ((state.worktreeCardProperties ?? []).includes('issue') && worktree.linkedIssue) {
      const ownerRepo = getWorktreeGitHubIssueRepository(worktree)
      const ownerSettings = settingsForGitHubRepoOwner(state.settings, repo)
      const issueKey = issueCacheKey(
        repo.path,
        repo.id,
        worktree.linkedIssue,
        ownerSettings,
        repo.connectionId,
        repo.executionHostId,
        true,
        ownerRepo
      )
      const issueEntry = state.issueCache[issueKey]
      if (!issueEntry || now - issueEntry.fetchedAt >= CACHE_TTL) {
        void get().fetchIssue(repo.path, worktree.linkedIssue, { repoId: repo.id, ownerRepo })
      }
    }
  }
})
