import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../shared/execution-host/execution-host'
import type { Repo } from '../../../shared/repository/repo-types'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import type { WorkspaceSessionState } from '../../../shared/workspace-session/workspace-session-state-types'
import {
  getExecutionHostIdFromWorktreeHostIdentity,
  getWorktreeIdFromHostIdentity,
  isWorktreeHostIdentity
} from '../../../shared/worktree/host-qualified-identity'
import {
  composeWorktreeId,
  getRepoIdFromWorktreeId,
  normalizeWindowsDriveWorktreeId,
  worktreeIdentityKey
} from '../../../shared/worktree/id'
import { foldWorktreeSessionDestinationWithGroupRemap } from '../tracking-repos/worktree-identity-session-merge'
import { migrateWorkspaceSessionWorktreeIdentity } from '../tracking-repos/worktree-identity-session-migration'

export type LocalWindowsKeyNormalizationOptions = {
  skipRepoIds?: ReadonlySet<string>
  keepExactIds?: ReadonlySet<string>
}

export type NormalizedLocalWindowsWorkspaceSession = {
  session: WorkspaceSessionState
  foldedGroupRemap: Map<string, Map<string, string>>
  canonicalByIdentity: Map<string, string>
  changed: boolean
}

const SESSION_WORKTREE_RECORD_FIELDS = [
  'tabsByWorktree',
  'openFilesByWorktree',
  'activeFileIdByWorktree',
  'browserTabsByWorktree',
  'activeBrowserTabIdByWorktree',
  'clientHostedBrowserPagesByWorktree',
  'activeTabTypeByWorktree',
  'activeTabIdByWorktree',
  'unifiedTabs',
  'tabGroups',
  'tabGroupLayouts',
  'activeGroupIdByWorktree',
  'defaultTerminalTabsAppliedByWorktreeId',
  'lastVisitedAtByWorktreeId'
] as const satisfies readonly (keyof WorkspaceSessionState)[]

export function collectLocalWindowsKeyNormalizationOptions(
  repos: readonly Repo[] | undefined
): LocalWindowsKeyNormalizationOptions {
  if (!repos || repos.length === 0) {
    return {}
  }
  const skipRepoIds = new Set<string>()
  const keepExactIds = new Set<string>()
  for (const repo of repos) {
    if (getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID) {
      skipRepoIds.add(repo.id)
    } else if (repo.folderUpgradeGitRootPath) {
      keepExactIds.add(composeWorktreeId(repo.id, repo.path))
    }
  }
  return {
    ...(skipRepoIds.size > 0 ? { skipRepoIds } : {}),
    ...(keepExactIds.size > 0 ? { keepExactIds } : {})
  }
}

function unwrapLocalWorktreeKey(rawKey: string): string | null {
  if (isWorktreeHostIdentity(rawKey)) {
    const hostId = getExecutionHostIdFromWorktreeHostIdentity(rawKey)
    if (hostId !== LOCAL_EXECUTION_HOST_ID) {
      return null
    }
    rawKey = getWorktreeIdFromHostIdentity(rawKey)
  }
  const scope = parseWorkspaceKey(rawKey)
  if (scope?.type === 'folder') {
    return null
  }
  return scope?.type === 'worktree' ? scope.worktreeId : rawKey
}

export function resolveCanonicalLocalWindowsWorktreeId(
  worktreeId: string,
  options?: LocalWindowsKeyNormalizationOptions,
  canonicalByIdentity?: ReadonlyMap<string, string>
): string {
  if (
    options?.keepExactIds?.has(worktreeId) ||
    options?.skipRepoIds?.has(getRepoIdFromWorktreeId(worktreeId))
  ) {
    return worktreeId
  }
  const normalized = normalizeWindowsDriveWorktreeId(worktreeId)
  if (normalized === worktreeId) {
    return worktreeId
  }
  return canonicalByIdentity?.get(worktreeIdentityKey(worktreeId)) ?? normalized
}

function collectSessionCandidateKeys(session: WorkspaceSessionState): string[] {
  const keys: string[] = []
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the worktree-keyed record fields listed above are inspected.
  const view = session as unknown as Readonly<Record<string, Record<string, unknown> | undefined>>
  for (const field of SESSION_WORKTREE_RECORD_FIELDS) {
    const record = view[field]
    if (record) {
      for (const key of Object.keys(record)) {
        keys.push(key)
      }
    }
  }
  if (session.activeWorktreeId) {
    keys.push(session.activeWorktreeId)
  }
  if (session.activeWorkspaceKey) {
    keys.push(session.activeWorkspaceKey)
  }
  for (const id of session.activeWorktreeIdsOnShutdown ?? []) {
    keys.push(id)
  }
  return keys
}

/** Fold local Windows backslash worktree keys (`repo::D:\...`) into canonical forward-slash keys
 *  across a local `WorkspaceSessionState`, preserving every tab, layout, and group without loss. */
export function normalizeLocalWindowsWorkspaceSessionKeys(
  session: WorkspaceSessionState,
  options?: LocalWindowsKeyNormalizationOptions
): NormalizedLocalWindowsWorkspaceSession {
  const rawKeys = collectSessionCandidateKeys(session)
  const foldedGroupRemap = new Map<string, Map<string, string>>()
  const canonicalByIdentity = new Map<string, string>()
  if (!rawKeys.some((key) => key.includes('\\'))) {
    return { session, foldedGroupRemap, canonicalByIdentity, changed: false }
  }
  const backslashIds = new Set<string>()
  for (const rawKey of rawKeys) {
    const worktreeId = unwrapLocalWorktreeKey(rawKey)
    if (!worktreeId) {
      continue
    }
    if (
      options?.keepExactIds?.has(worktreeId) ||
      options?.skipRepoIds?.has(getRepoIdFromWorktreeId(worktreeId))
    ) {
      continue
    }
    const normalized = normalizeWindowsDriveWorktreeId(worktreeId)
    if (normalized === worktreeId) {
      const identity = worktreeIdentityKey(worktreeId)
      if (!canonicalByIdentity.has(identity)) {
        canonicalByIdentity.set(identity, worktreeId)
      }
    } else {
      backslashIds.add(worktreeId)
    }
  }
  if (backslashIds.size === 0) {
    return { session, foldedGroupRemap, canonicalByIdentity, changed: false }
  }
  let current = session
  let changed = false
  for (const oldWorktreeId of [...backslashIds].sort()) {
    const identity = worktreeIdentityKey(oldWorktreeId)
    const newWorktreeId =
      canonicalByIdentity.get(identity) ?? normalizeWindowsDriveWorktreeId(oldWorktreeId)
    canonicalByIdentity.set(identity, newWorktreeId)
    if (oldWorktreeId === newWorktreeId) {
      continue
    }
    const folded = foldWorktreeSessionDestinationWithGroupRemap(
      current,
      oldWorktreeId,
      newWorktreeId
    )
    if (folded && folded.foldedGroupRemap.size > 0) {
      let remap = foldedGroupRemap.get(newWorktreeId)
      if (!remap) {
        remap = new Map()
        foldedGroupRemap.set(newWorktreeId, remap)
      }
      for (const [orphanId, targetId] of folded.foldedGroupRemap) {
        remap.set(orphanId, targetId)
      }
    }
    const migrated =
      migrateWorkspaceSessionWorktreeIdentity(
        folded?.session ?? current,
        oldWorktreeId,
        newWorktreeId
      ) ?? folded?.session
    if (migrated) {
      current = migrated
      changed = true
    }
  }
  return { session: current, foldedGroupRemap, canonicalByIdentity, changed }
}
