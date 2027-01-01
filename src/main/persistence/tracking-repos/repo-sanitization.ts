import type { RepoProjectHostSetupMethod } from '../../../shared/project/project-types'
import type { Repo } from '../../../shared/repository/repo-types'
import { editorFormatterSchema } from '../../../shared/editor/formatting/editor-formatter'
import type { GitRemoteIdentity } from '../../../shared/git/remotes/git-remote-identity'
import { normalizeRepoBadgeColor } from '../../../shared/repository/appearance/repo-badge-color'
import { sanitizeRepoIcon } from '../../../shared/repository/appearance/repo-icon'
import type { GhAccountBinding } from '../../../shared/github/accounts/account-binding'
import { normalizeJiraProjectReference } from '../../../shared/jira/jira-project-reference'

import { sanitizeAgentWorkspaceTrustDecision } from '../../../shared/agent-launch/permissions/agent-workspace-trust-decision'
import { sanitizeRepoVisibilityUpdates } from '../../../shared/repository/repo-update-sanitizers'

export function sanitizeRepoUpstream(value: unknown): Repo['upstream'] | undefined {
  if (value === undefined) {
    return undefined
  }
  if (value === null) {
    return null
  }
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const candidate = value as { owner?: unknown; repo?: unknown; host?: unknown }
  const owner = typeof candidate.owner === 'string' ? candidate.owner.trim() : ''
  const repo = typeof candidate.repo === 'string' ? candidate.repo.trim() : ''
  if (!owner || !repo) {
    return undefined
  }
  // Preserve upstream host identity to distinguish GHES forks from same-named github.com repos.
  const host = typeof candidate.host === 'string' ? candidate.host.trim() : ''
  return host ? { owner, repo, host } : { owner, repo }
}

export function sanitizeGitRemoteIdentity(value: unknown): GitRemoteIdentity | null | undefined {
  // Null means resolved with no usable remote; absence means identity probing is pending.
  if (value === null) {
    return null
  }
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const candidate = value as {
    canonicalKey?: unknown
    remoteName?: unknown
    remoteUrl?: unknown
  }
  const canonicalKey =
    typeof candidate.canonicalKey === 'string' ? candidate.canonicalKey.trim() : ''
  const remoteName = typeof candidate.remoteName === 'string' ? candidate.remoteName.trim() : ''
  const remoteUrl = typeof candidate.remoteUrl === 'string' ? candidate.remoteUrl.trim() : ''
  return canonicalKey && remoteName && remoteUrl
    ? { canonicalKey, remoteName, remoteUrl }
    : undefined
}

export function sanitizeRepoProjectHostSetupMethod(
  value: unknown
): RepoProjectHostSetupMethod | undefined {
  return value === 'imported-existing-folder' || value === 'cloned' ? value : undefined
}

export function sanitizeForkSyncMode(value: unknown): Repo['forkSyncMode'] | undefined {
  return value === 'ask' || value === 'safe-auto' || value === 'off' ? value : undefined
}

type SanitizableRepoUpdates = Partial<
  Pick<
    Repo,
    | 'badgeColor'
    | 'editorFormatter'
    | 'repoIcon'
    | 'upstream'
    | 'gitRemoteIdentity'
    | 'worktreeBasePath'
    | 'projectHostSetupMethod'
    | 'forkSyncMode'
    | 'agentWorkspaceTrust'
    | 'defaultJiraProject'
    | 'customWorktreeVisibilitySources'
    | 'worktreeVisibilitySourcePreferences'
  >
> & {
  ghAccount?: GhAccountBinding | null
  browserProfileId?: string | null
}

function normalizeField<K extends keyof SanitizableRepoUpdates>(
  updates: SanitizableRepoUpdates,
  key: K,
  normalize: (value: SanitizableRepoUpdates[K]) => SanitizableRepoUpdates[K]
): void {
  if (!(key in updates)) {
    return
  }
  const value = normalize(updates[key])
  if (value === undefined) {
    delete updates[key]
  } else {
    updates[key] = value
  }
}

export function sanitizeRepoUpdatesForPersistence<T extends SanitizableRepoUpdates>(updates: T): T {
  const sanitized = { ...updates }
  if ('editorFormatter' in sanitized && sanitized.editorFormatter !== undefined) {
    sanitized.editorFormatter = editorFormatterSchema.parse(sanitized.editorFormatter)
  }
  normalizeField(sanitized, 'defaultJiraProject', normalizeJiraProjectReference)
  normalizeField(sanitized, 'badgeColor', (value) => normalizeRepoBadgeColor(value) || undefined)
  normalizeField(sanitized, 'repoIcon', sanitizeRepoIcon)
  // Preserve explicit null markers; discard only malformed values.
  normalizeField(sanitized, 'upstream', sanitizeRepoUpstream)
  normalizeField(sanitized, 'gitRemoteIdentity', sanitizeGitRemoteIdentity)
  if ('worktreeBasePath' in sanitized && sanitized.worktreeBasePath !== undefined) {
    if (typeof sanitized.worktreeBasePath === 'string') {
      sanitized.worktreeBasePath = sanitized.worktreeBasePath.trim() || undefined
    } else {
      delete sanitized.worktreeBasePath
    }
  }
  normalizeField(sanitized, 'projectHostSetupMethod', sanitizeRepoProjectHostSetupMethod)
  normalizeField(sanitized, 'forkSyncMode', sanitizeForkSyncMode)
  normalizeField(sanitized, 'agentWorkspaceTrust', sanitizeAgentWorkspaceTrustDecision)
  if (
    'browserProfileId' in sanitized &&
    sanitized.browserProfileId != null &&
    (typeof sanitized.browserProfileId !== 'string' || !sanitized.browserProfileId.trim())
  ) {
    delete sanitized.browserProfileId
  }
  return sanitizeRepoVisibilityUpdates(sanitized)
}
