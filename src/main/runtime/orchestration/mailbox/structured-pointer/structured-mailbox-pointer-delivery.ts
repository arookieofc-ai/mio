/** Chats queue whole mail one per turn behind work/questions; terminals keep the PTY pointer lane. */

import { StructuredMailPasses } from './structured-mail-passes'
import type { MessageRow } from '../../db/orchestration-records'
import type { OrchestrationDb } from '../../db/orchestration-db'
import type { SenderSnapshotResolver } from '../senders/agent-message-sender'
import type { OrchestrationMessageWaiter } from '../terminal-pointer/mailbox-pointer-eligibility'
import type {
  StructuredMailFollowUp,
  StructuredPointerDeliveryDependencies,
  StructuredPointerTarget
} from './structured-mailbox-pointer-host-contract'
import { completionReportFollowUp } from '../../workers/reports/report-follow-up-action'
import type { QueuedMessageOwed } from '../../../../native-chat/agent-session-journal/queued-messages/queued-message-consume-error'
import {
  orchestrationMailNotice,
  type AgentMessageSource
} from '../../../../../shared/agent-session/journal/agent-session-message-source'
import { StructuredMailboxParking } from '../structured-mail/structured-mailbox-parking'
import { ownerAdjustedOwed, selectOwnedMail } from '../../structured-mail-owner-narrowing'
import { StructuredMailSettledState } from '../structured-mail/structured-mail-settled-state'
import * as mailCustody from '../structured-mail/structured-mail-custody'
import { wakeRestoredMailQueueAfterPass } from './restored-mail-admission'
import { admitStructuredMailBatch, StructuredMailWorkingHold } from './structured-mail-working-hold'
import {
  admitStructuredMailCardMessages,
  type StructuredMailAdmitResult
} from './structured-mail-card-admission'

export type { StructuredPointerTarget }

export class OrchestrationStructuredMailboxPointerDelivery<
  TWaiter extends OrchestrationMessageWaiter
> {
  private readonly passes = new StructuredMailPasses()
  private readonly parking = new StructuredMailboxParking({
    watchJournal: (sessionId, onActivity) => this.deps.host.watchJournal(sessionId, onActivity),
    onActivity: (sessionId) => this.onJournalActivity(sessionId)
  })
  private readonly hold = new StructuredMailWorkingHold(() => this.deps.host, this.parking)

  private readonly authority: mailCustody.StructuredMailAuthority
  private readonly settledState = new StructuredMailSettledState()
  private readonly replyFollowUp: StructuredMailFollowUp

  constructor(private readonly deps: StructuredPointerDeliveryDependencies<TWaiter>) {
    this.authority = new mailCustody.StructuredMailAuthority({
      ...deps,
      resolve: deps.resolveStructuredTarget
    })
    // Without the runtime's own answer, a finished report still offers its follow-up.
    this.replyFollowUp = (db, message, sessionId) =>
      deps.replyFollowUp?.(db, message, sessionId) ?? completionReportFollowUp(db, message)
  }

  deliverForHandle(mailboxHandle: string, reservedTypes?: ReadonlySet<string>): boolean {
    const target = this.deps.resolveStructuredTarget(mailboxHandle)
    // Earlier sends are settled even when no chat owns the mailbox now; only an owner is sent to.
    if (!target && !mailCustody.hasStructuredMailSends(this.deps.getDb(), mailboxHandle)) {
      // A still-running pass forgets itself after observing cleanup.
      if (!this.passes.has(mailboxHandle)) {
        this.hold.forget(mailboxHandle)
        this.settledState.forget(mailboxHandle)
      }
      return false
    }
    void this.deliver(mailboxHandle, reservedTypes).catch(() => {
      // Durable mail stays available to an explicit check or the next settle edge.
    })
    return target !== null
  }

  /** Restored mail: re-settle the mailbox, then let an idle chat lift the restart hold it arrived under. */
  deliverRestoredForHandle(mailboxHandle: string): boolean {
    this.settledState.invalidate(mailboxHandle)
    return wakeRestoredMailQueueAfterPass(this, this.deps.host, this.passes, mailboxHandle)
  }

  /** The chat a pass would hand this mailbox's mail to now: it owns the mailbox, is attached, and
   *  isn't holding agent mail. Null when a pass would park it instead. */
  receiving(mailboxHandle: string): string | null {
    const sessionId = this.deps.resolveStructuredTarget(mailboxHandle)?.sessionId
    return sessionId &&
      this.deps.host.currentFence(sessionId) !== null &&
      !this.deps.host.mailHeld?.(sessionId)
      ? sessionId
      : null
  }

  /** A pass is handing this mailbox's mail to its chat now: what it sends isn't in the chat's
   *  journal yet. Ends with the pass, however it ends. */
  handingOver = (mailboxHandle: string): boolean => this.passes.has(mailboxHandle)

  /** Retry mail parked on this session's settlement or reattach journal edge. */
  onJournalActivity(sessionId: string): void {
    // The watch stays through its own redrive: only a move, or the last obligation ending, ends it.
    for (const [mailboxHandle, parked] of this.parking.parkedFor(sessionId)) {
      this.settledState.invalidate(mailboxHandle)
      void this.deliver(mailboxHandle, parked.reservedTypes).catch(() => undefined)
    }
  }

  /** Whether a status callback is news to this session's mail; see StructuredMailSettledState. */
  statusChanged(sessionId: string, status: string | null): boolean {
    const fence = this.deps.host.currentFence(sessionId)
    return this.settledState.statusChanged(sessionId, status, fence)
  }

  /** Prune only this recorded session; settlement removes resolver identity and transient nulls also affect siblings. */
  forgetSession(sessionId: string): void {
    this.hold.forgetSession(sessionId)
    this.parking.forget(sessionId)
    this.settledState.forgetSession(sessionId)
    // Settlement can end the Dispatch a card still waits for: this session's mailboxes, by its index.
    try {
      this.withdrawStale(
        this.deps.getDb()?.getStructuredMailSendMailboxesForSession(sessionId) ?? []
      )
    } catch {
      // A database closing under shutdown has no cards left to settle.
    }
  }

  /** Mail a check took, a move re-addressed, or an owner gave up may still wait as a card: delete
   *  those cards so no agent is handed it. Visible cleanup only; the queue asks at handover anyway.
   *  Only the mailboxes the action touched; every one only at startup and reset. */
  withdrawStale(mailboxes?: Iterable<string>): void {
    let scope: Iterable<string>
    try {
      scope = mailboxes ?? this.deps.getDb()?.getStructuredMailSendMailboxes() ?? []
    } catch {
      // A database closing under shutdown has no cards left to settle.
      return
    }
    for (const mailboxHandle of scope) {
      this.settledState.invalidate(mailboxHandle)
      this.deliverForHandle(mailboxHandle)
    }
  }

  /** Read only: the queue asks this choosing and publishing its next card, so it settles nothing. */
  owedNow(
    sessionId: string,
    from: AgentMessageSource,
    db: OrchestrationDb | null,
    claimedDeliveryId?: string
  ): QueuedMessageOwed {
    const owed = this.authority.owedNow(sessionId, from, db, claimedDeliveryId)
    const ids = orchestrationMailNotice(from)?.messages.map(({ messageId }) => messageId) ?? []
    return ownerAdjustedOwed(owed, this.deps.host, sessionId, ids, db)
  }

  private deliver(mailboxHandle: string, reservedTypes?: ReadonlySet<string>): Promise<void> {
    // A send or settle that threw leaves its reservation without a definite answer: the next pass
    // asks about it, under its own id, before choosing newer mail.
    return this.passes.run(
      mailboxHandle,
      reservedTypes,
      (types) => this.pass(mailboxHandle, types),
      () => {
        this.hold.forget(mailboxHandle)
        this.settledState.forget(mailboxHandle)
      }
    )
  }

  private async pass(mailboxHandle: string, reservedTypes?: ReadonlySet<string>): Promise<void> {
    const senderSnapshot = this.deps.senderSnapshotReader?.() ?? this.deps.senderSnapshot
    let currentReservedTypes = reservedTypes
    // Each message is offered to each owner once per pass; one it no longer owes waits for an edge.
    const offered = new Set<string>()
    for (;;) {
      const db = this.deps.getDb()
      if (!db) {
        return
      }
      // Earlier sends only when something they wait on moved: a fresh arrival or the next page
      // finds them reserved (stamped delivered), so selection skips them anyway.
      const owner = this.deps.resolveStructuredTarget(mailboxHandle)?.sessionId ?? null
      const {
        outstanding,
        resend,
        released
      }: {
        outstanding: Set<string> | undefined
        resend: mailCustody.StructuredMailResend[]
        released: boolean
      } =
        this.settledState.needsSettling(mailboxHandle, owner) || this.authority.ended(mailboxHandle)
          ? await this.settledState.settle(mailboxHandle, owner, () =>
              mailCustody.settleStructuredMailSends({
                db,
                mailboxHandle,
                host: this.deps.host,
                cliCommand: this.deps.getCliCommand(),
                owed: (sessionId, messageIds) =>
                  ownerAdjustedOwed(
                    this.authority.owedTo(sessionId, mailboxHandle, messageIds),
                    this.deps.host,
                    sessionId,
                    messageIds,
                    db
                  )
              })
            )
          : // Not settled this pass: what is still in the chat is unknown here.
            { outstanding: undefined, resend: [], released: false }
      const target = this.deps.resolveStructuredTarget(mailboxHandle)
      if (!target || this.authority.ended(mailboxHandle)) {
        if (!mailCustody.hasStructuredMailSends(db, mailboxHandle)) {
          // Nothing of it is left in any chat: no edge is owed to it.
          this.parking.unpark(mailboxHandle)
          this.hold.forget(mailboxHandle)
          this.settledState.forget(mailboxHandle)
        }
        if (released) {
          // Mail a chat gave back goes to whoever owns the mailbox now, a terminal included.
          queueMicrotask(() => this.redeliver(mailboxHandle))
        }
        return
      }
      for (const again of this.deps.host.mailHeld?.(target.sessionId) ? [] : resend) {
        const message = db.getMessageById(again.row.message_id)
        if (!message || again.row.session_id !== target.sessionId) {
          continue
        }
        if (
          (
            await this.admitMessages(db, mailboxHandle, target, [message], senderSnapshot, {
              again
            })
          ).step === 'park'
        ) {
          this.parking.park(mailboxHandle, target.sessionId, currentReservedTypes)
          return
        }
      }
      const selection: Parameters<typeof selectOwnedMail>[1] = {
        db,
        mailboxHandle,
        reservedTypes: currentReservedTypes,
        sessionId: target.sessionId,
        offerable: (message) =>
          !outstanding?.has(message.id) && !offered.has(`${message.id}:${target.sessionId}`)
      }
      // A working chat holds later mail behind the mailbox's waiting card (an escalation goes past
      // it at once); the rest stays unread until that card is handed over, so nothing is lost.
      const hold = await this.hold.check({
        selection,
        selectionDeps: this.deps,
        offered,
        outstanding,
        admitEscalation: async (message) =>
          (await this.admitMessages(db, mailboxHandle, target, [message], senderSnapshot)).step ===
          'park'
            ? 'park'
            : 'next'
      })
      if (hold.held) {
        this.parking.park(mailboxHandle, target.sessionId, currentReservedTypes)
        return
      }
      const batch = selectOwnedMail(this.deps, selection)
      if (batch.length === 0) {
        if (mailCustody.hasStructuredMailSends(db, mailboxHandle)) {
          // Cards still in the chat: their handover or deletion is read on this session's next edge.
          this.parking.park(mailboxHandle, target.sessionId, currentReservedTypes)
        } else {
          this.parking.unpark(mailboxHandle)
          this.hold.forget(mailboxHandle)
          this.settledState.forget(mailboxHandle)
        }
        return
      }
      const selectedFor = target.sessionId
      const idle = await this.hold.idleNow(mailboxHandle, selectedFor, batch.length, hold.idle)
      const attempted = (message: MessageRow) => offered.add(`${message.id}:${selectedFor}`)
      const outcome = await admitStructuredMailBatch({
        mailboxHandle,
        batch,
        idle,
        selectedFor,
        offered,
        resolveTarget: () => this.deps.resolveStructuredTarget(mailboxHandle),
        park: (sessionId) => this.parking.park(mailboxHandle, sessionId, currentReservedTypes),
        admitMessages: (batchTarget, messages, fitPrefix) =>
          this.admitMessages(db, mailboxHandle, batchTarget, messages, senderSnapshot, {
            fitPrefix,
            attempted
          })
      })
      if (outcome === 'park') {
        // An edge during the send may have taken the entry; the refusal still waits for the next one.
        this.parking.park(mailboxHandle, selectedFor, currentReservedTypes)
        return
      }
      if (outcome === 'holds') {
        // The rest stays unread behind this waiting card until the chat takes it in.
        return
      }
      // The arrival snapshot protects its first handoff; successors derive live waiter ownership.
      currentReservedTypes = undefined
    }
  }

  /** One card for these messages, each with its own reservation, under the card's one operation id.
   *  `fitPrefix`: too large for one card, carry only the oldest messages that fit; the rest stays
   *  unread for the handover pass. `split` when they do not fold: the caller sends one by one. */
  private async admitMessages(
    db: OrchestrationDb,
    mailboxHandle: string,
    target: StructuredPointerTarget,
    messages: readonly MessageRow[],
    senderSnapshot: SenderSnapshotResolver,
    options?: {
      again?: mailCustody.StructuredMailResend
      fitPrefix?: boolean
      attempted?: (message: MessageRow) => void
    }
  ): Promise<StructuredMailAdmitResult> {
    return admitStructuredMailCardMessages(
      {
        host: this.deps.host,
        getDb: this.deps.getDb,
        getMessageWaiters: this.deps.getMessageWaiters,
        getCliCommand: this.deps.getCliCommand,
        conversationPlace: this.deps.conversationPlace,
        replyFollowUp: this.replyFollowUp,
        reportItem: this.deps.reportItem,
        owedTo: (sessionId, handle, ids) => this.authority.owedTo(sessionId, handle, [...ids]),
        redeliver: (handle) => this.redeliver(handle),
        onQueued: (handle, sessionId, operationId, card) =>
          this.hold.onQueued(handle, sessionId, operationId, card)
      },
      db,
      mailboxHandle,
      target,
      messages,
      senderSnapshot,
      options
    )
  }

  private redeliver(mailboxHandle: string): void {
    const redeliver = this.deps.redeliver ?? ((handle: string) => this.deliverForHandle(handle))
    redeliver(mailboxHandle)
  }
}
