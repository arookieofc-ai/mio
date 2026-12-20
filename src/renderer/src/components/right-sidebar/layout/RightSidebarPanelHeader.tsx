import React from 'react'
import { cn } from '@/lib/class-names'
import { RightSidebarTopActivityBar } from '../activity-bar/right-sidebar-top-activity-bar'

type TopActivityBarProps = React.ComponentProps<typeof RightSidebarTopActivityBar>

export function RightSidebarPanelHeader({
  islands,
  onLeft,
  topActivityProps
}: {
  islands: boolean
  onLeft: boolean
  topActivityProps: TopActivityBarProps
}): React.JSX.Element {
  if (topActivityProps.activityBarPosition === 'top') {
    return <RightSidebarTopActivityBar {...topActivityProps} />
  }
  return (
    <div
      className={cn(
        'flex h-(--app-header-height) min-h-(--app-header-height) items-center border-b border-border px-3 right-sidebar-header-drag',
        !islands && !onLeft && 'right-sidebar-header-side-inset'
      )}
    >
      <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-foreground">
        {topActivityProps.arrangementItems.find((item) => item.id === topActivityProps.effectiveTab)
          ?.title ?? ''}
      </span>
      {islands && <div className="ml-auto">{topActivityProps.closeButton}</div>}
    </div>
  )
}
