import { groupedBy } from '../../collections/grouped-by'
import type { WorkspaceLayout } from '../workspace-layout-model'
import type { TabGroupLayoutNode } from '../tab-groups/tab-types'

/** A workspace's groups in its group layout's order; groups the layout misses go last. */
export function groupsInLayoutOrder(workspace: WorkspaceLayout): WorkspaceLayout['groups'] {
  const ids: string[] = []
  const visit = (node: TabGroupLayoutNode | undefined): void => {
    if (node?.type === 'leaf') {
      ids.push(node.groupId)
    } else if (node) {
      visit(node.first)
      visit(node.second)
    }
  }
  visit(workspace.groupLayout)
  const byId = groupedBy(workspace.groups, (group) => group.id)
  const placed = ids.flatMap((id) => byId.get(id) ?? [])
  const placedIds = new Set(ids)
  return [...placed, ...workspace.groups.filter((group) => !placedIds.has(group.id))]
}
