import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { sanitizeRepoIcon } from '../../../../shared/repository/appearance/repo-icon'
import { normalizeRepoBadgeColor } from '../../../../shared/repository/appearance/repo-badge-color'
import { normalizeJiraProjectReference } from '../../../../shared/jira/jira-project-reference'
import { sanitizeAgentWorkspaceTrustDecision } from '../../../../shared/agent-launch/permissions/agent-workspace-trust-decision'
import { findRepoForHost, isSameRepoTarget, repoMatchesHostIdentity } from './repo-host-identity'
import { getRepoHostIdentityForParts } from '../../../../shared/repository/repo-host-identity'
import { callRuntimeRpc } from '../../runtime/rpc/calls/runtime-rpc-call'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { sanitizeRepoVisibilityUpdates } from '../../../../shared/repository/repo-update-sanitizers'
import type { RepoSlice, RepoUpdate } from './repo-state'
import { adoptFromEndpoint } from '../host-catalog/endpoint-catalog-adoption'
import { getProjectSetupRuntimeTarget } from '../projects/project-host-routing'
import { mergeProjectCompatibilityForHostRepoChange } from './repo-catalog-identity'

export function sanitizeRepoUpdate(updates: RepoUpdate): RepoUpdate {
  const sanitized = { ...updates }
  if ('defaultJiraProject' in sanitized) {
    const reference = normalizeJiraProjectReference(sanitized.defaultJiraProject)
    if (reference === undefined) {
      delete sanitized.defaultJiraProject
    } else {
      sanitized.defaultJiraProject = reference
    }
  }
  if ('badgeColor' in sanitized) {
    const badgeColor = normalizeRepoBadgeColor(sanitized.badgeColor)
    if (!badgeColor) {
      delete sanitized.badgeColor
    } else {
      sanitized.badgeColor = badgeColor
    }
  }
  if ('repoIcon' in sanitized) {
    const repoIcon = sanitizeRepoIcon(sanitized.repoIcon)
    if (repoIcon === undefined) {
      delete sanitized.repoIcon
    } else {
      sanitized.repoIcon = repoIcon
    }
  }
  if ('worktreeBasePath' in sanitized && sanitized.worktreeBasePath !== undefined) {
    sanitized.worktreeBasePath = sanitized.worktreeBasePath.trim() || undefined
  }
  if (
    'forkSyncMode' in sanitized &&
    sanitized.forkSyncMode !== undefined &&
    sanitized.forkSyncMode !== 'ask' &&
    sanitized.forkSyncMode !== 'safe-auto' &&
    sanitized.forkSyncMode !== 'off'
  ) {
    delete sanitized.forkSyncMode
  }
  if (
    'agentWorkspaceTrust' in sanitized &&
    sanitizeAgentWorkspaceTrustDecision(sanitized.agentWorkspaceTrust) === undefined
  ) {
    delete sanitized.agentWorkspaceTrust
  }
  return sanitizeRepoVisibilityUpdates(sanitized)
}

export const updateRepoChainsByStore = new WeakMap<() => AppState, Map<string, Promise<boolean>>>()

export function getRepoUpdateChains(get: () => AppState): Map<string, Promise<boolean>> {
  let chains = updateRepoChainsByStore.get(get)
  if (!chains) {
    chains = new Map<string, Promise<boolean>>()
    updateRepoChainsByStore.set(get, chains)
  }
  return chains
}

export function createRepoUpdateActions(
  set: Parameters<StateCreator<AppState>>[0],
  get: Parameters<StateCreator<AppState>>[1]
): Pick<RepoSlice, 'updateRepo'> {
  return {
    updateRepo: async (projectId, updates, options) => {
      const updateRepoChains = getRepoUpdateChains(get)
      // Why: pass options.hostId so a duplicate repo id across hosts resolves to the intended row, not the settings-focused fallback.
      const ownerRepo = findRepoForHost(get().repos, projectId, {
        settings: get().settings,
        hostId: options?.hostId
      })
      if (!ownerRepo) {
        return false
      }
      // Why: an explicit hostId is authoritative; route to that host's target rather than the currently-focused runtime.
      const ownerHasExplicitHost = Boolean(
        options?.hostId || ownerRepo.executionHostId?.trim() || ownerRepo.connectionId?.trim()
      )
      // Why: a row with no stamp is this app's own; ingest stamps every server row.
      const ownerHostId = getRepoExecutionHostId(ownerRepo)
      const ownerTarget = getProjectSetupRuntimeTarget(ownerHostId)
      const updateChainKey = getRepoHostIdentityForParts(projectId, ownerHostId)
      const applyRepoUpdate = async () => {
        if (options?.expectedRepo) {
          // A paired server accepts only a bare repo ID. Refuse ambiguous or replaced registrations.
          const matches = get().repos.filter((r) =>
            repoMatchesHostIdentity(r, projectId, ownerHostId)
          )
          if (matches.length !== 1 || !isSameRepoTarget(matches[0], options.expectedRepo)) {
            return false
          }
        }
        // Why at dispatch: an earlier queued update (an account change) may legitimately replace the owner.
        const sourceOwner = get().githubSourceCollections?.capture(
          get().repos.find((r) => repoMatchesHostIdentity(r, projectId, ownerHostId)) ?? ownerRepo
        )
        try {
          const sanitizedUpdates = sanitizeRepoUpdate(updates)
          const target = ownerTarget
          const updatedRepo =
            target.kind === 'local'
              ? await window.api.repos.update({
                  repoId: projectId,
                  updates: sanitizedUpdates,
                  ...(ownerHasExplicitHost ? { hostId: ownerHostId } : {})
                })
              : (
                  await callRuntimeRpc<{ repo: Repo }>(
                    target,
                    'repo.update',
                    { repo: projectId, updates: sanitizedUpdates },
                    { timeoutMs: 15_000 }
                  )
                ).repo
          if (
            sanitizedUpdates.projectGroupOrder !== undefined &&
            (!updatedRepo ||
              (updatedRepo.projectGroupOrder ?? null) !== sanitizedUpdates.projectGroupOrder)
          ) {
            return false
          }
          // A host from before dictionaries drops the field and still answers with its row.
          if (
            sanitizedUpdates.dictationTerms !== undefined &&
            JSON.stringify(updatedRepo?.dictationTerms ?? []) !==
              JSON.stringify(sanitizedUpdates.dictationTerms)
          ) {
            return false
          }
          // A host from before hidden projects drops the field, which would otherwise read as hidden.
          if (
            sanitizedUpdates.hiddenAt !== undefined &&
            (updatedRepo?.hiddenAt ?? null) !== sanitizedUpdates.hiddenAt
          ) {
            return false
          }
          // A host from before per-repo browser profiles drops the field and still answers with its row.
          if (
            sanitizedUpdates.browserProfileId !== undefined &&
            (updatedRepo?.browserProfileId ?? null) !== sanitizedUpdates.browserProfileId
          ) {
            return false
          }
          set((s) => {
            const nextRepos = s.repos.map((r) => {
              const matchesOwner = ownerHasExplicitHost
                ? repoMatchesHostIdentity(r, projectId, ownerHostId)
                : repoMatchesHostIdentity(r, projectId, ownerHostId) || r === ownerRepo
              if (!matchesOwner) {
                return r
              }
              if (sourceOwner && !s.githubSourceCollections?.owns(sourceOwner)) {
                return r
              }
              if (updatedRepo) {
                return (
                  s.githubSourceCollections?.adopt(
                    adoptFromEndpoint(target, { kind: 'repo', row: updatedRepo })
                  ) ?? adoptFromEndpoint(target, { kind: 'repo', row: updatedRepo })
                )
              }
              let mergedRepo: Repo = r
              const {
                projectGroupOrder: _projectGroupOrder,
                sourceControlAi,
                externalWorktreeDiscoverySuppressedAt,
                hiddenAt,
                ghAccount,
                externalWorktreeVisibility,
                agentWorktreeVisibility,
                workspaceCleanupPolicy,
                browserProfileId,
                ...updatesWithoutClearSentinels
              } = sanitizedUpdates
              mergedRepo = { ...mergedRepo, ...updatesWithoutClearSentinels }
              for (const [field, value] of [
                ['sourceControlAi', sourceControlAi],
                ['externalWorktreeVisibility', externalWorktreeVisibility],
                ['agentWorktreeVisibility', agentWorktreeVisibility],
                ['externalWorktreeDiscoverySuppressedAt', externalWorktreeDiscoverySuppressedAt],
                ['hiddenAt', hiddenAt],
                ['ghAccount', ghAccount],
                ['workspaceCleanupPolicy', workspaceCleanupPolicy],
                ['browserProfileId', browserProfileId]
              ] as const) {
                if (value === null) {
                  delete mergedRepo[field]
                  if (field === 'externalWorktreeVisibility') {
                    mergedRepo.externalWorktreeVisibilityLegacy = false
                  }
                } else if (value !== undefined) {
                  mergedRepo = { ...mergedRepo, [field]: value }
                }
              }
              return s.githubSourceCollections?.adopt(mergedRepo) ?? mergedRepo
            })
            return {
              repos: nextRepos,
              ...mergeProjectCompatibilityForHostRepoChange({
                previous: { projects: s.projects, projectHostSetups: s.projectHostSetups },
                nextRepos,
                hostId: ownerHostId
              }),
              folderWorkspacePathStatuses: {}
            }
          })
          return true
        } catch (err) {
          console.error('Failed to update repo:', err)
          return false
        }
      }
      const previous = updateRepoChains.get(updateChainKey)
      // Persisted nested settings replace whole values; serialize per repo so slow replies cannot overwrite newer edits.
      const next = previous
        ? previous.catch(() => undefined).then(applyRepoUpdate)
        : applyRepoUpdate()
      updateRepoChains.set(updateChainKey, next)
      const cleanup = () => {
        if (updateRepoChains.get(updateChainKey) === next) {
          updateRepoChains.delete(updateChainKey)
        }
      }
      void next.then(cleanup, cleanup)
      return next
    }
  }
}
