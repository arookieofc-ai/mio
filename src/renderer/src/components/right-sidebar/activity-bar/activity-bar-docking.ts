import type {
  ActivityBarSide,
  ActivityBarSideById
} from '../../../../../shared/ui-chrome/ui-chrome-types'
import { resolveActivityBarItemSide } from '@/app-shell/workspace-docking'

export function activityBarSideFor(
  id: string,
  sideById: ActivityBarSideById,
  defaultSide?: ActivityBarSide,
  isBotSurface = false
): ActivityBarSide {
  return resolveActivityBarItemSide(id, sideById, defaultSide, isBotSurface)
}

export function activityBarDockId(side: ActivityBarSide): string {
  return `activity-bar-dock:${side}`
}

export function placeActivityInDock(
  orderedIds: readonly string[],
  id: string,
  beforeId: string | undefined,
  destination: ActivityBarSide,
  sideById: ActivityBarSideById,
  defaultSide?: ActivityBarSide,
  isBotSurface = false
): string[] {
  const remaining = orderedIds.filter((item) => item !== id)
  const index = beforeId
    ? remaining.indexOf(beforeId)
    : remaining.findLastIndex(
        (item) => activityBarSideFor(item, sideById, defaultSide, isBotSurface) === destination
      ) + 1
  remaining.splice(index < 0 ? remaining.length : index, 0, id)
  return remaining
}
