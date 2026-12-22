// The in-place restart's pane claim, stop and worker handoff under one owner.

import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { RuntimePtyController } from '../../../runtime/terminal/lifecycle/runtime-pty-controller-contract'
import type { RuntimePtyWorktreeRecord } from '../../../runtime/terminal/records/runtime-terminal-state-records'
import type { TerminalIntentionalStops } from '../../../runtime/terminal/stop/terminal-intentional-stops'

export type AgentPaneRestartStopResult<Refusal extends string> =
  | { ok: true; stopped: true; release: () => void }
  | {
      ok: false
      refusal: Refusal | 'busy' | 'stop_failed'
      stopped: boolean
      release: () => void
    }

/** Holds the pane's create claim across stop→create, acquires the restart's pre-held worker, then
 *  stops the terminal as 'replaced-resume' (the held worker owns the exit) or 'replaced'. */
export async function stopAgentPaneForRestart<Refusal extends string>(args: {
  ptyController: RuntimePtyController
  intentionalPtyStops: TerminalIntentionalStops
  pty: RuntimePtyWorktreeRecord
  tabId: string
  leafId: string
  providerSession: AgentProviderSessionMetadata | null
  worker?: { dispatched: boolean; acquire: () => boolean; stopped: () => void }
  claimReplacement?: () => boolean
  checkBeforeStop: () => Refusal | null
}): Promise<AgentPaneRestartStopResult<Refusal>> {
  const { ptyController, pty, tabId, leafId, providerSession, checkBeforeStop } = args
  let stopped = false
  let releasePaneCreate: (() => void) | undefined
  const release = () => releasePaneCreate?.()
  const fail = (refusal: Refusal | 'busy' | 'stop_failed') => ({
    ok: false as const,
    refusal,
    stopped,
    release
  })
  const initialRefusal = checkBeforeStop()
  if (initialRefusal) {
    return fail(initialRefusal)
  }
  releasePaneCreate = ptyController.claimStablePaneCreate?.({
    worktreeId: pty.worktreeId,
    connectionId: null,
    tabId,
    leafId
  })
  if (args.worker?.acquire() === false) {
    return fail('busy')
  }
  const refusal = checkBeforeStop()
  if (refusal || args.claimReplacement?.() === false) {
    return fail(refusal ?? 'busy')
  }
  const settleStop = args.intentionalPtyStops.mark(
    pty.ptyId,
    // A pre-held worker owns the exit already. A late exit must never open a second hold.
    providerSession && !args.worker?.dispatched ? 'replaced-resume' : 'replaced',
    pty.incarnationId ?? null
  )
  try {
    stopped = (await ptyController.stopAndWait?.(pty.ptyId)) === true
    if (stopped) {
      args.worker?.stopped()
    }
  } finally {
    settleStop(stopped)
  }
  return stopped ? { ok: true as const, stopped, release } : fail('stop_failed')
}
