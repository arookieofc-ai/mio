import type { AgentJournalRenderItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { compareAgentJournalItems } from '../../../../shared/agent-session/journal/agent-session-journal-position'
import { avlHeight as height, createAvlBalance } from './avl-tree'

/** A turn or context clear, with the row where it first became a holding failure (zero while it is
 * not one). A command that failed on its own terms is not `relevant`: it neither holds nor releases. */
export type TurnSource = {
  item: AgentJournalRenderItem
  failedAt: number
  /** Reconstruction proved this failure's native chronology through this removal frontier. */
  witnessedThrough?: number
  ordinary: boolean
  relevant: boolean
}
/** Creation-ordered; each subtree tracks the newest ordinary turn or clear and the newest relevant source. */
export type TurnSourceNode = {
  source: TurnSource
  height: number
  anchor: TurnSource | undefined
  winner: TurnSource | undefined
  left?: TurnSourceNode
  right?: TurnSourceNode
}

export const compareTurnSources = (a: TurnSource, b: TurnSource): number =>
  compareAgentJournalItems(a.item, b.item) || a.item.itemId.localeCompare(b.item.itemId)
function update(node: TurnSourceNode): TurnSourceNode {
  const { source, left, right } = node
  node.height = 1 + Math.max(height(left), height(right))
  node.anchor = right?.anchor ?? (source.ordinary ? source : left?.anchor)
  node.winner = right?.winner ?? (source.relevant ? source : left?.winner)
  return node
}
const balance = createAvlBalance(update)

/** Inserts, replaces (same position) or removes one source along a single root-to-leaf path. */
export function putTurnSource(
  node: TurnSourceNode | undefined,
  source: TurnSource,
  remove: boolean
): TurnSourceNode | undefined {
  if (!node) {
    return remove ? undefined : update({ source, height: 1, anchor: undefined, winner: undefined })
  }
  const order = compareTurnSources(source, node.source)
  if (order < 0) {
    node.left = putTurnSource(node.left, source, remove)
  } else if (order > 0) {
    node.right = putTurnSource(node.right, source, remove)
  } else if (!remove) {
    node.source = source
  } else {
    if (!node.left) {
      return node.right
    }
    if (!node.right) {
      return node.left
    }
    let next = node.right
    while (next.left) {
      next = next.left
    }
    node.source = next.source
    node.right = putTurnSource(node.right, next.source, true)
  }
  return balance(node)
}
