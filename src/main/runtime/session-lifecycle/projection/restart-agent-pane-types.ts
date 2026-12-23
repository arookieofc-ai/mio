import type { RuntimeTerminalCreate } from '../../../../shared/terminal/runtime/runtime-terminal-create-contract'
import type { PaneRestartWorker } from '../../terminal/lifecycle/pane-restart-worker'

export type AgentPaneRestartRefusal =
  /** Not a live terminal of this host's own (an SSH relay or another server's pane). */
  | 'not_local'
  /** A client viewing the pane would be left on a dead pane by an older Mio. */
  | 'viewer_cannot_follow'
  | 'no_resume_command'
  | 'busy'
  /** The saved layout gives the pane to another terminal or lacks its tab: the binding retire after
   *  the stop would refuse, leaving no replacement. */
  | 'saved_layout_differs'
  /** The stop was sent but its exit unconfirmed: the terminal may still end, with no replacement. */
  | 'stop_failed'
  /** Stopped, but no new terminal took the pane: it is left as a slept pane, so its next view
   *  starts it afresh and resumes the conversation. */
  | 'create_failed'

export type AgentPaneRestartResult =
  | {
      ok: true
      ptyId: string
      terminal?: RuntimeTerminalCreate
      keptOldAccount?: true
    }
  | { ok: false; reason: AgentPaneRestartRefusal }

/** The usage-limit switch's automatic restart guards and its pre-held worker. */
export type AgentPaneRestartAutomatic = {
  beforeStop: () => boolean
  afterStop: (paneKey: string) => void
  beforeLaunch: () => boolean
  /** A pre-captured worker for the dispatch the pane ran; a fresh capture happens at the restart
   *  when absent. The held worker is released (or re-bound to the replacement) at `finish`. */
  worker?: PaneRestartWorker
  /** Last-check that the pane's account is still the restart's target; a `false` aborts the
   *  worker handoff so a later dispatch keeps the conversation. */
  sameAccount?: () => boolean
}
