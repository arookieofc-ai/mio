import { APP_RAIL_WIDTH } from '@/components/app-rail/app-rail-layout'
import { RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH } from './right-sidebar-width'

export function getRightSidebarActivityBarWidth({
  vertical,
  leftAppRailVisible,
  rightAppRailVisible,
  panelToolsOnLeft,
  panelToolsOnRight,
  leftItemCount,
  rightItemCount,
  hasHiddenActiveLeftItem,
  hasHiddenActiveRightItem
}: {
  vertical: boolean
  leftAppRailVisible: boolean | undefined
  rightAppRailVisible: boolean | undefined
  panelToolsOnLeft: boolean
  panelToolsOnRight: boolean
  leftItemCount: number
  rightItemCount: number
  hasHiddenActiveLeftItem: boolean
  hasHiddenActiveRightItem: boolean
}): number {
  const appRailCount = Number(leftAppRailVisible === true) + Number(rightAppRailVisible === true)
  const leftRail =
    leftAppRailVisible === undefined &&
    (panelToolsOnLeft || leftItemCount > 0 || hasHiddenActiveLeftItem)
  const rightRail =
    rightAppRailVisible === undefined &&
    (panelToolsOnRight || rightItemCount > 0 || hasHiddenActiveRightItem)
  const standaloneCount = vertical ? Number(leftRail) + Number(rightRail) : 0
  return appRailCount * APP_RAIL_WIDTH + standaloneCount * RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH
}
