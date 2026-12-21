import React, { createContext, useContext, useLayoutEffect, useMemo, useRef } from 'react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type Modifier
} from '@dnd-kit/core'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { APP_RAIL_BOTS_DOCK_ID } from './workspace-docking'
import { isAppRailOrderOnlyDragId, parseAppRailDragId } from '@/components/app-rail/app-rail-order'
import type { ActivityBarItem } from '@/components/right-sidebar/activity-bar/activity-bar-buttons'
import { dockCollisionDetection } from '@/components/right-sidebar/activity-bar/activity-bar-drag'
import { activityBarDragAnnouncements } from '@/components/right-sidebar/activity-bar/activity-bar-drag-announcements'

type RailDndHandler = {
  orderedItems: readonly ActivityBarItem[]
  onDragEnd: (event: DragEndEvent) => void
}

type AppRailDndHandler = {
  getLabel: (id: string | number) => string
  onDragEnd: (event: DragEndEvent) => boolean
}

type WorkspaceRailDndRegistry = {
  registerRightSidebar: (handler: RailDndHandler) => () => void
  registerAppRail: (handler: AppRailDndHandler) => () => void
}

const WorkspaceRailDndContext = createContext<WorkspaceRailDndRegistry | null>(null)

const EMPTY_HANDLER: RailDndHandler = {
  orderedItems: [],
  onDragEnd: () => undefined
}

const EMPTY_APP_RAIL_HANDLER: AppRailDndHandler = {
  getLabel: () => '',
  onDragEnd: () => false
}

function isPointerInsideAppRailSpan(
  args: Parameters<CollisionDetection>[0],
  appRailContainers: Parameters<CollisionDetection>[0]['droppableContainers']
): boolean {
  const pointer = args.pointerCoordinates
  if (!pointer || appRailContainers.length === 0) {
    return false
  }
  // The rail's sortable buttons do not cover its empty lower portion. Use the
  // nav bounds as the hit area so a tool can be dropped anywhere on the rail,
  // then fall back to the button bounds for fixture and headless environments.
  const rail = document.querySelector<HTMLElement>('[data-app-rail-nav]')
  const railRect = rail?.getBoundingClientRect()
  if (railRect) {
    return (
      pointer.x >= railRect.left &&
      pointer.x <= railRect.right &&
      pointer.y >= railRect.top &&
      pointer.y <= railRect.bottom
    )
  }
  let left = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const container of appRailContainers) {
    const rect = args.droppableRects.get(container.id)
    if (!rect) {
      continue
    }
    left = Math.min(left, rect.left)
    right = Math.max(right, rect.right)
    top = Math.min(top, rect.top)
    bottom = Math.max(bottom, rect.bottom)
  }
  return pointer.x >= left && pointer.x <= right && pointer.y >= top && pointer.y <= bottom
}

function createWorkspaceRailCollisionDetection(vertical: boolean): CollisionDetection {
  return (args) => {
    const activeId = args.active.id
    const appRailContainers = args.droppableContainers.filter(
      (container) => parseAppRailDragId(container.id) !== null
    )
    if (isAppRailOrderOnlyDragId(activeId) || (activeId === APP_RAIL_BOTS_DOCK_ID && !vertical)) {
      return closestCenter({ ...args, droppableContainers: appRailContainers })
    }
    if (activeId === APP_RAIL_BOTS_DOCK_ID) {
      const hits = dockCollisionDetection(args)
      const firstId = hits[0]?.id
      const hitItem = firstId !== undefined && !String(firstId).startsWith('activity-bar-dock:')
      if (!hitItem && isPointerInsideAppRailSpan(args, appRailContainers)) {
        return closestCenter({ ...args, droppableContainers: appRailContainers })
      }
      return hits
    }
    // Activity-bar tools can be moved into the App Rail's left-side tool dock.
    // Treat the whole rail span as a drop target so users do not need to hit the
    // narrow dock overlay below the destination icons.
    if (vertical && isPointerInsideAppRailSpan(args, appRailContainers)) {
      return closestCenter({ ...args, droppableContainers: appRailContainers })
    }
    const toolContainers = args.droppableContainers.filter(
      (container) => parseAppRailDragId(container.id) === null
    )
    return vertical
      ? dockCollisionDetection({ ...args, droppableContainers: toolContainers })
      : closestCenter({ ...args, droppableContainers: toolContainers })
  }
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
  const rightSidebarRef = useRef<RailDndHandler>(EMPTY_HANDLER)
  const appRailRef = useRef<AppRailDndHandler>(EMPTY_APP_RAIL_HANDLER)
  const contextValue = useMemo<WorkspaceRailDndRegistry>(
    () => ({
      registerRightSidebar: (handler) => {
        rightSidebarRef.current = handler
        return () => {
          if (rightSidebarRef.current === handler) {
            rightSidebarRef.current = EMPTY_HANDLER
          }
        }
      },
      registerAppRail: (handler) => {
        appRailRef.current = handler
        return () => {
          if (appRailRef.current === handler) {
            appRailRef.current = EMPTY_APP_RAIL_HANDLER
          }
        }
      }
    }),
    []
  )
  const collisionDetection = useMemo(
    () => createWorkspaceRailCollisionDetection(vertical),
    [vertical]
  )
  const modifiers = useMemo<Modifier[]>(
    () => [
      ({ active, transform }) => {
        if (active && parseAppRailDragId(active.id) !== null) {
          return transform
        }
        if (!vertical) {
          return { ...transform, y: 0 }
        }
        return transform
      }
    ],
    [vertical]
  )
  const announcements = useMemo(() => {
    const labelFor = (id: string | number): string => appRailRef.current.getLabel(id)
    const fallback = () => activityBarDragAnnouncements(rightSidebarRef.current.orderedItems, t)
    return {
      onDragStart: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragStart']>[0]
      ) => {
        const label = labelFor(args.active.id)
        return label
          ? t('activityBar.dragStart', 'Picked up {{name}}', { name: label })
          : fallback().onDragStart(args)
      },
      onDragOver: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragOver']>[0]
      ) => {
        const label = labelFor(args.active.id)
        if (!label) {
          return fallback().onDragOver(args)
        }
        if (!args.over) {
          return undefined
        }
        const target = labelFor(args.over.id)
        return target
          ? t('activityBar.dragOver', '{{name}} over {{target}}', { name: label, target })
          : fallback().onDragOver(args)
      },
      onDragEnd: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragEnd']>[0]
      ) => {
        const label = labelFor(args.active.id)
        return label
          ? t('activityBar.dragEnd', 'Dropped {{name}}', { name: label })
          : fallback().onDragEnd(args)
      },
      onDragCancel: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragCancel']>[0]
      ) => {
        const label = labelFor(args.active.id)
        return label
          ? t('activityBar.dragCancel', 'Cancelled moving {{name}}', { name: label })
          : fallback().onDragCancel(args)
      }
    }
  }, [t])

  return (
    <WorkspaceRailDndContext.Provider value={contextValue}>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        modifiers={modifiers}
        accessibility={{ announcements }}
        onDragEnd={(event) => {
          if (appRailRef.current.onDragEnd(event)) {
            return
          }
          rightSidebarRef.current.onDragEnd(event)
        }}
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
  const registry = useContext(WorkspaceRailDndContext)
  useLayoutEffect(() => {
    if (!registry) {
      return
    }
    return registry.registerRightSidebar({ orderedItems, onDragEnd })
  })
  if (registry) {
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

export function AppRailDndHost({
  getLabel,
  onDragEnd,
  children
}: AppRailDndHandler & { children: React.ReactNode }): React.JSX.Element {
  const registry = useContext(WorkspaceRailDndContext)
  useLayoutEffect(() => {
    if (!registry) {
      return
    }
    return registry.registerAppRail({ getLabel, onDragEnd })
  })
  if (registry) {
    return <>{children}</>
  }
  return (
    <WorkspaceRailDndProvider>
      <AppRailDndHost getLabel={getLabel} onDragEnd={onDragEnd}>
        {children}
      </AppRailDndHost>
    </WorkspaceRailDndProvider>
  )
}
