import type React from 'react'
import { nextAppRailFocusIndex } from './app-rail-roving-focus'
import { APP_RAIL_ITEM_ATTRIBUTE, isAppRailItemId } from './AppRailButton'

export const APP_RAIL_TOOL_FOCUS_PREFIX = 'activity:'

export function appRailToolFocusId(activityId: string): string {
  return `${APP_RAIL_TOOL_FOCUS_PREFIX}${activityId}`
}

export function appRailFocusIdFromElement(element: Element | null): string | null {
  if (!element) {
    return null
  }
  const railEl = element.closest(`[${APP_RAIL_ITEM_ATTRIBUTE}], [data-activity-item-id]`)
  if (!railEl) {
    return null
  }
  const railItemId = railEl.getAttribute(APP_RAIL_ITEM_ATTRIBUTE)
  if (isAppRailItemId(railItemId)) {
    return railItemId
  }
  const activityId = railEl.getAttribute('data-activity-item-id')
  return activityId ? appRailToolFocusId(activityId) : null
}

export function findAppRailFocusableById(
  toolbar: HTMLElement | null,
  focusId: string
): HTMLElement | null {
  if (!toolbar) {
    return null
  }
  if (focusId.startsWith(APP_RAIL_TOOL_FOCUS_PREFIX)) {
    const activityId = focusId.slice(APP_RAIL_TOOL_FOCUS_PREFIX.length)
    return (
      Array.from(toolbar.querySelectorAll<HTMLElement>('[data-activity-item-id]')).find(
        (node) => node.getAttribute('data-activity-item-id') === activityId
      ) ?? null
    )
  }
  return toolbar.querySelector<HTMLElement>(`[${APP_RAIL_ITEM_ATTRIBUTE}="${focusId}"]`)
}

export function handleAppRailKeyDown(
  event: React.KeyboardEvent<HTMLDivElement>,
  toolbar: HTMLDivElement | null
): void {
  const items = Array.from(
    toolbar?.querySelectorAll<HTMLElement>(
      `[${APP_RAIL_ITEM_ATTRIBUTE}], [data-activity-item-id]`
    ) ?? []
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

export function appRailFocusedItem(event: React.FocusEvent<HTMLDivElement>): string | null {
  return event.target instanceof HTMLElement ? appRailFocusIdFromElement(event.target) : null
}
