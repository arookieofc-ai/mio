// Pin before layout; scrollMessageToTop releases the bottom pin so streaming cannot undo the jump; release once to avoid repeated scrolling or blocking diff reveals.

import { useEffectEvent, useLayoutEffect, useRef } from 'react'
import { nativeChatSlotIndexOf } from '../../conversation/slots/native-chat-transcript-slot-selection'
import type { NativeChatTranscriptSlot } from '../../conversation/slots/native-chat-transcript-slots'

export type NativeChatRailJump = {
  messageId: string
  requestId: number
  offset?: number
  highlight?: true
  signal?: AbortSignal
}

const MAX_LANDING_FRAMES = 12

// Releasing the virtualizer pin can remount a distant row before the first paint.
function highlightRailMessage(root: HTMLElement, selector: string): () => void {
  let animation: Animation | undefined
  let remaining = MAX_LANDING_FRAMES
  let frame = requestAnimationFrame(paint)
  function paint(): void {
    const row = root.querySelector<HTMLElement>(selector)
    if (!row) {
      if (--remaining > 0) {
        frame = requestAnimationFrame(paint)
      }
      return
    }
    const target = row.querySelector<HTMLElement>('[data-native-chat-user-bubble]') ?? row
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const ring = { outline: '2px solid var(--color-theme-accent)', outlineOffset: '-2px' }
    animation = target.animate?.(
      [ring, { ...ring, offset: 0.4 }, { ...ring, outlineColor: 'transparent' }],
      { duration: 1500, easing: reduced ? 'step-end' : 'linear' }
    )
    if (animation) {
      animation.onfinish = () => {
        animation = undefined
      }
    }
  }
  return () => {
    cancelAnimationFrame(frame)
    animation?.cancel()
  }
}

/** The transcript window's own slot row; an expanded tool run nests rows with the same `data-index`. */
export function nativeChatTranscriptSlotRow(
  scrollRoot: HTMLElement | null,
  index: number
): HTMLElement | null {
  const transcriptWindow = scrollRoot?.querySelector('[data-native-chat-window]')
  for (const child of transcriptWindow?.children ?? []) {
    if (child instanceof HTMLElement && child.dataset.index === String(index)) {
      return child
    }
  }
  return null
}

export function useNativeChatRailJumpLanding({
  railJump,
  slots,
  scrollRef,
  isVisible = true,
  scrollMessageToTop,
  onActivate,
  onScroll,
  release
}: {
  railJump: NativeChatRailJump | null
  slots: readonly NativeChatTranscriptSlot[]
  scrollRef: React.RefObject<HTMLDivElement | null>
  isVisible?: boolean
  scrollMessageToTop: (element: HTMLElement, edge?: 'start', inset?: number) => void
  onActivate: (id: string) => void
  onScroll?: () => void
  release: (request: null) => void
}): void {
  const servicedRef = useRef(0)
  const cancelHighlight = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => () => cancelHighlight.current?.(), [isVisible, scrollRef])
  const index = nativeChatSlotIndexOf(slots, railJump?.messageId)
  const alignRow = useEffectEvent((target: HTMLElement, offset: number | undefined) =>
    scrollMessageToTop(target, 'start', offset)
  )
  const notifyScroll = useEffectEvent(() => onScroll?.())
  const complete = useEffectEvent((jump: NativeChatRailJump, landed: boolean) => {
    servicedRef.current = jump.requestId
    if (landed) {
      onActivate(jump.messageId)
    }
    if (!jump.signal?.aborted) {
      release(null)
    }
  })
  useLayoutEffect(() => {
    const root = scrollRef.current
    if (
      !isVisible ||
      !root ||
      railJump === null ||
      railJump.signal?.aborted ||
      servicedRef.current === railJump.requestId
    ) {
      return
    }
    // The message left the transcript: nothing to scroll to or light.
    if (index < 0) {
      complete(railJump, false)
      return
    }
    const targetOf = (): HTMLElement | null => nativeChatTranscriptSlotRow(root, index)
    const finish = (target: HTMLElement | null): void => {
      if (target && railJump.highlight) {
        cancelHighlight.current?.()
        cancelHighlight.current = highlightRailMessage(
          root,
          `[data-native-chat-message-id="${CSS.escape(railJump.messageId)}"]`
        )
      }
      complete(railJump, target !== null)
    }
    const land = (): boolean => {
      const target = targetOf()
      if (!target) {
        return false
      }
      notifyScroll()
      alignRow(target, railJump.offset)
      finish(target)
      return true
    }
    // Keep the virtualizer pin while the row mounts after a distant jump.
    const observer = land()
      ? null
      : new MutationObserver(() => {
          if (!railJump.signal?.aborted && land()) {
            observer?.disconnect()
          }
        })
    observer?.observe(root, { childList: true, subtree: true })
    const cancel = (): void => {
      observer?.disconnect()
    }
    railJump.signal?.addEventListener('abort', cancel, { once: true })
    return () => {
      railJump.signal?.removeEventListener('abort', cancel)
      cancel()
    }
  }, [index, isVisible, railJump, scrollRef])
}
