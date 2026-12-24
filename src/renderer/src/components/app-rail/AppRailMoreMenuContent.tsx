import React, { useRef, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import {
  refocusTriggerIfFocusLost,
  useAppRailCustomizeLabel,
  useMenuHeldInPlace,
  type AppRailCustomizeRow
} from './app-rail-menu-focus'
import { AppRailCustomizeRows } from './AppRailCustomizeMenuContent'
import { AppRailPopupSide } from './app-rail-popup-side'

export type AppRailMoreDestination = {
  id: string
  label: string
  icon: React.ReactNode
  current: boolean
  onSelect: () => void
}

export function AppRailMoreMenuContent({
  destinations,
  customizeRows,
  triggerRef
}: {
  destinations: readonly AppRailMoreDestination[]
  customizeRows: readonly AppRailCustomizeRow[]
  triggerRef: React.RefObject<HTMLButtonElement | null>
}): React.JSX.Element {
  const popupSide = React.useContext(AppRailPopupSide)
  const customizeLabel = useAppRailCustomizeLabel()
  const customizeTriggerRef = useRef<HTMLDivElement>(null)
  const [customizeOpen, setCustomizeOpen] = useState(false)
  // Toggling a page on while folded adds a row above Customize; keep its submenu put.
  const customizeHeldInPlace = useMenuHeldInPlace(customizeOpen, customizeTriggerRef, customizeRows)

  return (
    <DropdownMenuContent
      side={popupSide}
      align="start"
      sideOffset={8}
      className="w-52"
      onCloseAutoFocus={() => refocusTriggerIfFocusLost(triggerRef.current)}
    >
      {destinations.map((destination) => (
        <DropdownMenuItem
          key={destination.id}
          onSelect={destination.onSelect}
          aria-current={destination.current ? 'page' : undefined}
        >
          {destination.icon}
          {destination.label}
        </DropdownMenuItem>
      ))}
      {destinations.length > 0 ? <DropdownMenuSeparator /> : null}
      <DropdownMenuSub open={customizeOpen} onOpenChange={setCustomizeOpen}>
        <DropdownMenuSubTrigger ref={customizeTriggerRef}>
          <SlidersHorizontal className="size-3.5" aria-hidden />
          {customizeLabel}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent scrollable {...customizeHeldInPlace}>
          <AppRailCustomizeRows rows={customizeRows} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </DropdownMenuContent>
  )
}
