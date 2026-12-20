import type React from 'react'
import { nextAppRailFocusIndex } from './app-rail-roving-focus'
import { APP_RAIL_ITEM_ATTRIBUTE, isAppRailItemId, type AppRailItemId } from './AppRailButton'

export function handleAppRailKeyDown(
  event: React.KeyboardEvent<HTMLDivElement>,
  toolbar: HTMLDivElement | null
): void {
  const items = Array.from(
    toolbar?.querySelectorAll<HTMLElement>(`[${APP_RAIL_ITEM_ATTRIBUTE}]`) ?? []
  )
  const target = event.target
  const index = target instanceof HTMLElement ? items.indexOf(target) : -1
  if (index === -1) {
    return
  }
  if (
    event.key === 'ArrowDown' &&
    items[index].getAttribute(APP_RAIL_ITEM_ATTRIBUTE) === 'account'
  ) {
    return
  }
  const next = nextAppRailFocusIndex(event.key, index, items.length)
  if (next === null) {
    return
  }
  event.preventDefault()
  items[next].focus()
}

export function appRailFocusedItem(event: React.FocusEvent<HTMLDivElement>): AppRailItemId | null {
  const itemId =
    event.target instanceof HTMLElement ? event.target.getAttribute(APP_RAIL_ITEM_ATTRIBUTE) : null
  return isAppRailItemId(itemId) ? itemId : null
}
