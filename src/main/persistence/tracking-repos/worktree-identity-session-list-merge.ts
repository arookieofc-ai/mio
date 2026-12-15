import type { WorkspaceSessionState } from '../../../shared/workspace-session/workspace-session-state-types'

// Worktree-keyed lists whose rows carry their own id; merged rows keep the destination's first.
export const SESSION_MERGE_LIST_FIELDS = [
  'tabsByWorktree',
  'openFilesByWorktree',
  'browserTabsByWorktree',
  'clientHostedBrowserPagesByWorktree',
  'unifiedTabs',
  'tabGroups'
] as const satisfies readonly (keyof WorkspaceSessionState)[]

export type SessionMergeListField = (typeof SESSION_MERGE_LIST_FIELDS)[number]

export function sessionListRowIdentity(field: SessionMergeListField, row: unknown): unknown {
  if (typeof row !== 'object' || row === null) {
    return undefined
  }
  if (field === 'openFilesByWorktree' && 'filePath' in row) {
    return row.filePath
  }
  if (field === 'clientHostedBrowserPagesByWorktree' && 'browserPageId' in row) {
    return row.browserPageId
  }
  return 'id' in row ? row.id : undefined
}

export function sessionListRowIds(field: SessionMergeListField, list: unknown): Set<unknown> {
  return new Set(
    Array.isArray(list)
      ? list.map((row) => sessionListRowIdentity(field, row)).filter((id) => id !== undefined)
      : []
  )
}

function agentSessionEntityId(row: unknown): string | null {
  if (
    typeof row === 'object' &&
    row !== null &&
    'contentType' in row &&
    row.contentType === 'agent-session' &&
    'entityId' in row &&
    typeof row.entityId === 'string' &&
    row.entityId.length > 0
  ) {
    return row.entityId
  }
  return null
}

function appendUniqueIds(
  target: unknown[],
  source: unknown[],
  droppedIds: ReadonlySet<string>
): unknown[] {
  const next = [...target]
  for (const tabId of source) {
    if (!next.includes(tabId) && !droppedIds.has(String(tabId))) {
      next.push(tabId)
    }
  }
  return next
}

export function mergeSessionListRows(
  field: SessionMergeListField,
  kept: unknown[],
  moved: unknown[],
  droppedUnifiedTabIds: Set<string>
): unknown[] {
  const keptIds = sessionListRowIds(field, kept)
  if (field === 'unifiedTabs') {
    const keptChatEntityIds = new Set(
      kept.map(agentSessionEntityId).filter((entityId): entityId is string => entityId !== null)
    )
    const additions: unknown[] = []
    for (const row of moved) {
      const id = sessionListRowIdentity(field, row)
      const entityId = agentSessionEntityId(row)
      if ((id !== undefined && keptIds.has(id)) || (entityId && keptChatEntityIds.has(entityId))) {
        if (typeof id === 'string' && !keptIds.has(id)) {
          droppedUnifiedTabIds.add(id)
        }
        continue
      }
      if (entityId) {
        keptChatEntityIds.add(entityId)
      }
      additions.push(row)
    }
    return [...kept, ...additions]
  }
  if (field === 'tabGroups') {
    const mergedById = new Map<unknown, Record<string, unknown>>()
    const merged: unknown[] = []
    for (const row of kept) {
      const id = sessionListRowIdentity(field, row)
      if (id !== undefined && typeof row === 'object' && row !== null) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: tabGroups entries are plain TabGroup objects.
        const copy = { ...(row as Record<string, unknown>) }
        mergedById.set(id, copy)
        merged.push(copy)
      } else {
        merged.push(row)
      }
    }
    for (const row of moved) {
      const id = sessionListRowIdentity(field, row)
      const existing = id !== undefined ? mergedById.get(id) : undefined
      if (!existing) {
        merged.push(row)
        continue
      }
      if (typeof row === 'object' && row !== null) {
        if ('tabOrder' in row && Array.isArray(row.tabOrder)) {
          const existingOrder = Array.isArray(existing.tabOrder) ? existing.tabOrder : []
          existing.tabOrder = appendUniqueIds(existingOrder, row.tabOrder, droppedUnifiedTabIds)
        }
        if ('recentTabIds' in row && Array.isArray(row.recentTabIds)) {
          const existingRecent = Array.isArray(existing.recentTabIds) ? existing.recentTabIds : []
          const combined = appendUniqueIds(existingRecent, row.recentTabIds, droppedUnifiedTabIds)
          if (combined.length > 0) {
            existing.recentTabIds = combined
          }
        }
      }
    }
    return merged
  }
  return [
    ...kept,
    ...moved.filter((row) => {
      const id = sessionListRowIdentity(field, row)
      return id === undefined || !keptIds.has(id)
    })
  ]
}
