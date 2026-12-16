import { useCallback, useEffect } from 'react'
import type React from 'react'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import { hasWorkspaceKanbanSidebarDropBoard } from '../../workspace-board/drag/workspace-kanban-sidebar-drop'
import {
  createSidebarDragPreview,
  isSidebarPointerDragBlocked,
  setSidebarPointerDragDocumentStyles
} from './worktree-sidebar-pointer-drag-dom'
import { getWorktreeSidebarDragGrab } from './worktree-sidebar-drag-geometry'
import { NOOP_WORKSPACE_BOARD_DRAG_PREVIEW_CALLBACK } from './drop-commit-context'
import type {
  ShouldShowWorkspaceBoardDropIndicator,
  WorktreeDropCommitContext,
  WorktreeStatusDropAtIndexArgs
} from './drop-commit-context'
import type { WorktreeDragRuntime } from './use-runtime'
import type { WorktreeDragSession } from './use-session'
import { useWorktreeDragAutoscroll } from './use-worktree-drag-autoscroll'
import { useWorktreePointerDragWindowEvents } from './use-pointer-window-events'
import { flushWorktreePointerDragFrame } from './pointer-flush'
import { EMPTY_WORKTREE_DRAG_PREVIEW_OFFSETS, type WorktreePointerDrag } from './row-state'
import {
  draggedWorktreeCopiesOf,
  getWorktreeDragSelection,
  type DraggedWorktreeCopies
} from './dragged-worktree-copies'

function createPointerDrag(
  event: React.PointerEvent<HTMLDivElement>,
  session: WorktreeDragSession,
  worktreeId: string,
  worktreeKey: string,
  sourceGroupKey: string,
  pickedCopies: DraggedWorktreeCopies
): WorktreePointerDrag {
  let selection: ReturnType<typeof getWorktreeDragSelection> | undefined
  function getSelection() {
    if (!selection) {
      selection = getWorktreeDragSelection(session, pickedCopies, sourceGroupKey, worktreeKey)
    }
    return selection
  }
  return {
    pointerId: event.pointerId,
    sourceRow: event.currentTarget,
    startX: event.clientX,
    startY: event.clientY,
    currentX: event.clientX,
    currentY: event.clientY,
    worktreeId,
    worktreeKey,
    draggedIds: pickedCopies.map((copy) => copy.id),
    pickedCopies,
    get draggedCopies() {
      return getSelection().draggedCopies
    },
    get reorderDraggedIds() {
      return getSelection().reorderDraggedIds
    },
    get reorderDraggedKeys() {
      return getSelection().reorderDraggedKeys
    },
    get reorderUnitDraggedKeys() {
      return getSelection().reorderUnitDraggedKeys
    },
    sourceGroupKey,
    get rects() {
      return session.getRects(sourceGroupKey, [], worktreeKey)
    },
    active: false,
    preview: null,
    previewOffsetX: 0,
    previewOffsetY: 0,
    workspaceBoardDragPreviewRequested: false,
    frameId: null,
    reorderIntent: null,
    latestBoardDropTarget: null,
    latestStatusDropTarget: null
  }
}

export function useWorktreePointerDrag(args: {
  ctx: WorktreeDropCommitContext
  session: WorktreeDragSession
  runtime: WorktreeDragRuntime
  scrollRef: React.RefObject<HTMLDivElement | null>
  markScrollMovement: () => void
  selectedWorktreeIds: ReadonlySet<string>
  selectedWorktrees: readonly Worktree[]
  workspaceBoardOpen: boolean
  onWorkspaceBoardDragPreviewStart: () => void
  onWorkspaceBoardDragPreviewCommit: () => void
  onDropWorktreesOnWorkspaceBoard: (dropArgs: WorktreeStatusDropAtIndexArgs) => void
  shouldShowWorkspaceBoardDropIndicator: ShouldShowWorkspaceBoardDropIndicator
}) {
  const {
    ctx,
    session,
    runtime,
    scrollRef,
    markScrollMovement,
    selectedWorktreeIds,
    selectedWorktrees,
    workspaceBoardOpen,
    onWorkspaceBoardDragPreviewStart,
    onWorkspaceBoardDragPreviewCommit,
    onDropWorktreesOnWorkspaceBoard,
    shouldShowWorkspaceBoardDropIndicator
  } = args
  const {
    worktreePointerDragRef,
    suppressWorktreeClickUntilRef,
    setWorktreeDragState,
    setDragOverStatus,
    setPinDragOver
  } = runtime

  const flushWorktreePointerDrag = useCallback(() => {
    const drag = worktreePointerDragRef.current
    if (!drag) {
      return
    }
    flushWorktreePointerDragFrame({
      drag,
      ctx,
      workspaceBoardOpen,
      onWorkspaceBoardDragPreviewStart,
      onWorkspaceBoardDragPreviewCommit,
      shouldShowWorkspaceBoardDropIndicator,
      setWorktreeDragState,
      setDragOverStatus,
      setPinDragOver
    })
  }, [
    ctx,
    onWorkspaceBoardDragPreviewCommit,
    onWorkspaceBoardDragPreviewStart,
    setDragOverStatus,
    setPinDragOver,
    setWorktreeDragState,
    shouldShowWorkspaceBoardDropIndicator,
    workspaceBoardOpen,
    worktreePointerDragRef
  ])

  const scheduleWorktreePointerDragFrame = useCallback(
    (drag: WorktreePointerDrag) => {
      if (drag.frameId !== null) {
        return
      }
      drag.frameId = window.requestAnimationFrame(flushWorktreePointerDrag)
    },
    [flushWorktreePointerDrag]
  )

  const startWorktreePointerAutoscroll = useWorktreeDragAutoscroll({
    session,
    runtime,
    scrollRef,
    markScrollMovement,
    schedulePointerFrame: scheduleWorktreePointerDragFrame
  })

  const beginWorktreePointerDrag = useCallback(
    (drag: WorktreePointerDrag) => {
      const { preview, offsetX, offsetY, height } = createSidebarDragPreview({
        sourceRow: drag.sourceRow,
        pointerX: drag.currentX,
        pointerY: drag.currentY,
        draggedCount: drag.draggedIds.length
      })
      drag.active = true
      drag.preview = preview
      drag.previewOffsetX = offsetX
      drag.previewOffsetY = offsetY
      suppressWorktreeClickUntilRef.current = window.performance.now() + 500
      setSidebarPointerDragDocumentStyles(true)
      session.worktreeDragSessionRef.current = {
        draggingWorktreeId: drag.worktreeKey,
        sourceGroupKey: drag.sourceGroupKey,
        draggedIds: drag.draggedIds,
        pickedCopies: drag.pickedCopies,
        draggedCopies: drag.draggedCopies,
        reorderDraggedIds: drag.reorderDraggedIds,
        reorderDraggedKeys: drag.reorderDraggedKeys,
        reorderUnitDraggedKeys: drag.reorderUnitDraggedKeys,
        rects: drag.rects,
        // Hit-test the floating card’s visual offset rather than the raw pointer.
        grab: getWorktreeSidebarDragGrab({ offsetY, height }),
        anchor: null
      }
      setWorktreeDragState({
        draggingWorktreeId: drag.worktreeKey,
        sourceGroupKey: drag.sourceGroupKey,
        lineageDropTargetIdentity: null,
        dropIndex: null,
        dropIndicatorY: null,
        previewOffsetsByWorktreeId: EMPTY_WORKTREE_DRAG_PREVIEW_OFFSETS,
        pointerY: drag.currentY
      })
      startWorktreePointerAutoscroll()
      scheduleWorktreePointerDragFrame(drag)
    },
    [
      scheduleWorktreePointerDragFrame,
      session,
      setWorktreeDragState,
      startWorktreePointerAutoscroll,
      suppressWorktreeClickUntilRef
    ]
  )

  const handleWorktreeRowPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>, worktree: Worktree, rowKey: string) => {
      const worktreeId = worktree.id
      if (event.button !== 0 || event.pointerType === 'touch') {
        return
      }
      const sourceRow = event.currentTarget
      if (isSidebarPointerDragBlocked(event.target, sourceRow)) {
        return
      }
      const sourceGroupKey = session.groupKeyByRowKey.get(rowKey)
      const container = scrollRef.current
      if (!sourceGroupKey || !container) {
        return
      }
      const worktreeKey = getWorktreeHostIdentity(worktree)
      const canPreviewWorkspaceBoardOnDrag =
        !workspaceBoardOpen &&
        onWorkspaceBoardDragPreviewStart !== NOOP_WORKSPACE_BOARD_DRAG_PREVIEW_CALLBACK
      if (
        !canPreviewWorkspaceBoardOnDrag &&
        !session.hasSidebarDropTarget(sourceGroupKey) &&
        !hasWorkspaceKanbanSidebarDropBoard()
      ) {
        return
      }
      const draggedCopies = draggedWorktreeCopiesOf(
        worktree,
        selectedWorktrees,
        selectedWorktreeIds.has(worktreeKey) && selectedWorktrees.length > 1
      )
      worktreePointerDragRef.current = createPointerDrag(
        event,
        session,
        worktreeId,
        worktreeKey,
        sourceGroupKey,
        draggedCopies
      )
    },
    [
      onWorkspaceBoardDragPreviewStart,
      scrollRef,
      selectedWorktreeIds,
      selectedWorktrees,
      session,
      workspaceBoardOpen,
      worktreePointerDragRef
    ]
  )

  const handleWorktreeRowClickCapture = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (window.performance.now() >= suppressWorktreeClickUntilRef.current) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
    },
    [suppressWorktreeClickUntilRef]
  )

  useWorktreePointerDragWindowEvents({
    ctx,
    runtime,
    beginWorktreePointerDrag,
    scheduleWorktreePointerDragFrame,
    onWorkspaceBoardDragPreviewCommit,
    onDropWorktreesOnWorkspaceBoard
  })

  useEffect(() => {
    const handleClick = (event: MouseEvent): void => {
      if (window.performance.now() >= suppressWorktreeClickUntilRef.current) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
    }

    document.addEventListener('click', handleClick, true)
    return () => document.removeEventListener('click', handleClick, true)
  }, [suppressWorktreeClickUntilRef])

  return { handleWorktreeRowPointerDown, handleWorktreeRowClickCapture }
}
