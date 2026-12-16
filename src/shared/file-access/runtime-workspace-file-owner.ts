import type { ExecutionHostId } from '../execution-host/execution-host'
import { createRuntimePathRootMatcher } from './cross-platform-path'

export type RuntimeWorkspaceFileRoot = {
  workspaceId: string
  rootPath: string
  executionHostId: ExecutionHostId
}

export type RuntimeWorkspaceFileOwner = RuntimeWorkspaceFileRoot & {
  relativePath: string
}

export function findRuntimeWorkspaceFileOwner(
  roots: Iterable<RuntimeWorkspaceFileRoot>,
  absolutePath: string,
  executionHostId: ExecutionHostId
): RuntimeWorkspaceFileOwner | null {
  let matchRoot: ReturnType<typeof createRuntimePathRootMatcher> | undefined
  let best: RuntimeWorkspaceFileOwner | null = null
  let bestRootLength = -1

  for (const root of roots) {
    if (root.executionHostId !== executionHostId) {
      continue
    }
    matchRoot ??= createRuntimePathRootMatcher(absolutePath)
    const match = matchRoot(root.rootPath)
    if (!match) {
      continue
    }
    const { rootLength, relativePath } = match
    if (
      rootLength > bestRootLength ||
      (rootLength === bestRootLength &&
        best !== null &&
        root.workspaceId.localeCompare(best.workspaceId) < 0)
    ) {
      best = { ...root, relativePath }
      bestRootLength = rootLength
    }
  }

  return best
}
