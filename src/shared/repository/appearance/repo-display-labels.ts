import { getRepoExecutionHostId, type ExecutionHostId } from '../../execution-host/execution-host'

type RepoDisplayLabelItem = {
  path: string
  displayName: string
  connectionId?: string | null
  executionHostId?: ExecutionHostId | null
}

// Scope labels by execution host: same-path local/SSH/runtime repos must not overwrite one another’s labels.
export function getRepoDisplayLabelKey(
  item: Pick<RepoDisplayLabelItem, 'path' | 'connectionId' | 'executionHostId'>
): string {
  return `${getRepoExecutionHostId(item)}::${item.path}`
}

function normalizePathSegments(path: string): string[] {
  return path.replace(/\\/g, '/').replace(/\/+$/g, '').split('/').filter(Boolean)
}

function hasDuplicateLabels(labels: readonly string[]): boolean {
  return new Set(labels).size !== labels.length
}

export function getRepoDisplayLabelsByPath(
  items: readonly RepoDisplayLabelItem[]
): Map<string, string> {
  const labels = new Map<string, string>()
  const itemsByHostAndName = new Map<string, RepoDisplayLabelItem[]>()

  for (const item of items) {
    const displayName = item.displayName || item.path
    labels.set(getRepoDisplayLabelKey(item), displayName)
    // Host labels already distinguish projects on different machines.
    const collisionKey = JSON.stringify([getRepoExecutionHostId(item), displayName])
    const colliding = itemsByHostAndName.get(collisionKey) ?? []
    colliding.push({ ...item, displayName })
    itemsByHostAndName.set(collisionKey, colliding)
  }

  for (const collidingItems of itemsByHostAndName.values()) {
    if (collidingItems.length < 2) {
      continue
    }
    const displayPaths = collidingItems.map((item) => {
      const segments = normalizePathSegments(item.path)
      segments[Math.max(0, segments.length - 1)] = item.displayName
      return segments
    })
    const maxDepth = Math.max(...displayPaths.map((parts) => parts.length))
    let depth = 0
    let nextLabels: string[]
    do {
      depth += 1
      nextLabels = displayPaths.map((parts) => parts.slice(-depth).join('/'))
    } while (depth < maxDepth && hasDuplicateLabels(nextLabels))
    collidingItems.forEach((item, index) => {
      labels.set(getRepoDisplayLabelKey(item), nextLabels[index] ?? item.displayName)
    })
  }

  return labels
}
