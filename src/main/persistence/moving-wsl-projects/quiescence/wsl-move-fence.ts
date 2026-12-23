// Journal-backed fences survive older builds rewriting the profile; freeze quiesced sessions for downgrade.

import {
  type WslMoveCutover,
  type WslMoveCutoverPhase,
  WSL_MOVE_CUTOVER_PHASES
} from '../../../../shared/wsl-move/wsl-move-cutover'
import { scanWslMoveCutovers } from '../cutover-recovery/wsl-move-cutover-journal'
import { comparableWslPath } from '../manifest-scope/wsl-move-comparable-path'
import type { WslMappedDrive } from '../../../../shared/wsl-move/wsl-mapped-drive-paths'
import { normalizeWorkspaceSessionKeyToWorkspaceId } from '../../../../shared/workspace/identity/workspace-scope'
import { splitWorktreeIdForFilesystem } from '../../../../shared/worktree/id'

export type WslMoveScopeIds = {
  repoIds: ReadonlySet<string>
  folderWorkspaceIds: ReadonlySet<string>
}

export type WslMoveFenceState = {
  /** Read-only projects shown as Moving. */
  fenced: WslMoveScopeIds
  /** Retained for downgrade, hidden once the host owns them. */
  hidden: WslMoveScopeIds
  /** Preserve quiesced sessions through commit. */
  sessionFrozen: WslMoveScopeIds
  /** The fenced moves' folders, per distro and comparable, for a spawn that names no workspace. */
  fencedRoots: readonly WslMoveFencedRoots[]
  /** The distro whose host owns each hidden row, for the retained entry's label. */
  hostDistro: {
    repoIds: ReadonlyMap<string, string>
    folderWorkspaceIds: ReadonlyMap<string, string>
  }
}

export type WslMoveFencedRoots = {
  distro: string
  roots: readonly string[]
  /** The move's mapped drives, from its cutover: a spawn in `W:\x` names a fenced folder too. */
  mappedDrives?: readonly WslMappedDrive[]
}

/**
 * What a Windows-drive conversion journal record contributes to the fence; structural, so the
 * conversion journal (when it lands) passes its rows without this file importing it.
 */
export type WslMoveFencingDriveConversion = {
  phase: string
  distro: string
  repoIds: readonly string[]
  folderWorkspaceIds: readonly string[]
  /** The converting projects' folders, as UNC paths, for a spawn that names no workspace. */
  rootPaths: readonly string[]
}

const phaseIndex = (phase: WslMoveCutoverPhase): number => WSL_MOVE_CUTOVER_PHASES.indexOf(phase)
const FENCED_FROM = phaseIndex('source-fenced')
const HIDDEN_FROM = phaseIndex('destination-committed')
// Sleep writes session state after source-fenced, so freeze only after quiesce.
const SESSION_FROZEN_FROM = phaseIndex('quiesced')

/** Unreadable journals force callers to fence every WSL project. */
export function resolveWslMoveFence(
  userDataPath: string,
  driveUncConversions: readonly WslMoveFencingDriveConversion[] = []
): WslMoveFenceState {
  return withWslDriveUncConversions(
    wslMoveFenceFromCutovers(scanWslMoveCutovers(userDataPath)),
    driveUncConversions
  )
}

/**
 * A Windows-drive conversion fences its projects from the pause until the next startup rewrites
 * them: a terminal started in between would keep the old worktree id. After the profile rewrite
 * the projects are ordinary again, even while another store retries.
 */
export function withWslDriveUncConversions(
  fence: WslMoveFenceState,
  conversions: readonly WslMoveFencingDriveConversion[]
): WslMoveFenceState {
  const pending = conversions.filter((conversion) => conversion.phase === 'prepared')
  if (pending.length === 0) {
    return fence
  }
  const fenced = {
    repoIds: new Set([...fence.fenced.repoIds, ...pending.flatMap((entry) => entry.repoIds)]),
    folderWorkspaceIds: new Set([
      ...fence.fenced.folderWorkspaceIds,
      ...pending.flatMap((entry) => entry.folderWorkspaceIds)
    ])
  }
  const fencedRoots = [
    ...fence.fencedRoots,
    ...pending.map(({ distro, rootPaths }) => ({
      distro,
      roots: rootPaths.flatMap((root) => comparableWslPath(root, distro) ?? [])
    }))
  ]
  return { ...fence, fenced, fencedRoots }
}

export function wslMoveFenceFromCutovers(
  cutovers: readonly Readonly<WslMoveCutover>[]
): WslMoveFenceState {
  const fenced = { repoIds: new Set<string>(), folderWorkspaceIds: new Set<string>() }
  const hidden = { repoIds: new Set<string>(), folderWorkspaceIds: new Set<string>() }
  const sessionFrozen = { repoIds: new Set<string>(), folderWorkspaceIds: new Set<string>() }
  const hostDistro = {
    repoIds: new Map<string, string>(),
    folderWorkspaceIds: new Map<string, string>()
  }
  const fencedRoots: WslMoveFencedRoots[] = []
  for (const cutover of cutovers) {
    const index = phaseIndex(cutover.phase)
    const target = index >= HIDDEN_FROM ? hidden : index >= FENCED_FROM ? fenced : null
    if (!target) {
      continue
    }
    addScope(target, cutover)
    if (target === fenced) {
      fencedRoots.push(fencedRootsOf(cutover))
    }
    if (target === hidden) {
      const { distro } = cutover.manifest.source
      const { repoIds, folderWorkspaceIds } = wslMoveCutoverScope(cutover)
      repoIds.forEach((id) => hostDistro.repoIds.set(id, distro))
      folderWorkspaceIds.forEach((id) => hostDistro.folderWorkspaceIds.set(id, distro))
    }
    // Keep retained sessions frozen even after the destination commits.
    if (index >= SESSION_FROZEN_FROM) {
      addScope(sessionFrozen, cutover)
    }
  }
  return { fenced, hidden, sessionFrozen, hostDistro, fencedRoots }
}

function fencedRootsOf(cutover: Readonly<WslMoveCutover>): WslMoveFencedRoots {
  const { distro } = cutover.manifest.source
  const roots = wslMoveScopeRootPaths(cutover.manifest).flatMap(
    (root) => comparableWslPath(root, distro) ?? []
  )
  return cutover.mappedDrives?.length
    ? { distro, roots, mappedDrives: cutover.mappedDrives }
    : { distro, roots }
}

function addScope(
  target: { repoIds: Set<string>; folderWorkspaceIds: Set<string> },
  cutover: Readonly<WslMoveCutover>
): void {
  const { repoIds, folderWorkspaceIds } = wslMoveCutoverScope(cutover)
  for (const id of repoIds) {
    target.repoIds.add(id)
  }
  for (const id of folderWorkspaceIds) {
    target.folderWorkspaceIds.add(id)
  }
}

// The projects a move still holds, straight from its manifest's scope.
function wslMoveCutoverScope(cutover: Pick<WslMoveCutover, 'manifest'>): {
  repoIds: string[]
  folderWorkspaceIds: string[]
} {
  return {
    repoIds: [...cutover.manifest.source.scopeRepoIds],
    folderWorkspaceIds: [...cutover.manifest.source.scopeFolderWorkspaceIds]
  }
}

/**
 * The host (Linux) directories a committed WSL move took, as its manifest names them: each moved
 * repo and folder, and every worktree the move carried meta, lineage or a session for. A store
 * keyed by a bare file path uses them to tell a moved project's file from another in the distro.
 */
function wslMoveScopeRootPaths(manifest: Pick<WslMoveCutover['manifest'], 'payload'>): string[] {
  const { payload } = manifest
  const dormant = payload.dormantState
  const worktreeIds = [
    ...(dormant?.worktreeMeta ?? []).map((entry) => entry.worktreeId),
    ...(dormant?.worktreeLineage ?? []).map((entry) => entry.worktreeId),
    ...Object.keys(dormant?.workspaceSession?.unifiedTabs ?? {}).map(
      normalizeWorkspaceSessionKeyToWorkspaceId
    )
  ]
  const roots = new Set<string>([
    ...payload.repositories.map((repo) => repo.path),
    ...payload.folderWorkspaces.map((folder) => folder.folderPath),
    ...worktreeIds.flatMap((id) => splitWorktreeIdForFilesystem(id)?.worktreePath ?? [])
  ])
  // The payload is already in the host's form; anything else is not a moved project's root.
  return [...roots].filter((root) => root.startsWith('/') && root !== '/')
}
