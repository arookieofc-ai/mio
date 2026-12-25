import { closestCenter, type CollisionDetection } from '@dnd-kit/core'
import { dockCollisionDetection } from '@/components/right-sidebar/activity-bar/activity-bar-drag'

export function createWorkspaceRailCollisionDetection(vertical: boolean): CollisionDetection {
  return (args) => {
    const { active, droppableContainers, droppableRects, pointerCoordinates } = args
    if (!active.data.current?.appRailSide) {
      const standalone = droppableContainers.filter((entry) => !entry.data.current?.appRailSide)
      const detect = vertical ? dockCollisionDetection : closestCenter
      return detect({ ...args, droppableContainers: standalone })
    }
    if (!pointerCoordinates) {
      return []
    }
    const { x, y } = pointerCoordinates
    const dock = droppableContainers.find((entry) => {
      if (!entry.data.current?.isDock) {
        return false
      }
      const rect = droppableRects.get(entry.id)
      return rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
    })
    if (!dock) {
      return []
    }

    const side = dock.data.current?.appRailSide
    let nearest = dock.id
    let distance = Number.POSITIVE_INFINITY
    let lastBottom = Number.NEGATIVE_INFINITY
    for (const entry of droppableContainers) {
      if (entry.data.current?.appRailSide !== side || entry.data.current?.isDock) {
        continue
      }
      const rect = droppableRects.get(entry.id)
      if (!rect) {
        continue
      }
      const delta = Math.abs(y - (rect.top + rect.bottom) / 2)
      if (delta < distance) {
        nearest = entry.id
        distance = delta
      }
      lastBottom = Math.max(lastBottom, rect.bottom)
    }
    return [{ id: y > lastBottom ? dock.id : nearest }]
  }
}
