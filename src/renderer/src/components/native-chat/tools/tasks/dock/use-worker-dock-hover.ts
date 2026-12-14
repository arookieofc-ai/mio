import { useEffect, useRef, type PointerEvent, type RefObject } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { workerDockScope } from './WorkerDockPill'

const OPEN_DELAY = 120
const CLOSE_DELAY = 250
// A row's dialog or menu is portalled out of the card: one focus moved into from the dock keeps a
// keyboard-opened panel. Pointer leave ignores dialogs.
const KEEPS_OPEN = '[role="dialog"],[role="alertdialog"],[role="menu"]'

/** A dialog or menu open in this pane, or portalled outside every pane; one in another pane's
 *  chat (its subagent sheet) is that pane's business. */
function heldOpen(root: Element): boolean {
  const pane = root.closest('[data-native-chat-root]')
  return [...document.querySelectorAll(KEEPS_OPEN)].some((element) => {
    const owner = element.closest('[data-native-chat-root]')
    return owner === null || owner === pane
  })
}

/** How the panel opened: a mouse resting on the chip (folds once the pointer is off the chip and
 *  card, whatever happened meanwhile), a pointer press on it (pinned until dismissed), or a key on
 *  it (kept while focus is in the dock or in a dialog opened from it). */
type WorkerDockOpener = 'hover' | 'press' | 'key'

/** A mouse resting on the chip opens it, and this hook owns every self-close: leaving folds it
 *  after a beat. A press on the chip pins what it opens until dismissed; a key's stays while focus
 *  is in the dock. */
export function useWorkerDockHover({
  root,
  card,
  shown,
  placement,
  expanded,
  onOpen,
  onClose,
  onEnter,
  onLeave
}: {
  root: RefObject<HTMLElement | null>
  card: RefObject<HTMLElement | null>
  /** The chip is drawn: hidden under the pointer, it never reports the pointer leaving. */
  shown: boolean
  /** The slot the chip draws in: moved to another, this pane's Jump to latest is looked up again. */
  placement: HTMLElement | null
  expanded: boolean
  onOpen: () => void
  onClose: () => void
  /** Every pointer's entry and exit, touch included. */
  onEnter: () => void
  onLeave: () => void
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const opener = useRef<WorkerDockOpener | null>(null)
  const pointerInside = useRef(false)
  // The pointer on the dock, or on Jump to latest above the open panel: each reports its own leave.
  const pointerOnJump = useRef(false)
  const inside = () => pointerInside.current || pointerOnJump.current
  // A dialog or menu focus moved into straight from the dock: a row's, not the page's (a tour card).
  const dockDialog = useRef<Element | null>(null)
  // Where the folded chip was when the pointer opened it, and a press there to swallow.
  const origin = useRef<DOMRect | null>(null)
  const swallow = useRef(false)
  const cancel = () => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }
  const open = useLatestHandler(() => {
    timer.current = null
    opener.current = 'hover'
    // Reopened mid-fold, the card is not the chip's footprint yet: nothing to swallow.
    const folding = card.current?.querySelector('[data-worker-dock-morph-row]')
    origin.current = folding ? null : (card.current?.getBoundingClientRect() ?? null)
    onOpen()
  })
  const dismiss = useLatestHandler(() => {
    cancel()
    opener.current = null
    onClose()
  })
  const settle = useLatestHandler(() => {
    timer.current = null
    const element = root.current
    if (!element || inside()) {
      return
    }
    const active = document.activeElement
    const dialog = dockDialog.current
    if (
      opener.current === 'key' &&
      (element.contains(active) || (dialog?.isConnected && dialog.contains(active)))
    ) {
      return
    }
    dismiss()
  })
  // Each time something that holds the panel lets go, it closes a beat later unless another holds.
  const recheck = useLatestHandler(() => {
    cancel()
    if (expanded && (opener.current === 'hover' || opener.current === 'key')) {
      timer.current = setTimeout(settle, CLOSE_DELAY)
    }
  })
  useEffect(() => {
    if (!expanded) {
      // Closed some other way (outside press, Escape, the chip): no close is left to run.
      if (opener.current) {
        cancel()
      }
      opener.current = null
      dockDialog.current = null
      return
    }
    // Opened by the pointer while focus stays elsewhere: Escape folds it first, before the message
    // box takes Escape (to stop a turn), unless a dialog or menu is open to take it.
    const key = (event: KeyboardEvent) => {
      // Focus inside the dock: its own Escape folds it and brings focus back to the chip.
      if (
        event.key === 'Escape' &&
        opener.current === 'hover' &&
        root.current &&
        !root.current.contains(document.activeElement) &&
        !heldOpen(root.current)
      ) {
        event.preventDefault()
        event.stopPropagation()
        dismiss()
      }
    }
    // A keyboard-opened panel follows focus: into the dock, into a dialog opened from it, or away
    // (a dialog closing moves focus too).
    const focusMoved = (event: FocusEvent) => {
      if (opener.current !== 'key') {
        return
      }
      if (event.type === 'focusin' && event.target instanceof Element) {
        const dialog = event.target.closest(KEEPS_OPEN)
        const from = event.relatedTarget
        if (
          dialog &&
          from instanceof Node &&
          (root.current?.contains(from) || dockDialog.current?.contains(from))
        ) {
          dockDialog.current = dialog
        }
      }
      if (!inside()) {
        recheck()
      }
    }
    document.addEventListener('keydown', key, true)
    document.addEventListener('focusin', focusMoved, true)
    document.addEventListener('focusout', focusMoved, true)
    return () => {
      document.removeEventListener('keydown', key, true)
      document.removeEventListener('focusin', focusMoved, true)
      document.removeEventListener('focusout', focusMoved, true)
    }
  }, [expanded, dismiss, recheck, root])
  useEffect(() => {
    if (shown) {
      return
    }
    // Hidden under the pointer: no leave will come, and nothing is left to open or keep open.
    pointerInside.current = false
    pointerOnJump.current = false
    cancel()
    if (expanded && (opener.current === 'hover' || opener.current === 'key')) {
      dismiss()
    }
  }, [shown, expanded, dismiss])
  useEffect(() => cancel, [])
  const mousePointer = (event: { pointerType: string }) =>
    event.pointerType === 'mouse' || event.pointerType === 'pen'
  const enterZone = (event: { pointerType: string }, zone: RefObject<boolean>) => {
    onEnter()
    if (!mousePointer(event)) {
      return
    }
    zone.current = true
    cancel()
    if (!expanded) {
      timer.current = setTimeout(open, OPEN_DELAY)
    }
  }
  const leaveZone = (event: { pointerType: string }, zone: RefObject<boolean>) => {
    onLeave()
    if (!mousePointer(event)) {
      return
    }
    zone.current = false
    recheck()
  }
  const enterJump = useLatestHandler((event: globalThis.PointerEvent) =>
    enterZone(event, pointerOnJump)
  )
  const leaveJump = useLatestHandler((event: globalThis.PointerEvent) =>
    leaveZone(event, pointerOnJump)
  )
  // Jump to latest rides just above the open panel: the pointer on it is still in the zone, so
  // reaching for it never closes the panel out from under it.
  useEffect(() => {
    const jump =
      expanded && shown
        ? workerDockScope(root.current)?.querySelector<HTMLElement>(
            '[data-native-chat-jump-latest]'
          )
        : null
    if (!jump) {
      return
    }
    jump.addEventListener('pointerenter', enterJump)
    jump.addEventListener('pointerleave', leaveJump)
    return () => {
      jump.removeEventListener('pointerenter', enterJump)
      jump.removeEventListener('pointerleave', leaveJump)
      // Its leave can no longer arrive (closed, or the chip moved to another slot's button).
      if (pointerOnJump.current) {
        pointerOnJump.current = false
        recheck()
      }
    }
  }, [expanded, shown, placement, root, enterJump, leaveJump, recheck])
  return {
    enter(event: PointerEvent) {
      enterZone(event, pointerInside)
    },
    leave(event: PointerEvent) {
      leaveZone(event, pointerInside)
    },
    /** The list opens above where the chip was, so a press the user aimed at the chip as it opened
     *  under the pointer lands on a row: there, it pins the list open instead of acting on the row. */
    pressCapture(event: PointerEvent) {
      swallow.current = false
      const at = origin.current
      if (
        !expanded ||
        opener.current !== 'hover' ||
        !mousePointer(event) ||
        event.button !== 0 ||
        !at ||
        event.clientX < at.left ||
        event.clientX > at.right ||
        event.clientY < at.top ||
        event.clientY > at.bottom
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      cancel()
      opener.current = null
      swallow.current = true
      // As a press on the chip itself would: focus comes to it, so Escape folds the pinned list.
      root.current
        ?.querySelector<HTMLElement>('[data-worker-dock-pill]')
        ?.focus({ preventScroll: true })
    },
    /** Drops the click that follows a press `pressCapture` used; a key's click (`detail` 0) is
     *  never that one, and clears a press that ended without a click (dragged away). */
    clickCapture(event: {
      detail: number
      preventDefault: () => void
      stopPropagation: () => void
    }) {
      const swallowed = swallow.current && event.detail > 0
      swallow.current = false
      if (swallowed) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    /** A pointer press on a chip the pointer opened pins it open; returns whether it was used so.
     *  A key's click opens a panel kept while focus stays in the dock; a touch press toggles. */
    press(click: { detail: number; nativeEvent: Event }): boolean {
      cancel()
      if (click.detail === 0) {
        opener.current = expanded ? null : 'key'
        return false
      }
      const by = 'pointerType' in click.nativeEvent ? click.nativeEvent.pointerType : ''
      if ((by === 'mouse' || by === 'pen') && expanded && opener.current === 'hover') {
        opener.current = null
        return true
      }
      opener.current = expanded ? null : 'press'
      return false
    }
  }
}
