import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { TerminalTab } from '../../../../shared/workspace-layout/terminal-tab-types'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import {
  collectLocalWindowsKeyNormalizationOptions,
  normalizeLocalWindowsWorkspaceSessionKeys,
  resolveCanonicalLocalWindowsWorktreeId
} from '../../../persistence/restoring-sessions/windows-worktree-key-normalization'

/** Fold legacy local Windows backslash session keys before headless hydration so split `D:\...`
 *  `tabGroups`/`unifiedTabs` merge into the canonical `D:/...` snapshot instead of spawning ghosts. */
export function normalizeLocalHydrationSessionTarget(args: {
  session: WorkspaceSessionState
  worktreeId: string | undefined
  tryGetHostId: (worktreeId: string) => ExecutionHostId | null
  repos: readonly Repo[] | undefined
}): {
  session: WorkspaceSessionState
  worktreeId: string | undefined
  entries: readonly (readonly [string, TerminalTab[]])[]
} {
  const targetHostId = args.worktreeId ? args.tryGetHostId(args.worktreeId) : null
  const isLocal =
    args.worktreeId === undefined ||
    targetHostId === null ||
    targetHostId === LOCAL_EXECUTION_HOST_ID
  let session = args.session
  let worktreeId = args.worktreeId
  if (isLocal) {
    const options = collectLocalWindowsKeyNormalizationOptions(args.repos)
    const normalized = normalizeLocalWindowsWorkspaceSessionKeys(args.session, options)
    session = normalized.session
    if (args.worktreeId !== undefined) {
      worktreeId = resolveCanonicalLocalWindowsWorktreeId(
        args.worktreeId,
        options,
        normalized.canonicalByIdentity
      )
    }
  }
  // A worktree whose only tabs are editors has no tabsByWorktree key.
  const entries =
    worktreeId !== undefined
      ? ([[worktreeId, session.tabsByWorktree[worktreeId] ?? []]] as const)
      : [
          ...new Set([
            ...Object.keys(session.tabsByWorktree ?? {}),
            ...Object.keys(session.openFilesByWorktree ?? {}),
            ...Object.keys(session.tabGroups ?? {})
          ])
        ].map((id) => [id, session.tabsByWorktree?.[id] ?? []] as const)
  return { session, worktreeId, entries }
}
