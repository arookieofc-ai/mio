import type { TerminalAgent } from '../../../../shared/agent-status/identity/terminal-agent'
import type { RuntimePtyWorktreeRecord } from '../records/runtime-terminal-state-records'
import type { RuledScreen } from './screen-input-veto'
import { buildTerminalWaitText } from './terminal-wait-tail-state'
import { hasQuietReadyScreen } from './tui-idle-evidence'
import { ptyTuiIdleEvidence, type TuiIdleEvidenceSource } from './tui-idle-evidence-source'

const MAX_DISCOVERY_ATTEMPTS = 3

function isStatuslessAtRestAgent(agent: TerminalAgent | null): agent is 'antigravity' | 'codex' {
  return agent === 'antigravity' || agent === 'codex'
}

export class StatuslessAgentDiscoveryRetries {
  private readonly attemptsByPtyId = new Map<string, number>()
  private readonly inFlightTokenByPtyId = new Map<string, number>()
  private nextToken = 0

  reset(ptyId: string): void {
    this.attemptsByPtyId.delete(ptyId)
    this.inFlightTokenByPtyId.delete(ptyId)
  }

  begin(ptyId: string, freshTrigger: boolean): number | null {
    if (this.inFlightTokenByPtyId.has(ptyId)) {
      return null
    }
    if (freshTrigger) {
      this.attemptsByPtyId.delete(ptyId)
    }
    const attempts = this.attemptsByPtyId.get(ptyId) ?? 0
    if (attempts >= MAX_DISCOVERY_ATTEMPTS) {
      return null
    }
    this.attemptsByPtyId.set(ptyId, attempts + 1)
    const token = ++this.nextToken
    this.inFlightTokenByPtyId.set(ptyId, token)
    return token
  }

  finish(
    ptyId: string,
    token: number,
    identified: boolean
  ): { stale: true } | { stale: false; shouldRetry: boolean } {
    if (this.inFlightTokenByPtyId.get(ptyId) !== token) {
      return { stale: true }
    }
    this.inFlightTokenByPtyId.delete(ptyId)
    if (identified) {
      this.attemptsByPtyId.delete(ptyId)
      return { stale: false, shouldRetry: false }
    }
    return {
      stale: false,
      shouldRetry:
        (this.attemptsByPtyId.get(ptyId) ?? MAX_DISCOVERY_ATTEMPTS) < MAX_DISCOVERY_ATTEMPTS
    }
  }
}

export type StatuslessMailAdmissionDeps = {
  getPty: (ptyId: string) => RuntimePtyWorktreeRecord | undefined
  getPaneTerminalAgent: (ptyId: string) => TerminalAgent | null
  readCaughtUpRuledScreen: (ptyId: string) => RuledScreen | null
  tuiIdleEvidenceSource: TuiIdleEvidenceSource
  hasDeliverableMail: (ptyId: string) => boolean
  refreshForegroundAgent: (ptyId: string) => Promise<boolean>
  isAgentSettledForDelivery: (ptyId: string) => boolean
  markLiveIdleWithoutDelivering: (ptyId: string, title: string) => void
  armDeliveryRecheck: (ptyId: string) => void
  discoveryRetries: StatuslessAgentDiscoveryRetries
}

export function isStatuslessPty(
  pty: Pick<RuntimePtyWorktreeRecord, 'lastAgentStatusObservedLive' | 'lastAgentStatus'>
): boolean {
  return !pty.lastAgentStatusObservedLive || pty.lastAgentStatus === null
}

export function hasQuietStatuslessComposer(
  pty: RuntimePtyWorktreeRecord,
  deps: Pick<
    StatuslessMailAdmissionDeps,
    'getPaneTerminalAgent' | 'readCaughtUpRuledScreen' | 'tuiIdleEvidenceSource'
  >
): boolean {
  const agent = deps.getPaneTerminalAgent(pty.ptyId)
  if (!isStatuslessAtRestAgent(agent) || !deps.readCaughtUpRuledScreen(pty.ptyId)) {
    return false
  }
  const evidence = ptyTuiIdleEvidence(deps.tuiIdleEvidenceSource, pty, () =>
    buildTerminalWaitText(pty.tailBuffer, pty.tailPartialLine, pty.preview)
  )
  return hasQuietReadyScreen(
    evidence.record,
    agent,
    evidence.readQuietReadyBodyEvidence,
    evidence.quiescenceMs
  )
}

export function prepareUnverifiedStatuslessMail(
  ptyId: string,
  deps: StatuslessMailAdmissionDeps,
  freshTrigger: boolean,
  onIdentified: () => void
): void {
  const pty = deps.getPty(ptyId)
  if (!pty?.connected || !isStatuslessPty(pty) || !deps.hasDeliverableMail(ptyId)) {
    return
  }
  const agent = deps.getPaneTerminalAgent(ptyId)
  if (agent !== null && !isStatuslessAtRestAgent(agent)) {
    return
  }
  if (agent === null) {
    const token = deps.discoveryRetries.begin(ptyId, freshTrigger)
    if (token === null) {
      return
    }
    const settle = (): void => {
      const current = deps.getPaneTerminalAgent(ptyId)
      const outcome = deps.discoveryRetries.finish(ptyId, token, current !== null)
      if (outcome.stale) {
        return
      }
      if (isStatuslessAtRestAgent(current)) {
        onIdentified()
      } else if (
        outcome.shouldRetry &&
        deps.getPty(ptyId)?.connected &&
        current === null &&
        deps.hasDeliverableMail(ptyId)
      ) {
        deps.armDeliveryRecheck(ptyId)
      }
    }
    void deps.refreshForegroundAgent(ptyId).then(settle, settle)
    return
  }
  deps.discoveryRetries.reset(ptyId)
  if (hasQuietStatuslessComposer(pty, deps) && deps.isAgentSettledForDelivery(ptyId)) {
    deps.markLiveIdleWithoutDelivering(ptyId, pty.lastOscTitle ?? '')
  } else {
    deps.armDeliveryRecheck(ptyId)
  }
}
