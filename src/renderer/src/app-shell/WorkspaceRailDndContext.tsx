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

type CollisionArgs = Parameters<CollisionDetection>[0]
type DroppableContainers = CollisionArgs['droppableContainers']

const WorkspaceRailDndContext = createContext<WorkspaceRailDndRegistry | null>(null)

const EMPTY_HANDLER: RailDndHandler = {
  orderedItems: [],
  onDragEnd: () => undefined
}

const EMPTY_APP_RAIL_HANDLER: AppRailDndHandler = {
  getLabel: () => '',
  onDragEnd: () => false
}

function rectContainsPoint(
  rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  point: { x: number; y: number }
): boolean {
  return (
    point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom
  )
}

function appRailRectAtPointer(pointer: CollisionArgs['pointerCoordinates']): DOMRect | null {
  if (!pointer) {
    return null
  }
  for (const rail of document.querySelectorAll<HTMLElement>('[data-app-rail-nav]')) {
    const rect = rail.getBoundingClientRect()
    if (rectContainsPoint(rect, pointer)) {
      return rect
    }
  }
  return null
}

function isPointerInsideAppRailSpan(
  args: CollisionArgs,
  appRailContainers: DroppableContainers
): boolean {
  const pointer = args.pointerCoordinates
  if (!pointer) {
    return false
  }
  // The rail's sortable buttons do not cover its empty portions. Use the nav
  // bounds as the hit area so a tool can be dropped anywhere on the rail.
  const railBounds = appRailRectAtPointer(pointer)
  if (railBounds) {
    return true
  }
  if (appRailContainers.length === 0) {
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

function isDockContainer(id: string | number): boolean {
  return String(id).startsWith('activity-bar-dock:')
}

function collideWithAppRailEntries(
  args: CollisionArgs,
  containers: DroppableContainers
): ReturnType<CollisionDetection> {
  const positioned = containers
    .map((container) => ({ container, rect: args.droppableRects.get(container.id) }))
    .filter((entry): entry is { container: (typeof containers)[number]; rect: DOMRect } =>
      Boolean(entry.rect)
    )
    .sort((a, b) => a.rect.top - b.rect.top)
  if (positioned.length === 0 || !args.pointerCoordinates) {
    return closestCenter({ ...args, droppableContainers: containers })
  }

  const y = args.pointerCoordinates.y
  let target = positioned[0]
  for (let index = 0; index < positioned.length - 1; index += 1) {
    const current = positioned[index]
    const next = positioned[index + 1]
    if (y < (current.rect.bottom + next.rect.top) / 2) {
      target = current
      break
    }
    target = next
  }
  return [{ id: target.container.id }]
}

function appRailToolContainers(
  args: CollisionArgs,
  toolContainers: DroppableContainers,
  railBounds: DOMRect
): DroppableContainers {
  return toolContainers.filter((container) => {
    const rect = args.droppableRects.get(container.id)
    if (!rect) {
      return false
    }
    return rect.left >= railBounds.left - 1 && rect.right <= railBounds.right + 1
  })
}

function collideWithAppRailTools(
  args: CollisionArgs,
  toolContainers: DroppableContainers,
  railBounds: DOMRect
): ReturnType<CollisionDetection> | null {
  const containers = appRailToolContainers(args, toolContainers, railBounds)
  if (containers.length === 0) {
    return null
  }

  const toolItems = containers.filter((container) => !isDockContainer(container.id))
  const dock = containers.find((container) => isDockContainer(container.id))
  const pointer = args.pointerCoordinates
  if (pointer && toolItems.length > 0) {
    const first = toolItems.reduce((candidate, container) => {
      const candidateRect = args.droppableRects.get(candidate.id)
      const containerRect = args.droppableRects.get(container.id)
      if (!candidateRect || !containerRect) {
        return candidate
      }
      return containerRect.top < candidateRect.top ? container : candidate
    })
    const firstRect = args.droppableRects.get(first.id)
    if (firstRect && pointer.y <= firstRect.top) {
      return [first]
    }
  }

  // Item bounds win over the full-height dock. The dock remains the fallback
  // for the empty space below the list, which appends the dragged item.
  const hits = dockCollisionDetection({ ...args, droppableContainers: containers })
  if (hits.length > 0) {
    return hits
  }
  // The in-rail dock can be shorter than the App Rail because it is mounted at
  // the tools slot. Keep the whole rail a valid drop target so a tool can be
  // moved above the first tool or onto the destination icons.
  if (dock) {
    return [dock]
  }
  return toolItems.length > 0 ? closestCenter({ ...args, droppableContainers: toolItems }) : null
}

function createWorkspaceRailCollisionDetection(vertical: boolean): CollisionDetection {
  return (args) => {
    const activeId = args.active.id
    const appRailContainers = args.droppableContainers.filter(
      (container) => parseAppRailDragId(container.id) !== null
    )
    if (isAppRailOrderOnlyDragId(activeId) || (activeId === APP_RAIL_BOTS_DOCK_ID && !vertical)) {
      return collideWithAppRailEntries(args, appRailContainers)
    }
    if (activeId === APP_RAIL_BOTS_DOCK_ID) {
      const hits = dockCollisionDetection(args)
      const firstId = hits[0]?.id
      const hitItem = firstId !== undefined && !String(firstId).startsWith('activity-bar-dock:')
      if (!hitItem && isPointerInsideAppRailSpan(args, appRailContainers)) {
        return collideWithAppRailEntries(args, appRailContainers)
      }
      return hits
    }
    const toolContainers = args.droppableContainers.filter(
      (container) => parseAppRailDragId(container.id) === null
    )
    // Tools rendered inside the App Rail use the same activity-bar ordering as
    // the standalone side rail. Prefer those item bounds, with the first item
    // acting as the insertion target for the whole area above the list.
    const railBounds = appRailRectAtPointer(args.pointerCoordinates)
    if (railBounds) {
      const toolHits = collideWithAppRailTools(args, toolContainers, railBounds)
      if (toolHits) {
        return toolHits
      }
      // An empty in-rail tool dock still accepts the drop through its dock
      // container. Keep the App Rail fallback for fixture environments where
      // that container is not mounted.
      if (isPointerInsideAppRailSpan(args, appRailContainers)) {
        return collideWithAppRailEntries(args, appRailContainers)
      }
    }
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
