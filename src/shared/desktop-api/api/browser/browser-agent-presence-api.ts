import type { OnDesktopEvent } from '../../desktop-contracts'
import type {
  BrowserAgentActivityEvent,
  BrowserAgentCursorEvent,
  BrowserAgentViewportEvent
} from '../../../browser/automation/browser-agent-activity-contract'
import type { DesktopBrowserBridgeHostNotice } from '../../../browser/client-hosting/desktop-browser-bridge-host-control-contract'

/** window.api.browser members through which main shows an agent driving a page. */
export type BrowserAgentPresenceApi = {
  /** Main asks the pane to keep the user's focus through an agent press; `ready` answers it. */
  onAgentInputFocusGuard: OnDesktopEvent<{ browserPageId: string; token: string; active: boolean }>
  agentInputFocusGuardReady: (token: string, composing: boolean) => void
  /** Main marks the pages an agent drives; the tab strip badges them. */
  onAgentActivity: OnDesktopEvent<BrowserAgentActivityEvent>
  /** Main shows the agent's pointer before its input; `agentCursorArrived` answers awaited moves. */
  onAgentCursor: OnDesktopEvent<BrowserAgentCursorEvent>
  agentCursorArrived: (sequence: number) => void
  /** The pane sizes its page box to an agent's viewport, as a preset does. */
  onAgentViewportApplied?: OnDesktopEvent<BrowserAgentViewportEvent>
  /** Main says, once per SSH host, that the host started controlling a browser tab. */
  onRemoteHostControlNotice?: OnDesktopEvent<DesktopBrowserBridgeHostNotice>
  /** Detaches the host from desktop browser tabs until Mio restarts or the host is re-enabled. */
  stopRemoteHostControl?: (targetId: string) => Promise<void>
  /** Turns the host's browser-control setting off; false when the host's settings are Mio's own. */
  disallowRemoteHostControl?: (targetId: string) => Promise<boolean>
}
