import { paneIdentityKey } from '../../../../shared/workspace-layout/stable-pane-id'
import type { AgentStatusIpcPayload } from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { AgentPhase } from '../../../../shared/agent-status/lifecycle/agent-transitions'
import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { AgentPaneChange } from '../../../agent-hooks/observations/agent-transition-detector'
import { antigravityQuotaFailure } from '../../../acp/acp-dialects/antigravity-quota-notice'
import { claudeStopFailureFact } from '../../../claude/structured/journal/claude-usage-limits'
import { codexUsageLimitResetFromText } from '../../../codex/structured/catalog/codex-usage-limits'
import {
  TerminalAccountSwitch,
  type TerminalAccount,
  type TerminalAccountDeps,
  type TerminalProvider
} from './terminal-account-switch'

type TerminalLimit = { provider: TerminalProvider; resetsAt?: number }

export function terminalUsageLimit(row: AgentStatusIpcPayload): TerminalLimit | null {
  const lead = row.mainAgent
  if (
    row.state !== 'done' ||
    lead?.state !== 'done' ||
    lead.outcome !== 'failure' ||
    !lead.failure ||
    row.turnEndDisposition === 'ambiguous' ||
    row.interrupted ||
    row.sessionBoundary ||
    row.structuredHost ||
    row.executionHost === 'shared' ||
    row.providerSessionOnly ||
    row.paneSleep ||
    row.connectionId !== null
  ) {
    return null
  }
  const { error, message = '' } = lead.failure
  const at = lead.stateStartedAt
  if (row.agentType === 'codex' && error === 'usage_limit_exceeded') {
    return { provider: 'codex', resetsAt: codexUsageLimitResetFromText(message, at) }
  }
  if (row.agentType === 'claude' && !/session or weekly (?:usage )?limit/i.test(message)) {
    const fact = claudeStopFailureFact(lead.failure, at)
    return fact?.kind === 'usageLimitReached'
      ? { provider: 'claude', resetsAt: fact.usageLimit?.resetsAt }
      : null
  }
  if (row.agentType === 'antigravity') {
    const quota = antigravityQuotaFailure(message, at)
    if (quota) {
      return { provider: 'antigravity', resetsAt: quota.usageLimit?.resetsAt }
    }
  }
  return null
}

export type LimitedTerminal = {
  account: TerminalAccount
  stillOwnsPane: () => boolean
  verify: () => Promise<boolean>
  restart: (guards: TerminalSwitchGuards) => Promise<void>
}

export type TerminalSwitchGuards = {
  target: string
  beforeStop: () => boolean
  beforeLaunch: () => boolean
  beforeContinue: () => boolean
}

type LimitDeps = TerminalAccountDeps & {
  enabled: () => boolean
  phase: (paneKey: string) => AgentPhase
  read: (paneKey: string) => AgentStatusIpcPayload | null
  capture: (
    provider: TerminalProvider,
    row: AgentStatusIpcPayload,
    session: AgentProviderSessionMetadata,
    worktreeId: string
  ) => LimitedTerminal | null | Promise<LimitedTerminal | null>
}

export const TERMINAL_LIMIT_FOLLOWUP_TIMEOUT_MS = 90_000
const ATTEMPT_MS = TERMINAL_LIMIT_FOLLOWUP_TIMEOUT_MS

export class TerminalUsageLimit {
  private readonly switches: TerminalAccountSwitch
  private readonly handled = new Map<string, number>()
  private readonly attempts = new Map<string, symbol>()
  /** paneId → turn end whose switch could not capture its pane; a later adoption may still switch it. */
  private readonly unhydrated = new Map<string, number>()

  constructor(private readonly deps: LimitDeps) {
    this.switches = new TerminalAccountSwitch(deps)
  }

  /** This pane's limit switch could not run for want of its terminal or account; an adoption may retry it. */
  mayContinue(paneKey: string): boolean {
    const paneId = paneIdentityKey(paneKey)
    const ended = this.unhydrated.get(paneId)
    if (ended === undefined) {
      return false
    }
    if (this.deps.now() - ended >= ATTEMPT_MS || !this.deps.enabled()) {
      this.unhydrated.delete(paneId)
      return false
    }
    const row = this.deps.read(paneKey)
    return row?.mainAgent?.stateStartedAt === ended && terminalUsageLimit(row) !== null
  }

  /** A pane's terminal just attached; a limit recorded while it was detached still owes a switch. */
  async reconcile(paneKey: string, worktreeId: string): Promise<void> {
    const phase = this.deps.phase(paneKey)
    if (phase !== 'rest' && phase !== 'done') {
      return
    }
    await this.observe({
      kind: 'seeded',
      paneKey,
      workspace: { worktreeId, sshHostId: null },
      phase,
      at: this.deps.now()
    })
  }

  async observe(change: AgentPaneChange): Promise<void> {
    const { paneKey, workspace } = change
    const paneId = paneIdentityKey(paneKey)
    const phase = change.kind === 'moved' ? change.to : change.phase
    if (phase === 'working' || phase === 'needs-you') {
      this.attempts.delete(paneId)
      this.unhydrated.delete(paneId)
      return
    }
    if (
      !workspace ||
      workspace.sshHostId ||
      !this.deps.enabled() ||
      change.kind === 'observed' ||
      (change.kind === 'seeded'
        ? change.fromTitle
        : change.from === 'rest' || change.from === 'done')
    ) {
      return
    }
    const row = this.deps.read(paneKey)
    const session = row?.providerSession
    if (!row || !session || row.paneKey !== paneKey) {
      return
    }
    const limit = terminalUsageLimit(row)
    if (!limit) {
      return
    }
    // A folded child can change the row's clock without changing the failed lead turn.
    const ended = row.mainAgent!.stateStartedAt
    const now = this.deps.now()
    const key = JSON.stringify([paneId, limit.provider, session.id, ended])
    if (this.handled.has(key) || ended > now || now - ended >= ATTEMPT_MS) {
      return
    }
    const pane = await this.deps.capture(limit.provider, row, session, workspace.worktreeId)
    if (!pane) {
      this.unhydrated.set(paneId, ended)
      return
    }
    this.unhydrated.delete(paneId)
    for (const [previous, expires] of this.handled) {
      if (expires <= now) {
        this.handled.delete(previous)
      }
    }
    this.handled.set(key, ended + ATTEMPT_MS)
    const attempt = Symbol()
    this.attempts.set(paneId, attempt)
    const valid = () =>
      this.attempts.get(paneId) === attempt &&
      this.deps.enabled() &&
      this.deps.now() < now + ATTEMPT_MS
    const current = () => {
      const latest = this.deps.read(paneKey)
      const phase = this.deps.phase(paneKey)
      return (
        valid() &&
        (phase === 'rest' || phase === 'done') &&
        latest?.mainAgent?.stateStartedAt === ended &&
        latest.providerSession?.id === session.id &&
        latest.executionId === row.executionId &&
        latest.runId === row.runId &&
        terminalUsageLimit(latest)?.provider === limit.provider &&
        pane.stillOwnsPane()
      )
    }
    return this.move(limit, pane, current, valid)
      .catch((error: unknown) => {
        console.warn('[runtime] Terminal account switch failed', { paneKey, error })
      })
      .finally(() => {
        if (this.attempts.get(paneId) === attempt) {
          this.attempts.delete(paneId)
        }
      })
  }

  private async move(
    { provider, resetsAt }: TerminalLimit,
    pane: LimitedTerminal,
    current: () => boolean,
    valid: () => boolean
  ): Promise<void> {
    if (!(await pane.verify()) || !current()) {
      return
    }
    const target = await this.switches.resolve(provider, pane.account, resetsAt, current)
    if (!target) {
      return
    }
    const selected = () =>
      this.deps.selected(provider) === target && this.switches.available(provider, target)
    const beforeStop = () => current() && selected()
    if (beforeStop()) {
      await pane.restart({
        target,
        beforeStop,
        beforeLaunch: selected,
        beforeContinue: () => valid() && selected()
      })
    }
  }
}
