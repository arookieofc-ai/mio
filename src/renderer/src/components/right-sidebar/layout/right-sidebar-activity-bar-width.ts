import { APP_RAIL_WIDTH } from '@/components/app-rail/app-rail-layout'
import { RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH } from './right-sidebar-width'

export function getRightSidebarActivityBarWidth({
  vertical,
  leftInAppRail,
  rightInAppRail,
  panelToolsOnLeft,
  panelToolsOnRight,
  leftItemCount,
  rightItemCount,
  hasDockedLeftBots,
  hasHiddenActiveLeftItem,
  hasHiddenActiveRightItem
}: {
  vertical: boolean
  leftInAppRail: boolean
  rightInAppRail: boolean
  panelToolsOnLeft: boolean
  panelToolsOnRight: boolean
  leftItemCount: number
  rightItemCount: number
  hasDockedLeftBots: boolean
  hasHiddenActiveLeftItem: boolean
  hasHiddenActiveRightItem: boolean
}): number {
  if (!vertical) {
    return 0
  }
  const leftRail =
    panelToolsOnLeft || leftItemCount > 0 || hasDockedLeftBots || hasHiddenActiveLeftItem
  const rightRail = panelToolsOnRight || rightItemCount > 0 || hasHiddenActiveRightItem
  return (
    Number(leftRail && !leftInAppRail) * RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH +
    Number(rightRail && !rightInAppRail) * RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH +
    Number(leftInAppRail || rightInAppRail) * APP_RAIL_WIDTH
  )
}
