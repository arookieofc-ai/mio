import { useLayoutEffect, useRef, type RefObject } from 'react'
import { getTitlebarSidebarToggle } from '@/app-shell/chrome/titlebar-sidebar-toggle-ref'
import { appRailFocusIdFromElement, findAppRailFocusableById } from './app-rail-keyboard'

/**
 * The rail item that owns the current focus: a rail button, a hosted tool button, or a menu opened from one
 * (followed back through each menu's `aria-labelledby` trigger, so a row in the account menu resolves to the
 * account button). Null elsewhere.
 */
export function railItemOwningFocus(toolbar: HTMLElement): string | null {
  let element: Element | null = document.activeElement
  // Menu → trigger hops; the rail's menus are one level deep today, the bound only guards against cycles.
  for (let hop = 0; element && hop < 4; hop++) {
    if (toolbar.contains(element)) {
      return appRailFocusIdFromElement(element)
    }
    const menu = element.closest('[role="menu"]')
    const triggerId = menu?.getAttribute('aria-labelledby')
    element = triggerId ? document.getElementById(triggerId) : null
  }
  return null
}

/**
 * Recovers rail focus after fold/unfold or visibility transitions and hands focus back to the titlebar toggle
 * if the rail unmounts while focused.
 */
export function useAppRailFocusRecovery({
  toolbarRef,
  transitionOwnerRef,
  renderedItems,
  shownDestinationsKey,
  showBotsInAppRail
}: {
  toolbarRef: RefObject<HTMLDivElement | null>
  transitionOwnerRef: RefObject<string | null>
  renderedItems: readonly string[]
  shownDestinationsKey: string
  showBotsInAppRail: boolean
}): void {
  const renderedKey = renderedItems.join(',')
  const renderedItemsRef = useRef(renderedItems)
  // An owner whose recovery frame has not run yet; a change that cancels the frame must hand it to the next one.
  const pendingRecoveryOwnerRef = useRef<string | null>(null)
  useLayoutEffect(() => {
    renderedItemsRef.current = renderedItems
  })
  useLayoutEffect(() => {
    const owner = transitionOwnerRef.current ?? pendingRecoveryOwnerRef.current
    transitionOwnerRef.current = null
    pendingRecoveryOwnerRef.current = owner
    if (!owner) {
      return
    }
    const frame = requestAnimationFrame(() => {
      pendingRecoveryOwnerRef.current = null
      const active = document.activeElement
      if (active && active !== document.body && active.isConnected) {
        return
      }
      const rendered = renderedItemsRef.current
      const home = rendered.includes(owner)
        ? owner
        : rendered.includes('more')
          ? 'more'
          : 'customize'
      findAppRailFocusableById(toolbarRef.current, home)?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [renderedKey, shownDestinationsKey, showBotsInAppRail, toolbarRef, transitionOwnerRef])

  useLayoutEffect(() => {
    const ownedToolbar = toolbarRef.current
    return () => {
      if (!ownedToolbar || railItemOwningFocus(ownedToolbar) === null) {
        return
      }
      const fallback = getTitlebarSidebarToggle()
      if (fallback) {
        fallback.focus({ preventScroll: true })
      } else {
        const active = document.activeElement
        if (active instanceof HTMLElement) {
          active.blur()
        }
      }
    }
  }, [toolbarRef])
}
