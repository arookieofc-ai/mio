import React, { createContext, useContext, useLayoutEffect, useMemo, useRef } from 'react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier
} from '@dnd-kit/core'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import type { ActivityBarItem } from '@/components/right-sidebar/activity-bar/activity-bar-buttons'
import { dockCollisionDetection } from '@/components/right-sidebar/activity-bar/activity-bar-drag'
import { activityBarDragAnnouncements } from '@/components/right-sidebar/activity-bar/activity-bar-drag-announcements'

type RailDndHandler = {
  orderedItems: readonly ActivityBarItem[]
  onDragEnd: (event: DragEndEvent) => void
}

const WorkspaceRailDndContext = createContext<React.MutableRefObject<RailDndHandler> | null>(null)

const horizontalOnlyModifier: Modifier = ({ transform }) => ({ ...transform, y: 0 })

const EMPTY_HANDLER: RailDndHandler = {
  orderedItems: [],
  onDragEnd: () => undefined
}

/** Shared DndContext spanning RightSidebar's docks and AppRail so items drag across both edges. */
export function WorkspaceRailDndProvider({
  children
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const vertical = useAppStore((s) => s.activityBarPosition === 'side')
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  const handlerRef = useRef<RailDndHandler>(EMPTY_HANDLER)
  const announcements = useMemo(
    () => ({
      onDragStart: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragStart']>[0]
      ) => activityBarDragAnnouncements(handlerRef.current.orderedItems, t).onDragStart(args),
      onDragOver: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragOver']>[0]
      ) => activityBarDragAnnouncements(handlerRef.current.orderedItems, t).onDragOver(args),
      onDragEnd: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragEnd']>[0]
      ) => activityBarDragAnnouncements(handlerRef.current.orderedItems, t).onDragEnd(args),
      onDragCancel: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragCancel']>[0]
      ) => activityBarDragAnnouncements(handlerRef.current.orderedItems, t).onDragCancel(args)
    }),
    [t]
  )

  return (
    <WorkspaceRailDndContext.Provider value={handlerRef}>
      <DndContext
        sensors={sensors}
        collisionDetection={vertical ? dockCollisionDetection : closestCenter}
        modifiers={vertical ? undefined : [horizontalOnlyModifier]}
        accessibility={{ announcements }}
        onDragEnd={(event) => handlerRef.current.onDragEnd(event)}
      >
        {children}
      </DndContext>
    </WorkspaceRailDndContext.Provider>
  )
}

export function RightSidebarRailDndHost({
  orderedItems,
  onDragEnd,
  children
}: RailDndHandler & { children: React.ReactNode }): React.JSX.Element {
  const ref = useContext(WorkspaceRailDndContext)
  useLayoutEffect(() => {
    if (!ref) {
      return
    }
    const handler = { orderedItems, onDragEnd }
    ref.current = handler
    return () => {
      if (ref.current === handler) {
        ref.current = EMPTY_HANDLER
      }
    }
  })
  if (ref) {
    return <>{children}</>
  }
  return (
    <WorkspaceRailDndProvider>
      <RightSidebarRailDndHost orderedItems={orderedItems} onDragEnd={onDragEnd}>
        {children}
      </RightSidebarRailDndHost>
    </WorkspaceRailDndProvider>
  )
}
