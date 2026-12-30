import type { JSONContent } from '@tiptap/react'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { createListenerSubscription } from '../../../../../shared/events/listener-set'

// Which Add to chat target list is open at a screen point; kept apart from the menu so editors
// can open it without loading the menu's components.
import type { LaunchSource } from '../../../../../shared/telemetry/schemas/telemetry-property-schemas'

export type AddToChatSource = {
  worktreeId: string
  quote: string
  launchSource: LaunchSource
  draftDocument?: JSONContent
  canSendPrompt?: (hostId?: ExecutionHostId) => boolean
}

type PointMenu = AddToChatSource & { x: number; y: number }
export type OpenPointMenu = PointMenu & { returnFocus: HTMLElement | null; cancelled: boolean }

let pointMenu: OpenPointMenu | null = null
const listeners = new Set<() => void>()

export function setPointMenu(next: OpenPointMenu | null): void {
  pointMenu = next
  listeners.forEach((listener) => listener())
}

export function readPointMenu(): OpenPointMenu | null {
  return pointMenu
}

export const subscribePointMenu = createListenerSubscription(listeners)

/** Opens the target list at a screen point, for surfaces with no menu of their own to nest it in. */
export function openAddToChatMenuAt(menu: PointMenu): void {
  const focused = document.activeElement
  setPointMenu({
    ...menu,
    returnFocus: focused instanceof HTMLElement && focused !== document.body ? focused : null,
    cancelled: false
  })
}
