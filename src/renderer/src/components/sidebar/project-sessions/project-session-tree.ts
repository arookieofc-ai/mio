import {
  buildAgentChildRowModels,
  buildLegacyAgentChildRowModels,
  agentChildRowContextForParent,
  type AgentChildRowModel
} from '../../../../../shared/agent-status/presentation/agent-child-row-model'
import type {
  ActivityThreadGroup,
  AgentPaneThread
} from '@/components/activity/threads/activity-thread-types'
import type { ActivityVirtualItemDescriptor } from '@/components/activity/thread-list/activity-thread-virtual-items'

/** Collision-free descriptor/collapse key for an inline subagent beneath a session thread. */
export function projectSubagentItemKey(parentPaneKey: string, subagentId: string): string {
  return `${parentPaneKey}\u0000subagent:${subagentId}`
}

function filterAgentSubtree(models: readonly AgentChildRowModel[]): AgentChildRowModel[] {
  const kept: AgentChildRowModel[] = []
  for (const model of models) {
    if (model.kind !== 'agent') {
      continue
    }
    const owned = filterAgentSubtree(model.owned)
    kept.push(owned.length === model.owned.length ? model : { ...model, owned })
  }
  return kept
}

/** Extract in-process subagent rows (excluding shells/monitors) for a session thread. */
export function extractInlineSubagentsForThread(thread: AgentPaneThread): AgentChildRowModel[] {
  const entry = thread.currentAgentEntry ?? thread.paneEntry ?? thread.latestEvent?.entry
  if (!entry || (entry.children === undefined && entry.subagents === undefined)) {
    return []
  }
  const parentIsFresh =
    thread.currentAgentState !== null && thread.currentAgentState !== 'unverifiable'
  const context = agentChildRowContextForParent(entry, parentIsFresh)
  const rawModels =
    entry.children !== undefined
      ? buildAgentChildRowModels(entry.children, context)
      : buildLegacyAgentChildRowModels(entry.subagents ?? [], context)
  return filterAgentSubtree(rawModels)
}

function orchestrationChildIds(children: readonly AgentPaneThread[]): Set<string> {
  const ids = new Set<string>()
  for (const child of children) {
    const orchestration =
      child.currentAgentEntry?.orchestration ??
      child.paneEntry?.orchestration ??
      child.latestEvent?.entry.orchestration
    if (orchestration?.taskId) {
      ids.add(orchestration.taskId)
    }
    if (orchestration?.dispatchId) {
      ids.add(orchestration.dispatchId)
    }
  }
  return ids
}

function resolveGroupTreeEdges(
  threads: readonly AgentPaneThread[],
  parentPaneKeyByChild: ReadonlyMap<string, string>
): {
  roots: AgentPaneThread[]
  childrenByParentPaneKey: Map<string, AgentPaneThread[]>
} {
  const threadByPaneKey = new Map(threads.map((thread) => [thread.paneKey, thread]))
  const resolvedParentByChild = new Map<string, string>()
  const childrenByParentPaneKey = new Map<string, AgentPaneThread[]>()

  for (const thread of threads) {
    const parentPaneKey = parentPaneKeyByChild.get(thread.paneKey)
    if (!parentPaneKey || parentPaneKey === thread.paneKey || !threadByPaneKey.has(parentPaneKey)) {
      continue
    }
    resolvedParentByChild.set(thread.paneKey, parentPaneKey)
    const siblings = childrenByParentPaneKey.get(parentPaneKey)
    if (siblings) {
      siblings.push(thread)
    } else {
      childrenByParentPaneKey.set(parentPaneKey, [thread])
    }
  }

  const roots = threads.filter((thread) => !resolvedParentByChild.has(thread.paneKey))
  const reachable = new Set<string>()
  for (const root of roots) {
    reachable.add(root.paneKey)
  }
  // Set iteration visits newly discovered descendants once while guarding against cycles.
  for (const paneKey of reachable) {
    for (const child of childrenByParentPaneKey.get(paneKey) ?? []) {
      reachable.add(child.paneKey)
    }
  }
  if (reachable.size < threads.length) {
    for (const thread of threads) {
      if (reachable.has(thread.paneKey)) {
        continue
      }
      roots.push(thread)
      childrenByParentPaneKey.delete(thread.paneKey)
    }
  }

  return { roots, childrenByParentPaneKey }
}

/** Follow `parentPaneKeyByChild` across folders so children group with their highest visible ancestor. */
export function resolveAncestorGroupKey(
  paneKey: string,
  ownGroupKeyByPaneKey: ReadonlyMap<string, string>,
  parentPaneKeyByChild: ReadonlyMap<string, string> | undefined
): string | undefined {
  const ownKey = ownGroupKeyByPaneKey.get(paneKey)
  if (!parentPaneKeyByChild) {
    return ownKey
  }
  let resolvedKey = ownKey
  let cursor = paneKey
  const visited = new Set<string>([paneKey])
  while (true) {
    const parentKey = parentPaneKeyByChild.get(cursor)
    if (!parentKey) {
      return resolvedKey
    }
    if (visited.has(parentKey)) {
      return ownKey
    }
    visited.add(parentKey)
    const parentGroupKey = ownGroupKeyByPaneKey.get(parentKey)
    if (parentGroupKey !== undefined) {
      resolvedKey = parentGroupKey
    }
    cursor = parentKey
  }
}

/** Flatten grouped project sessions into a parent-first indented hierarchy with inline subagents. */
export function buildProjectSessionVirtualItems(args: {
  groups: readonly ActivityThreadGroup[]
  collapsedGroupKeys: ReadonlySet<string>
  parentPaneKeyByChild: ReadonlyMap<string, string>
  expandedSessionKeys: ReadonlySet<string>
  autoExpandAll?: boolean
}): ActivityVirtualItemDescriptor[] {
  const items: ActivityVirtualItemDescriptor[] = []
  const ownGroupKeyByPaneKey = new Map<string, string>()
  for (const group of args.groups) {
    for (const thread of group.threads) {
      if (!ownGroupKeyByPaneKey.has(thread.paneKey)) {
        ownGroupKeyByPaneKey.set(thread.paneKey, group.key)
      }
    }
  }
  const threadsByGroupKey = new Map<string, AgentPaneThread[]>(
    args.groups.map((group) => [group.key, []])
  )
  for (const group of args.groups) {
    for (const thread of group.threads) {
      const targetGroupKey =
        resolveAncestorGroupKey(thread.paneKey, ownGroupKeyByPaneKey, args.parentPaneKeyByChild) ??
        group.key
      threadsByGroupKey.get(targetGroupKey)?.push(thread)
    }
  }

  for (const group of args.groups) {
    items.push({ type: 'header', group })
    if (args.collapsedGroupKeys.has(group.key)) {
      continue
    }

    const groupThreads = threadsByGroupKey.get(group.key) ?? group.threads
    const { roots, childrenByParentPaneKey } = resolveGroupTreeEdges(
      groupThreads,
      args.parentPaneKeyByChild
    )
    const inlineByPaneKey = new Map<string, AgentChildRowModel[]>()
    for (const thread of groupThreads) {
      const childThreads = childrenByParentPaneKey.get(thread.paneKey) ?? []
      const childIds = childThreads.length > 0 ? orchestrationChildIds(childThreads) : null
      const inline = extractInlineSubagentsForThread(thread).filter(
        (model) =>
          !childIds ||
          (!childIds.has(model.id) &&
            !(model.providerId !== undefined && childIds.has(model.providerId)))
      )
      inlineByPaneKey.set(thread.paneKey, inline)
    }

    const emittedThreads = new Set<string>()

    const emitInlineSubagent = (
      parentThread: AgentPaneThread,
      model: AgentChildRowModel,
      depth: number
    ): void => {
      const key = projectSubagentItemKey(parentThread.paneKey, model.id)
      const hasChildren = model.owned.length > 0
      const childrenCollapsed =
        hasChildren && !args.autoExpandAll && !args.expandedSessionKeys.has(key)
      items.push({
        type: 'subagent',
        key,
        parentThread,
        model,
        groupKey: group.key,
        depth,
        hasChildren,
        childrenCollapsed
      })
      if (hasChildren && !childrenCollapsed) {
        for (const owned of model.owned) {
          emitInlineSubagent(parentThread, owned, depth + 1)
        }
      }
    }

    const emitThread = (thread: AgentPaneThread, depth: number): void => {
      if (emittedThreads.has(thread.paneKey)) {
        return
      }
      emittedThreads.add(thread.paneKey)
      const childThreads = childrenByParentPaneKey.get(thread.paneKey) ?? []
      const inlineSubagents = inlineByPaneKey.get(thread.paneKey) ?? []
      const childCount = childThreads.length + inlineSubagents.length
      const childrenCollapsed =
        childCount > 0 && !args.autoExpandAll && !args.expandedSessionKeys.has(thread.paneKey)
      items.push({
        type: 'thread',
        thread,
        groupKey: group.key,
        ...(depth > 0 ? { depth } : {}),
        ...(childCount > 0 ? { childCount, childrenCollapsed } : {})
      })
      if (childCount > 0 && !childrenCollapsed) {
        for (const childThread of childThreads) {
          emitThread(childThread, depth + 1)
        }
        for (const subagent of inlineSubagents) {
          emitInlineSubagent(thread, subagent, depth + 1)
        }
      }
    }

    for (const root of roots) {
      emitThread(root, 0)
    }
  }

  return items
}
