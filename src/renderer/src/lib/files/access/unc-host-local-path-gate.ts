import { isPathInsideOrEqual } from '../../../../../shared/file-access/cross-platform-path'
import { isLocalExecutionHost } from '../../../../../shared/execution-host/execution-host'
import { resolveWorktreeExecutionHost } from '../../../../../shared/execution-host/worktree-execution-host-resolution'
import { resolveFolderWorkspaceRowHost } from '../../../../../shared/folder-workspaces/folder-workspace-execution-host'
import { getIndexedRepoExecutionHostLookup } from '@/lib/workspace/ownership/repo-owner-index'
import {
  extractUncShareHost,
  isDeviceNamespaceUncPath
} from '../../../../../shared/file-access/unc-host'
import { parseWslUncPath } from '../../../../../shared/file-access/wsl-paths'
import { isWindowsUserAgent } from '@/app-shell/platform/user-agent-platform'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { isUncHostApprovedForAccess } from './unc-host-approval'
import {
  uncHostWorkspaceRootState,
  type UncHostWorkspaceRootState
} from './unc-host-workspace-roots'

let cachedCatalog: UncHostWorkspaceRootState | undefined
let cachedRoots: string[] = []

export function registeredLocalShareRoots(state: UncHostWorkspaceRootState): string[] {
  const worktreesByRepo = selectWorktreesByRepo(state)
  const folderWorkspaces = selectFolderWorkspaces(state)
  const { repos, projectGroups } = state
  if (
    cachedCatalog &&
    repos === cachedCatalog.repos &&
    projectGroups === cachedCatalog.projectGroups &&
    worktreesByRepo === selectWorktreesByRepo(cachedCatalog) &&
    folderWorkspaces === selectFolderWorkspaces(cachedCatalog)
  ) {
    return cachedRoots
  }
  const lookup = getIndexedRepoExecutionHostLookup(repos)
  const roots: string[] = []
  for (const worktrees of Object.values(worktreesByRepo)) {
    for (const worktree of worktrees) {
      if (worktree.runtimeOwnerEnvironmentId || !extractUncShareHost(worktree.path)) {
        continue
      }
      const owner = resolveWorktreeExecutionHost(lookup, worktree)
      if (owner.kind === 'resolved' && isLocalExecutionHost(owner.hostId) && !owner.connectionId) {
        roots.push(worktree.path)
      }
    }
  }
  for (const folder of folderWorkspaces) {
    if (
      extractUncShareHost(folder.folderPath) &&
      resolveFolderWorkspaceRowHost(state, folder).kind === 'local'
    ) {
      roots.push(folder.folderPath)
    }
  }
  cachedCatalog = { repos, projectGroups, worktreesByRepo, folderWorkspaces }
  cachedRoots = roots
  return roots
}

/**
 * Whether a local path may be touched without an external-host prompt: device namespaces never,
 * external SMB/WebDAV only for approved hosts or registered workspaces, WSL always.
 */
export function mayAccessLocalPathWithoutUncPrompt(filePath: string): boolean {
  if (typeof filePath !== 'string' || filePath.length === 0) {
    return true
  }
  if (!isWindowsUserAgent()) {
    return true
  }
  if (isDeviceNamespaceUncPath(filePath)) {
    return false
  }
  if (parseWslUncPath(filePath) !== null) {
    return true
  }
  const host = extractUncShareHost(filePath)
  if (!host) {
    return true
  }
  if (isUncHostApprovedForAccess(host)) {
    return true
  }
  return registeredLocalShareRoots(uncHostWorkspaceRootState()).some((root) =>
    isPathInsideOrEqual(root, filePath)
  )
}
