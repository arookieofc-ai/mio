import { useEffect } from 'react'
import { isLinuxUserAgent, isMacUserAgent } from '@/app-shell/platform/user-agent-platform'
import {
  consumePrimarySelectionNativePasteSuppression,
  readPrimarySelectionText,
  setPrimarySelectionEnabled,
  setPrimarySelectionText
} from '@/lib/clipboard/primary-selection/primary-selection'
import {
  findEditablePrimarySelectionPasteTarget,
  pastePrimarySelectionTextIntoTarget,
  type EditablePrimarySelectionPasteTarget
} from '@/lib/clipboard/primary-selection/primary-selection-paste'
import { readCurrentPrimarySelectionText } from '@/lib/clipboard/primary-selection/primary-selection-capture'

const PRIMARY_SELECTION_PENDING_TARGET_TTL_MS = 750

export function resolvePrimarySelectionMiddleClickPaste(
  setting: boolean | undefined,
  userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent
): boolean {
  return setting ?? isDefaultPrimarySelectionMiddleClickPasteUserAgent(userAgent)
}

export function isDefaultPrimarySelectionMiddleClickPasteUserAgent(
  userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent
): boolean {
  return isLinuxUserAgent(userAgent) || isMacUserAgent(userAgent)
}

function captureCurrentSelection(): void {
  const text = readCurrentPrimarySelectionText()
  if (text) {
    setPrimarySelectionText(text)
  }
}

function suppressEvent(event: Event): void {
  event.preventDefault()
  event.stopPropagation()
  event.stopImmediatePropagation()
}

// Scope armed suppression to xterm’s helper textarea so unrelated document pastes survive.
function isTerminalNativePasteTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false
  }
  return target.classList.contains('xterm-helper-textarea') || target.closest('.xterm') !== null
}

function isPrimarySelectionPasteTargetCurrent(
  target: EditablePrimarySelectionPasteTarget
): boolean {
  const activeElement = target.ownerDocument.activeElement
  return (
    target.isConnected &&
    activeElement instanceof Node &&
    (activeElement === target || target.contains(activeElement))
  )
}

export function usePrimarySelectionPaste(enabled: boolean): void {
  useEffect(() => {
    setPrimarySelectionEnabled(enabled)
    // Linux opt-out must still suppress Chromium's native primary paste.
    if (!enabled && !isLinuxUserAgent()) {
      return
    }

    let pendingMiddleTarget: EditablePrimarySelectionPasteTarget | null = null
    let pendingMiddleUntil = 0

    const targetMatchesPending = (target: EventTarget | null): boolean => {
      if (!pendingMiddleTarget || !(target instanceof Node)) {
        return false
      }
      return target === pendingMiddleTarget || pendingMiddleTarget.contains(target)
    }

    const onMouseDown = (event: MouseEvent): void => {
      if (event.button !== 1) {
        return
      }
      const target = findEditablePrimarySelectionPasteTarget(event.target)
      if (target) {
        pendingMiddleTarget = target
        // Keep native middle-click follow-up ownership within the same gesture.
        pendingMiddleUntil = Date.now() + PRIMARY_SELECTION_PENDING_TARGET_TTL_MS
      }
    }

    const suppressPendingPasteInput = (event: InputEvent | ClipboardEvent): void => {
      const isPasteInputEvent =
        typeof InputEvent !== 'function' ||
        !(event instanceof InputEvent) ||
        event.inputType === 'insertFromPaste'
      if (!isPasteInputEvent) {
        return
      }
      if (
        pendingMiddleTarget &&
        Date.now() <= pendingMiddleUntil &&
        targetMatchesPending(event.target)
      ) {
        suppressEvent(event)
        return
      }
      // Terminal-owned paste lacks a pending DOM target; consume its arm once on xterm’s surface so later/unrelated pastes survive.
      if (
        isTerminalNativePasteTarget(event.target) &&
        consumePrimarySelectionNativePasteSuppression()
      ) {
        suppressEvent(event)
      }
    }

    let captureTimer: number | null = null

    const scheduleCapture = (): void => {
      if (captureTimer !== null) {
        window.clearTimeout(captureTimer)
      }
      captureTimer = window.setTimeout(() => {
        captureTimer = null
        captureCurrentSelection()
      }, 100)
    }

    const onMouseUp = (event: MouseEvent): void => {
      if (!enabled) {
        // Prevent native paste without stopping TUI middle-click reports.
        if (event.button === 1) {
          event.preventDefault()
        }
        pendingMiddleTarget = null
        return
      }
      if (event.button !== 1 || !pendingMiddleTarget || Date.now() > pendingMiddleUntil) {
        pendingMiddleTarget = null
        return
      }

      const target = pendingMiddleTarget
      pendingMiddleTarget = null
      suppressEvent(event)
      const point = {
        clientX: event.clientX,
        clientY: event.clientY
      }
      void readPrimarySelectionText().then((text) => {
        // Async selection reads must revalidate focus before mutating/refocusing the original target.
        if (!text || !isPrimarySelectionPasteTargetCurrent(target)) {
          return
        }
        void pastePrimarySelectionTextIntoTarget(target, text, point).catch(() => {})
      })
    }

    const onAuxClick = (event: MouseEvent): void => {
      if (event.button !== 1) {
        return
      }
      if (!enabled) {
        event.preventDefault()
      } else if (findEditablePrimarySelectionPasteTarget(event.target)) {
        suppressEvent(event)
      }
    }

    if (enabled) {
      document.addEventListener('selectionchange', scheduleCapture)
      document.addEventListener('mouseup', scheduleCapture, true)
      document.addEventListener('keyup', scheduleCapture, true)
    }
    document.addEventListener('mousedown', onMouseDown, true)
    document.addEventListener('beforeinput', suppressPendingPasteInput, true)
    document.addEventListener('paste', suppressPendingPasteInput, true)
    document.addEventListener('mouseup', onMouseUp, true)
    document.addEventListener('auxclick', onAuxClick, true)

    return () => {
      setPrimarySelectionEnabled(false)
      if (captureTimer !== null) {
        window.clearTimeout(captureTimer)
      }
      if (enabled) {
        document.removeEventListener('selectionchange', scheduleCapture)
        document.removeEventListener('mouseup', scheduleCapture, true)
        document.removeEventListener('keyup', scheduleCapture, true)
      }
      document.removeEventListener('mousedown', onMouseDown, true)
      document.removeEventListener('beforeinput', suppressPendingPasteInput, true)
      document.removeEventListener('paste', suppressPendingPasteInput, true)
      document.removeEventListener('mouseup', onMouseUp, true)
      document.removeEventListener('auxclick', onAuxClick, true)
    }
  }, [enabled])
}
