import { useLayoutEffect, type RefObject } from 'react'
import { useAppStore } from '@/store'
import { APP_RAIL_BOTS_DOCK_ID } from '@/app-shell/workspace-docking'
import { selectAppRailWidth } from '@/components/app-rail/app-rail-layout'
import {
  RIGHT_SIDEBAR_MIN_WIDTH,
  RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH
} from '@/components/right-sidebar/layout/right-sidebar-width'

/** When both sidebars cannot fit beside each other, keep the one the user just opened. */
export function useNarrowWorkspaceSidebars(
  ref: RefObject<HTMLDivElement | null>,
  enabled: boolean
): void {
  useLayoutEffect(() => {
    const shell = ref.current
    if (!enabled || !shell) {
      return
    }
    const fit = (preferTools: boolean): void => {
      const state = useAppStore.getState()
      if (!state.sidebarOpen || !state.rightSidebarOpen) {
        return
      }
      const appRailWidth = selectAppRailWidth(state)
      const standaloneRightRail =
        appRailWidth === 0 &&
        Object.entries(state.activityBarSideById).some(
          ([id, side]) => id !== APP_RAIL_BOTS_DOCK_ID && side === 'right'
        )
      const rail =
        state.activityBarPosition === 'side'
          ? RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH * (standaloneRightRail ? 2 : 1)
          : 0
      const available = shell.clientWidth - appRailWidth - state.sidebarWidth - rail
      if (available < RIGHT_SIDEBAR_MIN_WIDTH) {
        if (preferTools) {
          state.setSidebarOpen(false)
        } else {
          state.setRightSidebarOpen(false)
        }
      }
    }
    fit(false)
    const observer = new ResizeObserver(() => fit(false))
    observer.observe(shell)
    const unsubscribe = useAppStore.subscribe((state, previous) => {
      if (
        state.sidebarOpen !== previous.sidebarOpen ||
        state.rightSidebarOpen !== previous.rightSidebarOpen ||
        state.sidebarWidth !== previous.sidebarWidth ||
        state.activityBarPosition !== previous.activityBarPosition ||
        state.activityBarSideById !== previous.activityBarSideById ||
        selectAppRailWidth(state) !== selectAppRailWidth(previous)
      ) {
        fit(
          (!previous.rightSidebarOpen && state.rightSidebarOpen) ||
            state.activityBarSideById !== previous.activityBarSideById
        )
      }
    })
    return () => {
      unsubscribe()
      observer.disconnect()
    }
  }, [ref, enabled])
}
