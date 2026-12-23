import { AsyncLocalStorage } from 'node:async_hooks'
import {
  parseWslUncPath,
  toWindowsWslUncPath,
  wslHostMovableDistroOfPath,
  wslUncPathSubject,
  type WslUncPathSubject
} from '../../../shared/file-access/wsl-paths'
import { wslMappedDrivePathToShare } from '../../../shared/wsl-move/wsl-mapped-drive-paths'
import { wslMappedDriveLastKnownWslShare } from '../filesystem/wsl-mapped-drive-last-known-read'
import { splitWorktreeId, splitWorktreeIdForFilesystem } from '../../../shared/worktree/id'
import {
  WSL_BRIDGE_OFFLINE_CODE,
  wslBridgeOfflineMessage
} from '../../../shared/remote-runtime/wsl-hosts/wsl-distro-not-running-refusal'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../shared/execution-host/execution-host'

import type { Repo } from '../../../shared/repository/repo-types'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import type { ProjectGroup } from '../../../shared/project/groups/project-group-types'
import { resolveFolderWorkspaceRowHost } from '../../../shared/folder-workspaces/folder-workspace-execution-host'
import { wslBridgeOffline } from './wsl-bridge-offline-policy'

let projectRoots: (() => readonly WslBridgeOfflineRoot[]) | null = null
let cachedRoots: { at: number; keys: readonly RootKey[] } | null = null
// Coalesces catalog walks: a burst of refusals (a scan, a status poll) reads the catalog once.
const ROOTS_TTL_MS = 2_000

/**
 * The local project folders (repos, their worktrees, folder workspaces) the offline state covers.
 * Other distro paths, e.g. an agent home a C:\ project's WSL runtime uses, stay reachable.
 */
export function setWslBridgeOfflineProjectRoots(
  source: (() => readonly WslBridgeOfflineRoot[]) | null
): void {
  projectRoots = source
  cachedRoots = null
}

/** The saved rows the offline state reads its roots from; an SSH or host row is never local. */
type WslBridgeOfflineCatalog = {
  getRepos: () => Repo[]
  getFolderWorkspaces: () => FolderWorkspace[]
  getProjectGroups: () => ProjectGroup[]
  getAllWorktreeMeta: () => Readonly<Record<string, unknown>>
}

/** A covered folder; `driveProject` marks a Windows-drive project's worktree inside a distro. */
export type WslBridgeOfflineRoot = string | { path: string; driveProject: true }

/** Local repos and folder workspaces, and the worktrees of those repos. */
export function wslBridgeOfflineProjectRoots(
  catalog: WslBridgeOfflineCatalog
): WslBridgeOfflineRoot[] {
  const state = {
    repos: catalog.getRepos(),
    projectGroups: catalog.getProjectGroups(),
    folderWorkspaces: catalog.getFolderWorkspaces()
  }
  const repos = state.repos.filter(
    (repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
  )
  const repoIds = new Set(repos.flatMap((repo) => (repo.id ? [repo.id] : [])))
  // A drive project's own folder isn't a bridge path; only its worktrees inside a distro are.
  const driveRepoIds = new Set(
    repos.flatMap((repo) => (repo.id && !bridgeDistroOf(repo.path) ? [repo.id] : []))
  )
  const worktrees = Object.entries(catalog.getAllWorktreeMeta()).flatMap(
    ([id, meta]): WslBridgeOfflineRoot[] => {
      const parsed = splitWorktreeId(id)
      if (!parsed || !repoIds.has(parsed.repoId)) {
        return []
      }
      // A Task Folder's root holds its members beside the anchor; it is offline only with its owner.
      const owner = splitWorktreeIdForFilesystem(id)?.worktreePath
      const taskRoot = owner && bridgeDistroOf(owner) ? taskFolderRootOf(meta) : null
      const paths = taskRoot ? [parsed.worktreePath, taskRoot] : [parsed.worktreePath]
      return driveRepoIds.has(parsed.repoId)
        ? paths.map((path) => ({ path, driveProject: true }))
        : paths
    }
  )
  const folders = state.folderWorkspaces
    .filter((folder) => resolveFolderWorkspaceRowHost(state, folder).kind === 'local')
    .map((folder) => folder.folderPath)
  return [...repos.map((repo) => repo.path), ...folders, ...worktrees]
}

function taskFolderRootOf(meta: unknown): string | null {
  const root =
    meta && typeof meta === 'object' && 'taskFolderRoot' in meta ? meta.taskFolderRoot : null
  return typeof root === 'string' && root.trim() ? root : null
}

const moveScope = new AsyncLocalStorage<{ distro: string; active: boolean }>()

// Detached work must lose its exemption as soon as the move settles.
export async function runAsWslBridgeMove<T>(distro: string, work: () => Promise<T>): Promise<T> {
  const scope = { distro: distro.toLowerCase(), active: true }
  try {
    return await moveScope.run(scope, work)
  } finally {
    scope.active = false
  }
}

function pathKey(path: string): string {
  // `\\wsl$` and `\\wsl.localhost`, in any case, name the same share: one key for both.
  const unc = parseWslUncPath(path)
  const spelled = unc ? toWindowsWslUncPath(unc.linuxPath, unc.distro) : path
  return spelled.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

/**
 * An offline project's distro; `drive` for a Windows drive seen through it, opened at its drive
 * path; `driveProject` for a Windows-drive project's worktree inside the distro, which no move takes.
 */
export type WslBridgeOfflineSubject = WslUncPathSubject & { driveProject?: true }

/**
 * The distro reaching `path` through the bridge: a `\\wsl.localhost` path (a Windows drive seen
 * through WSL too), or a drive letter whose last known answer maps into the distro's own filesystem
 * (never read here).
 */
function bridgeDistroOf(path: string): (WslBridgeOfflineSubject & { key: string }) | null {
  const unc = wslUncPathSubject(path)
  if (unc) {
    return { ...unc, key: pathKey(path) }
  }
  const letter = /^([A-Za-z]):[\\/]/.exec(path)?.[1]
  const share = letter ? wslMappedDriveLastKnownWslShare(letter) : null
  const shared = letter && share ? wslMappedDrivePathToShare(path, { letter, share }) : null
  const distro = shared ? wslHostMovableDistroOfPath(shared) : null
  return distro && shared ? { distro, drive: false, key: pathKey(shared) } : null
}

type RootKey = { key: string; drive: boolean; driveProject: boolean }

function rootKeys(): readonly RootKey[] {
  const now = performance.now()
  if (!cachedRoots || now - cachedRoots.at > ROOTS_TTL_MS) {
    let roots: readonly WslBridgeOfflineRoot[] = []
    try {
      roots = projectRoots?.() ?? []
    } catch {
      // An unreadable catalog covers nothing; the bridge's own gates still apply.
    }
    cachedRoots = {
      at: now,
      keys: roots.flatMap((root) => {
        const path = typeof root === 'string' ? root : root.path
        const bridge = bridgeDistroOf(path)
        const driveProject = typeof root !== 'string' && root.driveProject
        return bridge ? [{ key: bridge.key, drive: bridge.drive, driveProject }] : []
      })
    }
  }
  return cachedRoots.keys
}

/** Set when `path` sits in a local bridge project while the bridge is offline, else null. */
export function wslBridgeOfflineSubjectOfPath(
  path: string | null | undefined
): WslBridgeOfflineSubject | null {
  if (!path || process.platform !== 'win32' || !wslBridgeOffline()) {
    return null
  }
  const bridge = bridgeDistroOf(path)
  if (!bridge) {
    return null
  }
  const move = moveScope.getStore()
  if (move?.active && move.distro === bridge.distro.toLowerCase()) {
    return null
  }
  const { key } = bridge
  // A drive path inside a distro-root project stays uncovered, as before drive rows went offline.
  const covering = rootKeys().filter(
    (root) => root.drive === bridge.drive && (key === root.key || key.startsWith(`${root.key}\\`))
  )
  if (covering.length === 0) {
    return null
  }
  // A bridge project's own root wins: its way back is a move, which a drive project's isn't.
  return covering.every((root) => root.driveProject)
    ? { distro: bridge.distro, drive: bridge.drive, driveProject: true }
    : { distro: bridge.distro, drive: bridge.drive }
}

/**
 * A local bridge project while the bridge is offline. Its own kind, not a stopped distro: no act
 * lifts it, so nothing offers to start the distro or waits for it to run.
 */
export class WslBridgeOfflineError extends Error {
  readonly code = WSL_BRIDGE_OFFLINE_CODE

  constructor(
    readonly distro: string,
    readonly drive = false,
    readonly driveProject = false
  ) {
    super(wslBridgeOfflineMessage(distro, drive, driveProject))
    this.name = 'WslBridgeOfflineError'
  }
}

/** Refuses any touch of a local bridge project while the bridge is offline, user act or not. */
export function assertWslBridgePathOnline(path: string | null | undefined): void {
  const subject = wslBridgeOfflineSubjectOfPath(path)
  if (subject) {
    throw new WslBridgeOfflineError(subject.distro, subject.drive, subject.driveProject)
  }
}
