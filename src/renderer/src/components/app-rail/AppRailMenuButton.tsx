import React, { useRef } from 'react'
import { useDraggable } from '@dnd-kit/core'
import { Ellipsis } from 'lucide-react'
import { useComposedRefs } from 'radix-ui/internal'
import { DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/class-names'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH,
  AppRailButton,
  RailItem
} from './AppRailButton'
import { appRailDragId } from './app-rail-order'
import { AppRailPopupSide } from './app-rail-popup-side'

const MENU_ICON = (
  <Ellipsis size={APP_RAIL_ICON_SIZE} strokeWidth={APP_RAIL_ICON_STROKE_WIDTH} aria-hidden />
)

type AppRailMenuButtonProps = Omit<
  React.ComponentProps<typeof AppRailButton>,
  'icon' | 'itemId' | 'draggable'
> & {
  itemId: 'account' | 'customize' | 'more'
  icon?: React.ReactNode
  tooltip?: React.ReactNode
  draggable?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function AppRailMenuButton({
  ref,
  itemId,
  label,
  icon = MENU_ICON,
  tooltip = label,
  draggable = true,
  open,
  onOpenChange,
  className,
  ...props
}: AppRailMenuButtonProps): React.JSX.Element {
  const popupSide = React.useContext(AppRailPopupSide)
  const side = popupSide === 'left' ? 'right' : 'left'
  const { setNodeRef, setActivatorNodeRef, listeners, isDragging } = useDraggable({
    // A second overflow menu must not replace the other rail's Customize drag source.
    id: draggable
      ? appRailDragId(itemId === 'account' ? 'account' : 'customize')
      : `overflow:${side}`,
    disabled: !draggable,
    data: { appRailSide: side, label, icon }
  })
  const triggerRef = useComposedRefs<HTMLButtonElement>(ref, setNodeRef, setActivatorNodeRef)
  const openOnClick = useRef(false)
  return (
    <RailItem tooltip={tooltip} disabled={isDragging || open}>
      <DropdownMenuTrigger asChild>
        <AppRailButton
          {...props}
          ref={triggerRef}
          itemId={itemId}
          icon={icon}
          label={label}
          className={cn(className, isDragging && 'opacity-40')}
          onPointerDown={(event) => {
            if (!draggable || event.button !== 0 || event.ctrlKey) {
              return
            }
            openOnClick.current = !open
            // Defer Radix's pointer-down toggle until click, which dnd-kit suppresses after a drag.
            listeners?.onPointerDown?.(event)
            event.preventDefault()
          }}
          onClick={(event) => {
            if (draggable && !event.ctrlKey) {
              onOpenChange(event.detail === 0 ? !open : openOnClick.current)
            }
          }}
        />
      </DropdownMenuTrigger>
    </RailItem>
  )
}
