import type { AgentProcessPresence } from '../../../shared/agent-status/process/agent-process-presence'
import { isHostShuttingDown } from '../../startup/quit/host-shutdown-state'
import { recordAgentExit, repeatsAgentExit } from './agent-exit-evidence'
import type { PaneAgentIdentity } from './pane-agent-identity'
import { AgentHookServerState } from './server-state'

/** Records each agent exit; only a host shutdown keeps the pane's saved resume. */
export abstract class AgentHookServerPaneExit extends AgentHookServerState {
  /** Answers the ended presence to save, marked when the exit kept the pane's resume. */
  protected recordPaneAgentExit(
    paneKey: string,
    endedPresence: AgentProcessPresence,
    status = this.paneAgentIdentity(paneKey)?.status
  ): AgentProcessPresence {
    const paneKeys = this.paneKeysWithAliases(paneKey)
    const exitedAt = Date.now()
    const { resumeKept: _kept, ...presence } = endedPresence
    const prior = this.agentExitedAtByPaneKey.get(this.resolvePaneKeyAlias(paneKey))
    const repeat = repeatsAgentExit(prior, endedPresence, exitedAt)
    // A user's quit retires its resume; a host shutdown keeps the conversation for the next launch.
    const keepResume = repeat ? prior?.resumeKept === true : isHostShuttingDown()
    const ended: AgentProcessPresence = keepResume ? { ...presence, resumeKept: true } : presence
    recordAgentExit(this.agentExitedAtByPaneKey, paneKeys, ended, exitedAt)
    if (keepResume) {
      this.scheduleStatusPersist()
    } else if (!repeat) {
      this.retirePaneResume(paneKeys, status, exitedAt)
    }
    return ended
  }

  private paneKeysWithAliases(paneKey: string): Set<string> {
    const stable = this.resolvePaneKeyAlias(paneKey)
    const aliases = [...this.legacyPaneKeyAliases].filter(([, a]) => a.stablePaneKey === stable)
    return new Set([stable, paneKey, ...aliases.map(([aliasKey]) => aliasKey)])
  }

  private retirePaneResume(
    paneKeys: Set<string>,
    status: PaneAgentIdentity['status'] | undefined,
    exitedAt: number
  ): void {
    for (const key of paneKeys) {
      const saved = this.terminalPaneLifecycle?.retireSavedRecord?.(key, exitedAt)
      const agent = status?.agentType ?? saved?.agent
      const providerSession = status?.providerSession ?? saved?.providerSession
      if (agent && providerSession) {
        this.emitPaneStatusCleared({
          paneKey: key,
          refusedResume: {
            agent,
            providerSession,
            ...(status
              ? {
                  expectedStatus: {
                    paneKey: key,
                    receivedAt: status.receivedAt,
                    stateStartedAt: status.stateStartedAt
                  }
                }
              : {}),
            ...(saved && saved.updatedAt <= exitedAt
              ? {
                  expectedSavedRecord: {
                    paneKey: key,
                    capturedAt: saved.capturedAt,
                    updatedAt: saved.updatedAt
                  }
                }
              : {})
          }
        })
      }
    }
    this.scheduleStatusPersist()
  }
}
