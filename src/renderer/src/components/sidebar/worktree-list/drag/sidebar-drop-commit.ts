import type { WorktreeDropCommitContext } from './drop-commit-context'
import { NO_WORKTREE_SIDEBAR_DROP_TARGET } from './row-state'
import { getPointerDropStatusTarget } from './status-target'
import { getFullDropIndexForWorktreeDragUnit } from './worktree-drag-units'
import { getWorktreeReorderDropPoint } from './worktree-lineage-drag-drop'
import type {
  WorktreeSidebarDragPoint,
  WorktreeSidebarDragSession
} from './worktree-sidebar-drag-autoscroll'
import type { WorktreeSidebarDropPreview } from './worktree-sidebar-drop-preview'

export function commitSidebarReorderDrop(
  ctx: WorktreeDropCommitContext,
  point: WorktreeSidebarDragPoint,
  drag: Pick<
    WorktreeSidebarDragSession,
    'pickedCopies' | 'draggedIds' | 'reorderDraggedKeys' | 'sourceGroupKey'
  >,
  drop: WorktreeSidebarDropPreview
): void {
  const rawDropPoint = getWorktreeReorderDropPoint(point, drop, ctx.scrollRef.current)
  const dropPoint =
    ctx.captureParentRetention?.(rawDropPoint, drag.pickedCopies, drag.sourceGroupKey) ??
    rawDropPoint
  ctx.onReorderWorktrees({
    groups: ctx.getWorktreeDragGroups(),
    sourceGroupKey: drag.sourceGroupKey,
    draggedKeys: drag.reorderDraggedKeys,
    dropIndex: getFullDropIndexForWorktreeDragUnit({
      groups: ctx.getWorktreeDragUnitGroups(),
      sourceGroupKey: drag.sourceGroupKey,
      dropIndex: drop.dropIndex
    })
  })
  ctx.clearReorderedWorktreeParents({
    draggedIds: drag.draggedIds,
    sourceGroupKey: drag.sourceGroupKey,
    pickedCopies: drag.pickedCopies,
    dropPoint
  })
}

export function commitSidebarNativeDrop({
  ctx,
  event,
  drag,
  container,
  clearWorktreeDrag,
  stopReorderPropagation
}: {
  ctx: WorktreeDropCommitContext
  event: WorktreeSidebarDragPoint & Pick<DragEvent, 'preventDefault' | 'stopPropagation'>
  drag: WorktreeSidebarDragSession
  container: HTMLElement | null
  clearWorktreeDrag: () => void
  stopReorderPropagation: boolean
}): void {
  const target = ctx.getEligibleLineageDropTarget(
    container
      ? getPointerDropStatusTarget({ container, x: event.clientX, y: event.clientY })
      : NO_WORKTREE_SIDEBAR_DROP_TARGET,
    drag.pickedCopies
  )
  // An eligible parent under the pointer wins over a reorder slot.
  if (target.lineageParentIdentity) {
    event.preventDefault()
    event.stopPropagation()
    ctx.commitWorktreeLineageParentDrop(drag.pickedCopies, target.lineageParentIdentity)
    clearWorktreeDrag()
    return
  }
  const drop = ctx.computeWorktreeDrop(event.clientY)
  if (drop) {
    event.preventDefault()
    if (stopReorderPropagation) {
      event.stopPropagation()
    }
    commitSidebarReorderDrop(ctx, event, drag, drop)
  } else if (target.status) {
    const statusDrop = ctx.computeWorktreeStatusDrop({
      pointerY: event.clientY,
      status: target.status,
      draggedKeys: drag.reorderDraggedKeys
    })
    if (statusDrop) {
      event.preventDefault()
      event.stopPropagation()
      ctx.onMoveWorktreesToStatusAtIndex({
        worktreeIds: drag.reorderDraggedIds,
        status: target.status,
        dropIndex: statusDrop.dropIndex,
        groups: ctx.getWorktreeDragGroups()
      })
    }
  }
  clearWorktreeDrag()
}
