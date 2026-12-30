import { useEffect, useRef } from 'react'
import { focusTerminalTabSurface } from '@/components/terminal-pane/input/focus/focus-terminal-tab-surface'
import { BROWSER_ADDRESS_BAR_FOCUS_REQUESTED_EVENT } from '@/constants/terminal'
import { useAppStore } from '../../../store/index'

const NEW_TAB_MENU_TERMINAL_FOCUS_RETRY_MS = 50
const NEW_TAB_MENU_TERMINAL_FOCUS_TIMEOUT_MS = 5000

function currentTime(): number {
  return Date.now()
}

type PendingFocus = { focus: () => void; synchronous?: true }

export function useTabBarCreateMenuFocusHandoff(worktreeId: string) {
  const pendingFocusRef = useRef<PendingFocus | null>(null)
  const pendingAnimationRef = useRef<number | null>(null)
  const pendingRetryRef = useRef<number | null>(null)
  const generationRef = useRef(0)

  const clearAnimation = (): void => {
    if (pendingAnimationRef.current !== null) {
      cancelAnimationFrame(pendingAnimationRef.current)
      pendingAnimationRef.current = null
    }
  }
  const clearRetry = (): void => {
    generationRef.current += 1
    if (pendingRetryRef.current !== null) {
      window.clearTimeout(pendingRetryRef.current)
      pendingRetryRef.current = null
    }
  }
  const cancelAll = (): void => {
    generationRef.current += 1
    pendingFocusRef.current = null
    clearAnimation()
    if (pendingRetryRef.current !== null) {
      window.clearTimeout(pendingRetryRef.current)
      pendingRetryRef.current = null
    }
  }
  const focusNewActiveTerminalWhenReady = (
    previousActiveTabId: string | null,
    expiresAt: number,
    generation: number
  ): void => {
    if (generation !== generationRef.current) {
      return
    }
    const state = useAppStore.getState()
    if (
      (state.activeTabType === 'terminal' || state.activeTabType === 'simulator') &&
      state.activeTabId &&
      state.activeTabId !== previousActiveTabId
    ) {
      focusTerminalTabSurface(state.activeTabId)
      return
    }
    if (currentTime() >= expiresAt) {
      return
    }
    pendingRetryRef.current = window.setTimeout(() => {
      pendingRetryRef.current = null
      focusNewActiveTerminalWhenReady(previousActiveTabId, expiresAt, generation)
    }, NEW_TAB_MENU_TERMINAL_FOCUS_RETRY_MS)
  }
  const queueFocusAfterNewTabMenuClose = (focus: () => void, synchronous?: true): void => {
    clearAnimation()
    clearRetry()
    pendingFocusRef.current = { focus, synchronous }
  }
  const queueNewActiveTerminalFocusAfterNewTabMenuClose = (): void => {
    const previousActiveTabId = useAppStore.getState().activeTabId
    queueFocusAfterNewTabMenuClose(() => {
      const generation = generationRef.current
      focusNewActiveTerminalWhenReady(
        previousActiveTabId,
        currentTime() + NEW_TAB_MENU_TERMINAL_FOCUS_TIMEOUT_MS,
        generation
      )
    })
  }
  const queueTerminalTabFocusAfterNewTabMenuClose = (tabId: string): void =>
    queueFocusAfterNewTabMenuClose(() => focusTerminalTabSurface(tabId))
  const runPendingNewTabMenuFocusAfterClose = (): void => {
    const pendingFocus = pendingFocusRef.current
    pendingFocusRef.current = null
    clearAnimation()
    clearRetry()
    if (pendingFocus?.synchronous) {
      pendingFocus.focus()
    } else if (pendingFocus) {
      pendingAnimationRef.current = requestAnimationFrame(() => {
        pendingAnimationRef.current = null
        pendingFocus.focus()
      })
    }
  }
  const clearPendingNewTabMenuFocusOnUnmount = useRef((node: HTMLDivElement | null): void => {
    if (node === null) {
      cancelAll()
    }
  }).current

  useEffect(() => {
    const cancelForBrowserAddressBar = (event: Event): void => {
      const scopeId = event instanceof CustomEvent ? event.detail?.scopeId : undefined
      if (scopeId === worktreeId) {
        cancelAll()
      }
    }
    window.addEventListener(BROWSER_ADDRESS_BAR_FOCUS_REQUESTED_EVENT, cancelForBrowserAddressBar)
    return () =>
      window.removeEventListener(
        BROWSER_ADDRESS_BAR_FOCUS_REQUESTED_EVENT,
        cancelForBrowserAddressBar
      )
  }, [worktreeId])
  useEffect(() => cancelAll, [])

  return {
    queueNewActiveTerminalFocusAfterNewTabMenuClose,
    queueTerminalTabFocusAfterNewTabMenuClose,
    queueFocusAfterNewTabMenuClose,
    runPendingNewTabMenuFocusAfterClose,
    clearPendingNewTabMenuFocusOnUnmount
  }
}
