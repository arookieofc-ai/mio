import React from 'react'
import { useDndContext } from '@dnd-kit/core'
import { useSortable } from '@dnd-kit/sortable'
import { cn } from '@/lib/class-names'
import { ActivityBarButton, type ActivityBarItem } from './activity-bar-buttons'

export function SortableActivityButton({
  item,
  active,
  onClick,
  statusIndicator,
  layout,
  side,
  inAppRail,
  compact,
  tabIndex
}: {
  layout: 'top' | 'side'
  side?: 'left' | 'right'
  inAppRail?: boolean
  item: ActivityBarItem
  active: boolean
  onClick: (fromKeyboard: boolean) => void
  statusIndicator?: 'success' | 'failure' | 'pending' | 'neutral' | 'cancelled' | null
  compact?: boolean
  tabIndex?: number
}): React.JSX.Element {
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } =
    useSortable({
      id: item.id,
      data: { appRailSide: inAppRail ? side : undefined }
    })
  const { active: dndActive, over } = useDndContext()
  const isExternalDropTarget =
    Boolean(inAppRail) &&
    dndActive !== null &&
    dndActive.data.current?.appRailSide !== side &&
    over?.id === item.id
  return (
    <ActivityBarButton
      item={item}
      active={active}
      onClick={onClick}
      layout={layout}
      side={side}
      inAppRail={inAppRail}
      statusIndicator={statusIndicator}
      compact={compact}
      buttonProps={{
        ...listeners,
        tabIndex,
        className: cn(
          inAppRail && 'touch-none',
          inAppRail && isDragging && 'opacity-40',
          isExternalDropTarget && 'ring-2 ring-ring'
        ),
        ref: (node) => {
          setNodeRef(node)
          setActivatorNodeRef(node)
        },
        style: {
          transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
          transition
        }
      }}
    />
  )
}
