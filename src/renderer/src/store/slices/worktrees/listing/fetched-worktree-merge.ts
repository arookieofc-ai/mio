import { captureWorkspaceTerminalNoticeRemoval } from '../../../terminals/retirement/terminal-notice-removal'
import type { StateCreator } from 'zustand'
import { appliedWorktreeCatalogVersionPatch } from './worktree-catalog-version-state'
import { appliedWorktreeCatalogAuthorityPatch } from './worktree-catalog-absence'
import type { AppState } from '../../../types'
import type { WorktreeSlice } from '../worktree-slice-contract'
import { routeListingBranchSwitchesThroughGitIdentity } from './worktree-listing-branch-switch'
import {
  areDetectedWorktreeResultsEqual,
  worktreesDifferOnlyInSortOrder
} from './worktree-catalog-visibility'
import { catalogRowsEqual } from '../../../../lib/catalog-reconciliation/catalog-row-reconciliation'
import {
  shareWorktreeLocations,
  withIndexedWorktreeListing
} from '../../../../lib/workspace/ownership/worktree-catalog-locations'
import { carryWorktreeSnapshot } from './worktree-catalog-index'
import { mergeDetectedWorktreesForHost } from './detected-worktree-host-merge'
import {
  getRemovedWorktreeIdsAfterAuthoritativeScan,
  mergeWorktreesForHost,
  toVisibleWorktrees,
  worktreeHostMatchOptions,
  worktreeMatchesHost
} from './worktree-host-ownership'
import {
  hasBranchScopedHostedReviewContext,
  sanitizeHostedReviewLinksForBranchClears
} from '../metadata/hosted-review-link-mutation'
import {
  worktreeListingRefusal,
  type WorktreeListingMergeOutcome
} from './detected-worktree-refresh-admission'
import { buildWorktreePurgeState } from '../teardown/worktree-purge-state'
import { flushPurgedWorkspaceEdits } from '../teardown/removed-workspace-unsaved-files'
import { hostWorktreeTarget } from '../../../../../../shared/worktree/host-qualified-identity'
import { preserveConcurrentWorktreeFields } from './worktree-concurrent-field-preservation'
import {
  forgetAuthoritativelyRemovedWorktrees,
  forgetPersistedWorktreeMetaForRemovals,
  rememberAuthoritativelyRemovedWorktrees
} from './authoritative-worktree-removal-memory'
import type { FencedWorktreeMergeArgs } from './worktree-slice-types'

function withFetchedWorktrees(
  catalog: AppState['worktreesByRepo'],
  repoId: string,
  rows: AppState['worktreesByRepo'][string]
): AppState['worktreesByRepo'] {
  const next = withIndexedWorktreeListing(catalog, repoId, rows)
  if (shareWorktreeLocations(catalog, next)) {
    const previous = catalog[repoId]
    const changed = new Set<string>()
    for (let position = 0; position < rows.length; position++) {
      if (previous[position] !== rows[position]) {
        changed.add(rows[position].id)
      }
    }
    carryWorktreeSnapshot(
      catalog,
      next,
      Array.from(changed, (worktreeId) => ({ worktreeId }))
    )
  }
  return next
}

export function mergeFetchedWorktrees(
  _set: Parameters<StateCreator<AppState, [], [], WorktreeSlice>>[0],
  get: () => AppState,
  args: FencedWorktreeMergeArgs
): WorktreeListingMergeOutcome {
  let retireNotices: ((after: AppState) => void) | undefined
  if (args.purgeRemovedWorktrees !== false) {
    // Why before the updater: delayed views must commit text the purge may offer back.
    const state = get()
    const removedIds = getRemovedWorktreeIdsAfterAuthoritativeScan(
      state,
      args.repoId,
      args.refresh.result,
      args.hostId
    )
    flushPurgedWorkspaceEdits(
      state,
      removedIds.map((id) => hostWorktreeTarget({ id, hostId: args.hostId }))
    )
    if (removedIds.length > 0) {
      retireNotices = captureWorkspaceTerminalNoticeRemoval(state, removedIds)
    }
  }
  // Why a holder: the updater decides the outcome, and a narrowed `let` would hide that assignment.
  const decision: { outcome: WorktreeListingMergeOutcome } = { outcome: 'not-current' }
  let authoritativelyRemovedIds: readonly string[] = []
  let authoritativelySeenIds: readonly string[] = []
  get().updateAgentStatusState((s, changedPaneKeys) => {
    // Check live applied catalog before any row/detection/purge merge so in-flight listings cannot undo newer create/remove replies.
    const refusal = worktreeListingRefusal(
      s,
      args.refresh,
      args.repoId,
      args.hostId,
      args.ownerWasMissingAtStart &&
        (!args.refresh.directSshAuthority || s.repos === args.missingDirectSshOwnerReposSnapshot)
    )
    if (refusal) {
      decision.outcome = refusal
      return s
    }
    decision.outcome = 'applied'
    const matchOptions = worktreeHostMatchOptions(s, args.repoId, args.hostId)
    const currentWorktrees = s.worktreesByRepo[args.repoId]
    const refreshResult = {
      ...args.refresh.result,
      worktrees: preserveConcurrentWorktreeFields(
        args.refresh.result.worktrees,
        args.requestStartedWorktrees,
        currentWorktrees,
        (worktree) => worktreeMatchesHost(worktree, args.hostId, matchOptions)
      )
    }
    let incoming = toVisibleWorktrees(refreshResult, args.hostId, args.setup)
    incoming = routeListingBranchSwitchesThroughGitIdentity({
      requestStarted: args.requestStartedWorktrees,
      current: s.worktreesByRepo[args.repoId],
      incoming,
      refreshHostId: args.hostId,
      matchesRefreshHost: (worktree) => worktreeMatchesHost(worktree, args.hostId, matchOptions),
      hasBranchScopedReviewContext: hasBranchScopedHostedReviewContext,
      updateWorktreeGitIdentity: s.updateWorktreeGitIdentity
    })
    const worktrees = sanitizeHostedReviewLinksForBranchClears(
      incoming,
      s.worktreesByRepo[args.repoId]
    )
    const detected = s.detectedWorktreesByRepo
    const mergedDetected = mergeDetectedWorktreesForHost(
      detected[args.repoId],
      refreshResult,
      args.hostId,
      args,
      matchOptions
    )
    const detectedChanged = !areDetectedWorktreeResultsEqual(detected[args.repoId], mergedDetected)
    const detectedPatch = detectedChanged
      ? {
          detectedWorktreesByRepo: withIndexedWorktreeListing(detected, args.repoId, mergedDetected)
        }
      : null
    const authorityPatch = appliedWorktreeCatalogAuthorityPatch(s, args.repoId, args.refresh)
    // Stored rows from a stopped WSL distro lack branch state the scanned rows already have.
    const keepCurrent = worktrees.length === 0 || !!args.refresh.result.wslDistroStopped
    if (
      !args.refresh.result.authoritative &&
      keepCurrent &&
      currentWorktrees?.some((worktree) => worktreeMatchesHost(worktree, args.hostId, matchOptions))
    ) {
      return authorityPatch || detectedPatch ? { ...authorityPatch, ...detectedPatch } : s
    }
    const mergedWorktrees = mergeWorktreesForHost(
      s.worktreesByRepo[args.repoId],
      worktrees,
      args.hostId,
      matchOptions
    )
    const removedIds =
      args.purgeRemovedWorktrees === false
        ? []
        : getRemovedWorktreeIdsAfterAuthoritativeScan(
            s,
            args.repoId,
            args.refresh.result,
            args.hostId
          )
    authoritativelyRemovedIds = removedIds
    if (args.refresh.result.authoritative) {
      authoritativelySeenIds = args.refresh.result.worktrees.map((worktree) => worktree.id)
    }
    const worktreesChanged = !catalogRowsEqual(s.worktreesByRepo[args.repoId], mergedWorktrees)
    const versionPatch = appliedWorktreeCatalogVersionPatch(
      s,
      args.repoId,
      args.hostId,
      args.refresh.result.catalogVersion
    )
    if (
      !worktreesChanged &&
      !detectedChanged &&
      removedIds.length === 0 &&
      Object.keys(versionPatch).length === 0 &&
      !authorityPatch
    ) {
      return s
    }
    return {
      ...versionPatch,
      ...authorityPatch,
      ...(worktreesChanged
        ? {
            worktreesByRepo: withFetchedWorktrees(s.worktreesByRepo, args.repoId, mergedWorktrees),
            // Why: an order save re-reads as a sortOrder-only change; re-sorting on it would schedule the next save (#27268).
            ...(worktreesDifferOnlyInSortOrder(s.worktreesByRepo[args.repoId], mergedWorktrees)
              ? { sortOrderEpoch: s.sortOrderEpoch + 1 }
              : { sortEpoch: s.sortEpoch + 1 })
          }
        : {}),
      ...detectedPatch,
      ...(removedIds.length > 0
        ? buildWorktreePurgeState(
            s,
            removedIds.map((id) => hostWorktreeTarget({ id, hostId: args.hostId })),
            changedPaneKeys
          )
        : {})
    }
  })
  if (decision.outcome === 'applied') {
    retireNotices?.(get())
    // Why: applied outside the updater so a repeated updater call cannot double-apply the removal memory.
    forgetAuthoritativelyRemovedWorktrees(args.hostId, authoritativelySeenIds)
    rememberAuthoritativelyRemovedWorktrees(args.hostId, authoritativelyRemovedIds)
    // Retire metadata only on real scans; legacy session-fallback claims authority but truncates/filter rows, so omissions prove no deletion.
    forgetPersistedWorktreeMetaForRemovals(
      args.repoId,
      args.hostId,
      args.refresh.result.source === 'git' ? authoritativelyRemovedIds : []
    )
  }
  return decision.outcome
}
