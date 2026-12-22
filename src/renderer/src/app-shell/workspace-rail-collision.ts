import { closestCenter, type CollisionDetection } from '@dnd-kit/core'
import { APP_RAIL_BOTS_DOCK_ID } from './workspace-docking'
import { isAppRailOrderOnlyDragId, parseAppRailDragId } from '@/components/app-rail/app-rail-order'
import { dockCollisionDetection } from '@/components/right-sidebar/activity-bar/activity-bar-drag'

type CollisionArgs = Parameters<CollisionDetection>[0]
type DroppableContainers = CollisionArgs['droppableContainers']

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

function isDockContainer(id: string | number): boolean {
  return String(id).startsWith('activity-bar-dock:')
}

function isInAppRailContainer(container: DroppableContainers[number]): boolean {
  return container.data.current?.inAppRail === true
}

function isPointerInsideAppRailSpan(
  args: CollisionArgs,
  appRailItems: DroppableContainers
): boolean {
  const pointer = args.pointerCoordinates
  if (!pointer) {
    return false
  }
  if (appRailRectAtPointer(pointer)) {
    return true
  }
  if (appRailItems.length === 0) {
    return false
  }
  const rail = document.querySelector<HTMLElement>('[data-app-rail-nav]')
  const railRect = rail?.getBoundingClientRect()
  if (railRect) {
    return rectContainsPoint(railRect, pointer)
  }
  let left = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const container of appRailItems) {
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

function collideVerticallyByMidpoint(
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

export function createWorkspaceRailCollisionDetection(vertical: boolean): CollisionDetection {
  return (args) => {
    const activeId = args.active.id
    const inAppRailItems = args.droppableContainers.filter(
      (container) =>
        !isDockContainer(container.id) &&
        (isInAppRailContainer(container) || parseAppRailDragId(container.id) !== null)
    )
    const inAppRailDock = args.droppableContainers.find(
      (container) => isDockContainer(container.id) && isInAppRailContainer(container)
    )
    const externalContainers = args.droppableContainers.filter(
      (container) => !isInAppRailContainer(container) && parseAppRailDragId(container.id) === null
    )

    if (isAppRailOrderOnlyDragId(activeId) || (activeId === APP_RAIL_BOTS_DOCK_ID && !vertical)) {
      return collideVerticallyByMidpoint(args, inAppRailItems)
    }

    if (activeId === APP_RAIL_BOTS_DOCK_ID) {
      if (isPointerInsideAppRailSpan(args, inAppRailItems)) {
        return collideVerticallyByMidpoint(args, inAppRailItems)
      }
      return dockCollisionDetection({ ...args, droppableContainers: externalContainers })
    }

    if (!vertical) {
      return closestCenter({ ...args, droppableContainers: externalContainers })
    }

    if (isPointerInsideAppRailSpan(args, inAppRailItems)) {
      const activeIsInAppRail = args.active.data.current?.inAppRail === true
      const pointer = args.pointerCoordinates
      if (!activeIsInAppRail && pointer && inAppRailDock) {
        const lastBottom = inAppRailItems.reduce((maxBottom, container) => {
          const rect = args.droppableRects.get(container.id)
          return rect ? Math.max(maxBottom, rect.bottom) : maxBottom
        }, Number.NEGATIVE_INFINITY)
        if (inAppRailItems.length === 0 || pointer.y > lastBottom) {
          return [{ id: inAppRailDock.id }]
        }
      }
      if (inAppRailItems.length > 0) {
        return collideVerticallyByMidpoint(args, inAppRailItems)
      }
      return inAppRailDock ? [{ id: inAppRailDock.id }] : []
    }

    return dockCollisionDetection({ ...args, droppableContainers: externalContainers })
  }
}
