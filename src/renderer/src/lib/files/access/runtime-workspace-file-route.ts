import {
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { normalizeRuntimePathForComparison } from '../../../../../shared/file-access/cross-platform-path'
import {
  findRuntimeWorkspaceFileOwner,
  type RuntimeWorkspaceFileRoot
} from '../../../../../shared/file-access/runtime-workspace-file-owner'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import type { AppState } from '@/store/types'
import {
  getIndexedWorktreePaths,
  type WorktreePathKey
} from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { getExecutionHostIdForWorktree } from '../../workspace/ownership/worktree-runtime-owner'
import { runtimeEnvironmentIdUnlessTwin } from '../../workspace/ownership/resolve-owner'
import { resolveExplicitWorktreeOperationRouteResult } from '../../workspace/ownership/worktree-operation-catalog-route'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'

export type RuntimeWorkspaceFileRoute = {
  worktreeId: string
  relativePath: string
  executionHostId: ExecutionHostId
}

function workspaceMatchesExecutionHost(
  state: AppState,
  workspaceId: string,
  executionHostId: ExecutionHostId
): boolean {
  const parsedHost = parseExecutionHostId(executionHostId)
  if (parsedHost?.kind === 'runtime') {
    // Why: a twin matches neither host, so a server's path never opens as the other twin's file.
    return runtimeEnvironmentIdUnlessTwin(state, workspaceId) === parsedHost.environmentId
  }
  const explicit = resolveExplicitWorktreeOperationRouteResult(state, workspaceId)
  if (explicit.kind === 'resolved') {
    return explicit.route.executionHostId === executionHostId
  }
  return (
    executionHostId === 'local' && getExecutionHostIdForWorktree(state, workspaceId) === 'local'
  )
}

function createRootLookup<Row>(rootPath: (row: Row) => string) {
  const cache = new WeakMap<
    readonly Row[] | WorktreePathKey,
    { byPath: Map<string, number | number[]>; lengths: Set<number> }
  >()

  return (
    rows: readonly Row[],
    absolutePath: string,
    pathKey: readonly Row[] | WorktreePathKey = rows
  ): readonly Row[] => {
    if (rows.length <= 1) {
      return rows
    }
    let index = cache.get(pathKey)
    if (!index) {
      const byPath = new Map<string, number | number[]>()
      const lengths = new Set<number>()
      for (let position = 0; position < rows.length; position++) {
        const key = normalizeRuntimePathForComparison(rootPath(rows[position]))
        const matches = byPath.get(key)
        if (matches === undefined) {
          byPath.set(key, position)
          lengths.add(key.length)
        } else if (typeof matches === 'number') {
          byPath.set(key, [matches, position])
        } else {
          matches.push(position)
        }
      }
      index = { byPath, lengths }
      cache.set(pathKey, index)
    }

    const path = normalizeRuntimePathForComparison(absolutePath)
    const candidates: Row[] = []
    for (const length of index.lengths) {
      if (length > path.length) {
        continue
      }
      if (length < path.length && path[length] !== '/' && path[length - 1] !== '/') {
        continue
      }
      const matches = index.byPath.get(path.slice(0, length))
      if (typeof matches === 'number') {
        candidates.push(rows[matches])
      } else if (matches) {
        for (const position of matches) {
          candidates.push(rows[position])
        }
      }
    }
    return candidates
  }
}

const worktreeRoots = createRootLookup<Worktree>((row) => row.path)
const folderRoots = createRootLookup<FolderWorkspace>((row) => row.folderPath)

export function findWorkspaceFileRoute(
  state: AppState,
  executionHostId: ExecutionHostId,
  absolutePath: string
): RuntimeWorkspaceFileRoute | null {
  const { rows, pathKey } = getIndexedWorktreePaths(selectWorktreesByRepo(state))
  const roots: RuntimeWorkspaceFileRoot[] = []
  for (const worktree of worktreeRoots(rows, absolutePath, pathKey)) {
    if (workspaceMatchesExecutionHost(state, worktree.id, executionHostId)) {
      roots.push({ workspaceId: worktree.id, rootPath: worktree.path, executionHostId })
    }
  }
  for (const workspace of folderRoots(selectFolderWorkspaces(state), absolutePath)) {
    const workspaceId = folderWorkspaceKey(workspace.id)
    if (workspaceMatchesExecutionHost(state, workspaceId, executionHostId)) {
      roots.push({ workspaceId, rootPath: workspace.folderPath, executionHostId })
    }
  }

  const owner = findRuntimeWorkspaceFileOwner(roots, absolutePath, executionHostId)
  return owner && owner.relativePath !== ''
    ? { worktreeId: owner.workspaceId, relativePath: owner.relativePath, executionHostId }
    : null
}

export function findRuntimeWorkspaceFileRoute(
  state: AppState,
  runtimeEnvironmentId: string,
  absolutePath: string
): RuntimeWorkspaceFileRoute | null {
  const ownerId = runtimeEnvironmentId.trim()
  if (!ownerId) {
    return null
  }
  const executionHostId = toRuntimeExecutionHostId(ownerId)
  return findWorkspaceFileRoute(state, executionHostId, absolutePath)
}
