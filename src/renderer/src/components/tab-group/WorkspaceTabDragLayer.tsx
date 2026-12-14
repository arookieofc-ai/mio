import { createContext, useContext, useEffect, useMemo } from 'react'
import { DndContext, DragOverlay } from '@dnd-kit/core'
import TabDragPreview from './drag/TabDragPreview'
import { TabDragProvider } from './drag/tab-drag-context'
import TabPaneColumnSplitDragOverlay from './drag/TabPaneColumnSplitDragOverlay'
import { useTabDragSplit } from './drag/useTabDragSplit'
import type { HoveredTabInsertion } from './drag/tab-insertion'

const NOOP_SET_DRAG_ROOT_NODE = (): void => {}

export type WorkspaceTabDragState = {
  isTabDragActive: boolean
  hoveredTabInsertion: HoveredTabInsertion | null
  setDragRootNode: (node: HTMLDivElement | null) => void
}

type SharedWorkspaceTabDragValue = {
  worktreeId: string
  dragState: WorkspaceTabDragState
}

const SharedWorkspaceTabDragContext = createContext<SharedWorkspaceTabDragValue | null>(null)

function SharedDragLifecycleBridge({
  worktreeId,
  dragState,
  children
}: {
  worktreeId: string
  dragState: WorkspaceTabDragState
  children: React.ReactNode
}): React.JSX.Element {
  const { setDragRootNode, isTabDragActive, hoveredTabInsertion } = dragState
  useEffect(() => () => setDragRootNode(null), [setDragRootNode])
  const sharedValue = useMemo<SharedWorkspaceTabDragValue>(
    () => ({
      worktreeId,
      dragState: {
        isTabDragActive,
        hoveredTabInsertion,
        // Shared provider owns lifecycle teardown so collapsing the chat sidebar cannot abort an active drag.
        setDragRootNode: NOOP_SET_DRAG_ROOT_NODE
      }
    }),
    [worktreeId, isTabDragActive, hoveredTabInsertion]
  )
  return (
    <SharedWorkspaceTabDragContext.Provider value={sharedValue}>
      {children}
    </SharedWorkspaceTabDragContext.Provider>
  )
}

function WorkspaceTabDragHost({
  worktreeId,
  enabled,
  children
}: {
  worktreeId: string
  enabled: boolean
  children: (drag: WorkspaceTabDragState) => React.ReactNode
}): React.JSX.Element {
  const dragSplit = useTabDragSplit({ worktreeId, enabled })
  const dragState = useMemo<WorkspaceTabDragState>(
    () => ({
      isTabDragActive: dragSplit.activeDrag !== null,
      hoveredTabInsertion: dragSplit.hoveredTabInsertion,
      setDragRootNode: dragSplit.setDragRootNode
    }),
    [dragSplit.activeDrag, dragSplit.hoveredTabInsertion, dragSplit.setDragRootNode]
  )

  return (
    <TabDragProvider
      isTabDragActive={dragSplit.activeDrag !== null}
      isTabDragActiveRef={dragSplit.isTabDragActiveRef}
      activeDragVisibleTabId={dragSplit.activeDrag?.visibleTabId ?? null}
    >
      <DndContext
        sensors={dragSplit.sensors}
        collisionDetection={dragSplit.collisionDetection}
        onDragStart={dragSplit.onDragStart}
        onDragMove={dragSplit.onDragMove}
        onDragOver={dragSplit.onDragOver}
        onDragEnd={dragSplit.onDragEnd}
        onDragCancel={dragSplit.onDragCancel}
        // Disable edge autoscroll because moving tabs re-resolve hover targets and create a multi-group feedback loop.
        autoScroll={false}
      >
        {children(dragState)}
        {/* Keep the source tab anchored while a portal ghost follows the cursor beyond the clipped strip. */}
        <DragOverlay dropAnimation={null}>
          {dragSplit.activeDrag ? <TabDragPreview drag={dragSplit.activeDrag} /> : null}
        </DragOverlay>
        {dragSplit.hoveredDropTarget &&
        dragSplit.hoveredDropTarget.zone !== 'center' &&
        dragSplit.hoveredDropTarget.panelRect ? (
          <TabPaneColumnSplitDragOverlay
            panelRect={dragSplit.hoveredDropTarget.panelRect}
            zone={dragSplit.hoveredDropTarget.zone}
          />
        ) : null}
      </DndContext>
    </TabDragProvider>
  )
}

/** Share one DndContext across both the center workbench and the docked Chat sidebar for the active worktree. */
export function SharedWorkspaceTabDragProvider({
  worktreeId,
  enabled,
  children
}: {
  worktreeId: string | null
  enabled: boolean
  children: React.ReactNode
}): React.JSX.Element {
  if (!worktreeId) {
    return <>{children}</>
  }
  return (
    <WorkspaceTabDragHost worktreeId={worktreeId} enabled={enabled}>
      {(dragState) => (
        <SharedDragLifecycleBridge worktreeId={worktreeId} dragState={dragState}>
          {children}
        </SharedDragLifecycleBridge>
      )}
    </WorkspaceTabDragHost>
  )
}

/** Share one drag scope across workspace strips and pane bodies so duplicate DndContexts cannot compete for the same tabs. */
export function WorkspaceTabDragLayer({
  worktreeId,
  enabled,
  children
}: {
  worktreeId: string
  /** False while hidden: a concealed surface must not register sensors that compete with the visible one. */
  enabled: boolean
  children: (drag: WorkspaceTabDragState) => React.ReactNode
}): React.JSX.Element {
  const shared = useContext(SharedWorkspaceTabDragContext)
  if (shared && shared.worktreeId === worktreeId) {
    return <>{children(shared.dragState)}</>
  }
  return (
    <WorkspaceTabDragHost worktreeId={worktreeId} enabled={enabled}>
      {children}
    </WorkspaceTabDragHost>
  )
}
