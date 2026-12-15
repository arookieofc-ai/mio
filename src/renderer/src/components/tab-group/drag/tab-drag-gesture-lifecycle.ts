import { useCallback, useRef, type RefObject } from 'react'
import { acquireWebviewsDragPassthrough } from '../../browser-pane/host-guest/drag/webview-drag-passthrough'
import { installTabDragMissedEndListeners } from './tab-drag-missed-end-listeners'

/** Safety cap if main’s answer or frame never arrives while a drop holds webview passthrough. */
const WEBVIEW_DRAG_PASSTHROUGH_SETTLE_CAP_MS = 10_000

function listenForDragSettlement(finish: () => void): () => void {
  function onKeydown(event: KeyboardEvent): void {
    if (event.code === 'Escape') {
      finish()
    }
  }
  window.addEventListener('pointerdown', finish, { capture: true })
  window.addEventListener('blur', finish)
  window.addEventListener('keydown', onKeydown, { capture: true })
  const timer = window.setTimeout(finish, WEBVIEW_DRAG_PASSTHROUGH_SETTLE_CAP_MS)
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('pointerdown', finish, { capture: true })
    window.removeEventListener('blur', finish)
    window.removeEventListener('keydown', onKeydown, { capture: true })
  }
}

/** Own webview passthrough and missed-end fallback for the drag; release both when the root detaches. */
export function useTabDragGestureLifecycle({
  clearDragStateRef,
  tabDragActiveRef
}: {
  clearDragStateRef: RefObject<() => void>
  tabDragActiveRef: RefObject<boolean>
}): {
  acquireWebviewDragPassthrough: () => void
  holdWebviewDragPassthrough: () => () => void
  installMissedEndFallback: () => void
  releaseMissedEndFallback: () => void
  releaseWebviewDragPassthrough: () => void
  setDragRootNode: (node: HTMLDivElement | null) => void
} {
  const releaseWebviewDragPassthroughRef = useRef<(() => void) | null>(null)
  const cleanupHeldPassthroughRef = useRef<(() => void) | null>(null)
  const releaseMissedEndFallbackRef = useRef<(() => void) | null>(null)

  const releaseWebviewDragPassthrough = useCallback(() => {
    cleanupHeldPassthroughRef.current?.()
    cleanupHeldPassthroughRef.current = null
    releaseWebviewDragPassthroughRef.current?.()
    releaseWebviewDragPassthroughRef.current = null
  }, [])

  const releaseMissedEndFallback = useCallback(() => {
    releaseMissedEndFallbackRef.current?.()
    releaseMissedEndFallbackRef.current = null
  }, [])

  const installMissedEndFallback = useCallback(() => {
    releaseMissedEndFallback()
    releaseMissedEndFallbackRef.current = installTabDragMissedEndListeners(() => {
      if (tabDragActiveRef.current) {
        clearDragStateRef.current()
      }
    })
  }, [clearDragStateRef, releaseMissedEndFallback, tabDragActiveRef])

  const acquireWebviewDragPassthrough = useCallback(() => {
    // Pointer-based dnd-kit drags bypass native drag listeners, so enable webview passthrough explicitly.
    releaseWebviewDragPassthrough()
    releaseWebviewDragPassthroughRef.current = acquireWebviewsDragPassthrough()
  }, [releaseWebviewDragPassthrough])

  /** Keep passthrough after the gesture ends until the owner answers, an interrupt, or the safety cap. */
  const holdWebviewDragPassthrough = useCallback((): (() => void) => {
    const release = releaseWebviewDragPassthroughRef.current
    if (!release) {
      return () => {}
    }
    const releaseToken = release
    cleanupHeldPassthroughRef.current?.()
    const cleanup = listenForDragSettlement(finish)
    cleanupHeldPassthroughRef.current = cleanup
    function finish(): void {
      if (cleanupHeldPassthroughRef.current !== cleanup) {
        return
      }
      cleanupHeldPassthroughRef.current = null
      cleanup()
      if (releaseWebviewDragPassthroughRef.current === releaseToken) {
        releaseWebviewDragPassthroughRef.current = null
        releaseToken()
      }
    }
    return finish
  }, [])

  const setDragRootNode = useCallback(
    (node: HTMLDivElement | null): void => {
      if (node) {
        return
      }
      // Root teardown must release both webview passthrough and global missed-end listeners.
      releaseWebviewDragPassthrough()
      releaseMissedEndFallback()
    },
    [releaseMissedEndFallback, releaseWebviewDragPassthrough]
  )

  return {
    acquireWebviewDragPassthrough,
    holdWebviewDragPassthrough,
    installMissedEndFallback,
    releaseMissedEndFallback,
    releaseWebviewDragPassthrough,
    setDragRootNode
  }
}
