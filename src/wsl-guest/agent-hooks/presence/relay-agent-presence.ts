import {
  ClaudeSessionContinuationTracker,
  resolvePaneClaudeContinuation
} from '../../../shared/agent-hook-listener/providers/claude/session-continuation/claude-session-continuation'
import type { AgentHookEventPayload } from '../../../shared/agent-hook-listener/listener-event'
import type { HookListenerState } from '../../../shared/agent-hook-listener/listener-state'
import { probeAgentProcessPresence } from '../../../shared/agent-status/process/agent-process-presence-probe'

export class RelayAgentPresence {
  private readonly pending = new WeakMap<AgentHookEventPayload, Promise<void>>()
  private readonly claudeContinuations = new ClaudeSessionContinuationTracker()

  constructor(private readonly state: Pick<HookListenerState, 'lastStatusByPaneKey'>) {}

  async check(
    row: AgentHookEventPayload | undefined,
    current: () => AgentHookEventPayload | undefined,
    publish: (event: AgentHookEventPayload) => void
  ): Promise<void> {
    if (row) {
      await this.followClaudeSessionContinuation(row, current, publish)
    }
    // Why re-read: a rebinding above replaced the cached row the probe must compare against.
    const owner = row ? current() : undefined
    if (!owner?.agentPresence?.process || owner.agentPresence.ended) {
      return
    }
    const existing = this.pending.get(owner)
    if (existing) {
      return existing
    }
    const presence = owner.agentPresence
    let suspended: boolean | undefined
    const check = probeAgentProcessPresence(presence.process, undefined, undefined, (observed) => {
      suspended = observed
    })
      .then((verdict) => {
        if (verdict === 'exited' && current() === owner) {
          publish({
            ...owner,
            isReplay: undefined,
            hookEventName: 'AgentProcessExit',
            agentPresence: { ...presence, ended: true }
          })
        } else if (current() === owner && (suspended === true) !== (presence.suspended === true)) {
          const { suspended: _suspended, ...unsuspended } = presence
          publish({
            ...owner,
            isReplay: undefined,
            hookEventName: undefined,
            hasExplicitPrompt: undefined,
            agentPresence: suspended ? { ...unsuspended, suspended: true } : unsuspended
          })
        }
      })
      .finally(() => this.pending.delete(owner))
    this.pending.set(owner, check)
    return check
  }

  /** Same rebinding as the client's hook server (#24117); the relay owns this host's transcripts. */
  private async followClaudeSessionContinuation(
    row: AgentHookEventPayload,
    current: () => AgentHookEventPayload | undefined,
    publish: (event: AgentHookEventPayload) => void
  ): Promise<void> {
    const next = await resolvePaneClaudeContinuation(
      this.claudeContinuations,
      this.state.lastStatusByPaneKey,
      row.paneKey
    )
    if (next && current() === row) {
      publish({
        ...row,
        providerSession: next,
        isReplay: true,
        hookEventName: undefined,
        hasExplicitPrompt: undefined
      })
    }
  }
}
