import {
  getRuntimePathBasename,
  hasNormalizedPathAncestor,
  isRuntimePathAbsolute,
  normalizeRuntimePathForComparison,
  resolveRuntimePath
} from '../../../shared/file-access/cross-platform-path'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { resolveConfiguredWorktreeBasePaths } from '../../../shared/worktree/paths/configured-worktree-base-path'
import { buildKnownMioWorkspaceLayouts } from '../../../shared/worktree/visibility/ownership'
import type { SessionSearchScopeCatalog } from './session-search-scope-catalog'

type ScopeRepo = SessionSearchScopeCatalog['repos'][number]

export class ScopePathSet {
  private readonly entries = new Map<string, string>()

  add(value: string | null | undefined): void {
    const trimmed = value?.trim()
    if (!trimmed || !isRuntimePathAbsolute(trimmed)) {
      return
    }
    const key = normalizeRuntimePathForComparison(trimmed)
    if (!this.entries.has(key)) {
      this.entries.set(key, trimmed)
    }
  }

  // Prefix matching makes contained paths redundant SQL ranges.
  folded(): string[] {
    const paths: string[] = []
    for (const [key, path] of this.entries) {
      if (!hasNormalizedPathAncestor(key, this.entries)) {
        paths.push(path)
      }
    }
    return paths
  }
}

/** Flat global roots belong to all projects; only repo-specific directories can narrow scope. */
export function managedWorktreeDirectories(
  repo: ScopeRepo,
  settings: SessionSearchScopeCatalog['settings']
): string[] {
  if (isFolderRepo(repo)) {
    return []
  }
  const configured = new Set(
    resolveConfiguredWorktreeBasePaths(repo).map(normalizeRuntimePathForComparison)
  )
  const repoName = getRuntimePathBasename(repo.path).replace(/\.git$/, '')
  const directories: string[] = []
  for (const layout of buildKnownMioWorkspaceLayouts(settings, repo)) {
    if (configured.has(normalizeRuntimePathForComparison(layout.path))) {
      directories.push(layout.path)
    } else if (layout.nestWorkspaces && repoName) {
      directories.push(resolveRuntimePath(layout.path, repoName))
    }
  }
  return directories
}
