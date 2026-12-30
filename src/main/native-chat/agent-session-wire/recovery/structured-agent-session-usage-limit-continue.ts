import type { UsageLimitContinueDeps } from './structured-agent-session-usage-limit-continue-deps'
import { startRepeatingTimer, type RepeatingTimerHandle } from '../../../lib/repeating-timer'
import {
  USAGE_LIMIT_CONTINUE_CHAIN_LIMIT,
  switchFreeIdentity as attemptIdentity,
  usageLimitContinueIdentity as identity,
  type HostUsageLimitCut
} from './structured-agent-session-usage-limit-chain'
import type { AgentSessionStatusSummary } from '../../../../shared/agent-session/agent-session-wire'
import { UsageLimitAccountHolds } from './structured-agent-session-usage-limit-account-hold'
import { UsageLimitColdCuts } from './structured-agent-session-usage-limit-cold-cuts'
import { publishedUsageLimitContinue } from './structured-agent-session-usage-limit-published'
import {
  cancelsCut,
  waitingForManualContinue,
  usageLimitCutContinuable,
  isUsageLimitChatOpen,
  openUsageLimitChats,
  usageLimitCutDisposition,
  type UsageLimitCutDisposition
} from './structured-agent-session-usage-limit-disposition'

import { SelectedAccountChats } from './structured-agent-session-usage-limit-selected'

import {
  sendDueUsageLimitContinues,
  sendUsageLimitContinue,
  type UsageLimitAttempt,
  type UsageLimitContinueSendCut as Cut,
  type UsageLimitRestart
} from './structured-agent-session-usage-limit-send'

export { USAGE_LIMIT_CONTINUE_SENDS_PER_PASS } from './structured-agent-session-usage-limit-send'

export { readSavedUsageLimitCut } from './structured-agent-session-usage-limit-chain'

/** Scheduling is derived from the current cut; only a person's cancellation survives restart. */
export class StructuredAgentSessionUsageLimitContinue {
  private timer: RepeatingTimerHandle | undefined
  private stopSettings: (() => void) | undefined
  private stopAccounts?: () => void
  private running = false
  private disposed = false
  private readonly restarts = new Map<string, UsageLimitRestart>()
  private readonly attempts = new Map<string, UsageLimitAttempt>()
  private readonly holds = new UsageLimitAccountHolds()
  private readonly cold: UsageLimitColdCuts
  private readonly selected: SelectedAccountChats
  private shown = new Set<string>()
  private readonly told = new Set<(sessionId?: string) => void>()

  /** A chat's (or, with none named, every chat's) continue may have ended without a status publish:
   *  the setting turned, or the chat closed. */
  onDispositionChange(listener: (sessionId?: string) => void): () => void {
    this.told.add(listener)
    return () => this.told.delete(listener)
  }

  constructor(private readonly deps: UsageLimitContinueDeps) {
    const switchReset = (id: string, cut: HostUsageLimitCut) => this.holds.withSwitchReset(id, cut)
    this.cold = new UsageLimitColdCuts({ ...deps, logger: deps.host.logger, switchReset })
    this.selected = new SelectedAccountChats({
      deps,
      holds: this.holds,
      cold: this.cold,
      attempts: this.attempts,
      available: (id) => !this.disposed && !deps.agentBusy?.(id)
    })
  }

  start(): void {
    // Seeded, so a chat closed before the first sweep is still told closed.
    this.shown = new Set(openUsageLimitChats(this.deps.host.store))
    this.timer = startRepeatingTimer(() => this.tick(), 10_000, { unref: true })
    // A newly selected saved account can free a held chat at once.
    this.stopAccounts = this.deps.host.usageLimitAutoContinue?.subscribeAccounts?.(this.tick)
    let enabled = this.enabled()
    this.stopSettings = this.deps.host.usageLimitAutoContinue?.subscribe(() => {
      // Other settings writes change nothing published here.
      if (this.enabled() !== enabled) {
        enabled = !enabled
        this.told.forEach((listener) => listener())
        void this.publishScheduled().catch((error: unknown) =>
          this.deps.host.logger.warn('publishing usage-limit schedules failed', {
            scope: 'usage-limit-continue',
            error
          })
        )
      }
    })
  }

  private enabled = (): boolean => this.deps.host.usageLimitAutoContinue?.isEnabled() === true

  /** Only a loaded chat with a cut has a schedule whose state can change; an unknown reset gains
   *  or loses one as the chat's account moves. */
  private async publishScheduled(): Promise<void> {
    for (const id of this.deps.sessions.keys()) {
      const cut = await this.cold.readForSweep(id)
      if (cut !== 'unreadable' && cut !== null) {
        this.deps.publish(id)
      }
    }
  }

  dispose(): void {
    this.disposed = true
    this.timer?.stop()
    this.timer = undefined
    this.stopSettings?.()
    this.stopAccounts?.()
    this.cold.clear()
    this.restarts.clear()
    this.selected.retain(new Set())
    this.attempts.clear()
    this.holds.clear()
  }

  /** An opened chat reads its cut from the loaded journal; its hold stays until it is hidden. */
  forget = (id: string): void => {
    this.cold.forget(id)
  }

  /** Drops what the sweep keeps for chats no longer open. */
  private retainShown(visible: readonly string[]): void {
    const shown = new Set(visible)
    // A closed chat has no status publish when it never loaded: say its continue ended here.
    const closed = [...this.shown].filter((id) => !shown.has(id))
    this.shown = shown
    closed.forEach((id) => this.told.forEach((listener) => listener(id)))
    // Hiding a chat cannot prove an ambiguous continuation was never sent.
    for (const [id, attempt] of this.attempts) {
      if (!shown.has(id) && (!attempt.unconfirmed || !this.deps.host.store.getRecord(id))) {
        this.attempts.delete(id)
      }
    }
    for (const id of this.restarts.keys()) {
      if (!shown.has(id)) {
        this.restarts.delete(id)
      }
    }
    this.cold.retain(shown)
    this.holds.retain(shown)
    this.selected.retain(shown)
  }

  readState = (
    id: string,
    read: HostUsageLimitCut | null
  ): AgentSessionStatusSummary['usageLimitContinue'] => {
    const cut = read && this.holds.withSwitchReset(id, read)
    // A cut Mio can never continue shows only the manual actions, whatever the setting.
    if (
      !cut ||
      this.deps.host.ephemeralSession?.(id) === true ||
      !this.holds.schedulable(id, cut, this.deps.now())
    ) {
      return undefined
    }
    const hold = this.holds.verdict(id, cut, this.deps.now())
    const cancel = this.deps.host.store.getRecord(id)?.usageLimitContinueCancel
    const attempt = this.attempts.get(id)
    const state = cancelsCut(cancel, cut)
      ? 'cancelled'
      : cut.chain >= USAGE_LIMIT_CONTINUE_CHAIN_LIMIT ||
          (attempt?.identity === attemptIdentity(cut) &&
            (attempt.count >= 5 || attempt.unconfirmed))
        ? 'failed'
        : this.eligible(id, cut)
          ? 'scheduled'
          : 'off'
    // An unknown reset has no time to promise, yet fresh room still releases it: say nothing.
    // A relaunch's stand-in reset is no reset at all, so it never reads as "can continue now".
    if (hold.awaitingRoom || (hold.unknownReset && state === 'scheduled')) {
      return undefined
    }
    return publishedUsageLimitContinue(cut, hold, state)
  }

  listSelected = async (provider: 'claude' | 'codex' | 'antigravity') => {
    const switchedAt = this.deps.host.usageLimitAutoContinue?.manualSwitchAt?.(provider) ?? 0
    const chats = await this.selected.list(provider, switchedAt, () => !this.disposed)
    return { switchedAt, chats }
  }

  resumeSelected = (input: Parameters<SelectedAccountChats['queue']>[0]) =>
    this.selected.queue(input, () => !this.disposed, this.tick)

  /** See usageLimitCutDisposition; the cut read as the journal stands now. */
  disposition = async (id: string, turnItemId: string): Promise<UsageLimitCutDisposition> => {
    const cut = await this.cold.read(id, true)
    const record = this.deps.host.store.getRecord(id)
    const attempt = this.attempts.get(id)
    return usageLimitCutDisposition({
      cut,
      turnItemId,
      continuable:
        cut !== null &&
        this.enabled() &&
        this.deps.host.ephemeralSession?.(id) !== true &&
        this.holds.schedulable(id, cut, this.deps.now()) &&
        record?.location.executionHostId === this.deps.host.store.hostId &&
        isUsageLimitChatOpen(this.deps.host.store, id),
      cancel: record?.usageLimitContinueCancel,
      attempt: cut && attempt?.identity === attemptIdentity(cut) ? attempt : undefined
    })
  }

  private eligible(id: string, cut: HostUsageLimitCut): cut is Cut {
    return (
      this.continuable(id, cut) &&
      !waitingForManualContinue(this.deps, this.holds, id, cut) &&
      this.holds.schedulable(id, cut, this.deps.now())
    )
  }

  private continuable = (id: string, cut: HostUsageLimitCut): boolean =>
    !this.disposed && usageLimitCutContinuable(this.deps.host, id, cut)

  cancel = (input: { sessionId: string; turnItemId: string; resetsAt: number }): Promise<void> =>
    this.deps.serialize(input.sessionId, async () => {
      const cut = await this.cold.read(input.sessionId, true)
      if (!cut || identity(cut) !== identity(input)) {
        return
      }
      await this.deps.host.store.cancelUsageLimitContinue(input.sessionId, {
        turnItemId: input.turnItemId,
        resetsAt: input.resetsAt
      })
      this.deps.publish(input.sessionId)
    })

  private async updateMailHold(
    id: string,
    saved: HostUsageLimitCut,
    cut: HostUsageLimitCut
  ): Promise<void> {
    await this.deps.updateMailHold?.(id, saved, cut, this.holds, this.attempts)
  }

  tick = async (): Promise<void> => {
    if (this.running || this.disposed) {
      return
    }
    // Off, nothing is sent, but an account switch still moves when Continue applies.
    this.running = true
    try {
      const visible = openUsageLimitChats(this.deps.host.store)
      this.retainShown(visible)
      // Visibility and workspace sleep can change without a journal or settings commit.
      await this.publishScheduled()
      await this.cold.readUnread(visible)
      this.holds.beginPass(this.deps.now())
      const due: { id: string; cut: Cut; at: number; send?: () => Promise<void> }[] = []
      for (const id of visible) {
        if (!this.deps.sessions.has(id) && !this.cold.has(id)) {
          continue
        }
        const read = await this.cold.readForSweep(id)
        // Unreadable is not "no cut": its attempt record must survive to guard a repeat send.
        if (read === 'unreadable') {
          continue
        }
        if (read && this.deps.host.ephemeralSession?.(id) === true) {
          continue
        }
        // Before the overdue check: after a restart only the reading still knows a later reset,
        // and a switched account frees the chat before it, even when its reset is unknown.
        if (read) {
          await this.holds.attribute(id, this.deps.host, read, this.deps.now())
        }
        const cut = read && this.holds.withSwitchReset(id, read)
        const previous = this.attempts.get(id)
        if (!cut || previous?.identity !== attemptIdentity(cut)) {
          this.attempts.delete(id)
        }
        if (cut && read) {
          await this.updateMailHold(id, read, cut)
        }
        const attempt = this.attempts.get(id)
        const picked = this.selected.take(id, cut)
        if (picked) {
          const retryAt =
            attempt && attempt.count > 0 ? attempt.at + 60_000 * 2 ** (attempt.count - 1) : 0
          if (this.deps.now() >= retryAt) {
            due.push({ id, cut: picked.cut, at: picked.at, send: picked.send })
          }
          continue
        }
        if (
          !cut ||
          !this.continuable(id, cut) ||
          attempt?.unconfirmed ||
          (attempt?.count ?? 0) >= 5
        ) {
          continue
        }
        this.holds.askForRelaunchRoom(id, cut, this.deps.now())
        if (!this.eligible(id, cut)) {
          continue
        }
        const retryAt = attempt ? attempt.at + 60_000 * 2 ** Math.max(0, attempt.count - 1) : 0
        if (this.holds.ready(id, cut, this.deps.now(), retryAt)) {
          due.push({ id, cut, at: attempt?.at ?? 0 })
        }
      }
      await sendDueUsageLimitContinues({
        due,
        deps: this.deps,
        restarts: this.restarts,
        send: (id, cut) =>
          sendUsageLimitContinue({
            id,
            cut,
            deps: this.deps,
            attempts: this.attempts,
            cold: this.cold,
            holds: this.holds,
            eligible: (sessionId, current): current is Cut => this.eligible(sessionId, current)
          })
      })
    } catch (error) {
      this.deps.host.logger.warn('usage-limit continue sweep failed', {
        scope: 'usage-limit-continue',
        error
      })
    } finally {
      this.running = false
    }
  }
}
