/** One card for a pass's messages, each with its own reservation, under the card's one operation id
 *  once the chat has it. `fitPrefix`: too large for one card, carry only the oldest messages that
 *  fit; the rest stays unread for the handover pass. `split` when they do not fold. */

import type { AgentMessageSource } from '../../../../../shared/agent-session/journal/agent-session-message-source'
import type { AgentJournalMessageItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { BotItemReportFact } from '../../../../../shared/bots/bot-item-report-hint'
import type { QueuedMessageOwed } from '../../../../native-chat/agent-session-journal/queued-messages/queued-message-consume-error'
import type { OrchestrationDb } from '../../db/orchestration-db'
import type { MessageRow } from '../../db/orchestration-records'
import type { StructuredMailSendRow } from '../../db/messages/structured-mail-send-store'
import type { OrchestrationCliCommand } from '../../workers/launch/orchestration-cli-command'
import * as mailCustody from '../structured-mail/structured-mail-custody'
import { structuredMailMessage } from '../structured-mail/structured-mail-source'
import {
  structuredMailBatchMessage,
  type StructuredMailSplitReason
} from '../structured-mail/structured-mail-batch'
import {
  shouldReleaseOrchestrationPointer,
  type OrchestrationMessageWaiter
} from '../terminal-pointer/mailbox-pointer-eligibility'
import type { SenderSnapshotResolver } from '../senders/agent-message-sender'
import { mintAgentSessionOperationId } from './structured-pointer-operation-id'
import { foldsWhileWorking } from './structured-mail-working-hold'
import type {
  StructuredMailFollowUp,
  StructuredMailboxPointerHost,
  StructuredPointerDeliveryDependencies,
  StructuredPointerTarget
} from './structured-mailbox-pointer-host-contract'

export type StructuredMailAdmitResult = {
  step: 'next' | 'park' | 'split'
  fitted: number
  /** The chat's queue took this card, and it holds later mail behind it. */
  holdsOthers: boolean
}

export type StructuredMailCardAdmissionDeps<TWaiter extends OrchestrationMessageWaiter> = {
  host: StructuredMailboxPointerHost
  getDb: () => OrchestrationDb | null
  getMessageWaiters: StructuredPointerDeliveryDependencies<TWaiter>['getMessageWaiters']
  getCliCommand: () => OrchestrationCliCommand
  conversationPlace?: StructuredPointerDeliveryDependencies<TWaiter>['conversationPlace']
  replyFollowUp: StructuredMailFollowUp
  reportItem?: StructuredPointerDeliveryDependencies<TWaiter>['reportItem']
  owedTo: (
    sessionId: string,
    mailboxHandle: string,
    messageIds: readonly string[]
  ) => QueuedMessageOwed
  redeliver: (mailboxHandle: string) => void
  onQueued: (
    mailboxHandle: string,
    sessionId: string,
    operationId: string,
    card: readonly MessageRow[]
  ) => void
}

export async function admitStructuredMailCardMessages<TWaiter extends OrchestrationMessageWaiter>(
  deps: StructuredMailCardAdmissionDeps<TWaiter>,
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
  const again = options?.again
  const { sessionId } = target
  // Read before the fence, so a slow item read cannot leave the send a stale one; it never stops the send.
  const reportItems = new Map<string, BotItemReportFact | null>()
  for (const message of messages) {
    reportItems.set(
      message.id,
      deps.reportItem ? await deps.reportItem(db, message).catch(() => null) : null
    )
  }
  const fence = deps.host.currentFence(sessionId)
  if (fence === null) {
    return { step: 'park', fitted: 0, holdsOthers: false }
  }
  const build = (
    card: readonly MessageRow[]
  ): { body: AgentJournalMessageItem | null; splitReason?: StructuredMailSplitReason } => {
    const conversationPlace = (from: AgentMessageSource) =>
      deps.conversationPlace?.(sessionId, from) ?? null
    if (card.length === 1) {
      const [message] = card
      return {
        body: structuredMailMessage({
          db,
          mailboxHandle,
          ...target,
          message: message!,
          cliCommand: deps.getCliCommand(),
          senderSnapshot,
          followUp: deps.replyFollowUp(db, message!, sessionId),
          reportItem: reportItems.get(message!.id) ?? null,
          conversationPlace
        }).body,
        splitReason: undefined
      }
    }
    return structuredMailBatchMessage({
      db,
      mailboxHandle,
      dispatchId: target.dispatchId,
      cliCommand: deps.getCliCommand(),
      senderSnapshot,
      sessionId,
      conversationPlace,
      members: card.map((message) => ({
        message,
        followUp: deps.replyFollowUp(db, message, sessionId),
        reportItem: reportItems.get(message.id) ?? null
      }))
    })
  }
  let take = messages.length
  let built = build(messages)
  // Too large for one card: the oldest half, until it fits. One message always fits, as a pointer.
  while (!built.body && built.splitReason === 'size' && options?.fitPrefix && take > 1) {
    take = Math.ceil(take / 2)
    built = build(messages.slice(0, take))
  }
  if (!built.body) {
    return { step: 'split', fitted: 0, holdsOthers: false }
  }
  const { body } = built
  const card = messages.slice(0, take)
  card.forEach((message) => options?.attempted?.(message))
  const operationId =
    again && !again.renew ? again.row.operation_id : mintAgentSessionOperationId(Date.now())
  const mintedAt = again && !again.renew ? again.row.minted_at_ms : Date.now()
  const attempts: StructuredMailSendRow[] = card.map((message) => ({
    mailbox_handle: mailboxHandle,
    message_id: message.id,
    session_id: sessionId,
    operation_id: operationId,
    minted_at_ms: mintedAt
  }))
  // Reserved before the send, with its delivered stamp, so a crash after it lands finds the card
  // instead of sending twice. Only the pass whose reservation lands sends.
  for (const attempt of attempts) {
    if (!db.reserveStructuredMailSend(attempt, again?.row.operation_id)) {
      // Another pass holds part of it: give back what this one took; the next pass decides again.
      attempts.forEach((taken) => db.releaseStructuredMailSend(taken))
      return { step: 'next', fitted: card.length, holdsOthers: false }
    }
  }
  // The host's last answer, set inside its own check: a holder, so the read after the send sees it.
  const last: { owed: QueuedMessageOwed } = { owed: 'owed' }
  const outcome = await deps.host.send({
    sessionId,
    dispatchId: target.dispatchId,
    operationId,
    expectedRuntimeFence: fence,
    body,
    stillOwed: () => {
      last.owed = deps.owedTo(
        sessionId,
        mailboxHandle,
        card.map((message) => message.id)
      )
      return (
        last.owed === 'owed' &&
        !shouldReleaseOrchestrationPointer(
          deps.getDb(),
          mailboxHandle,
          card,
          deps.getMessageWaiters(mailboxHandle)
        )
      )
    }
  })
  switch (outcome.kind) {
    case 'unattached':
    case 'refused':
      // Refused before admission (a full queue, a detached chat): retry on the session's next edge.
      attempts.forEach((attempt) => db.releaseStructuredMailSend(attempt))
      return { step: 'park', fitted: card.length, holdsOthers: false }
    case 'obsolete':
      attempts.forEach((attempt) => db.releaseStructuredMailSend(attempt))
      // A waiter or check took part of a folded card: the rest goes again on a fresh pass.
      if (last.owed === 'stale' || card.length > 1) {
        // Custody moved during the send: its owner now, a terminal included, is told.
        queueMicrotask(() => deps.redeliver(mailboxHandle))
      }
      return {
        step: last.owed === 'unavailable' ? 'park' : 'next',
        fitted: card.length,
        holdsOthers: false
      }
    case 'queued':
      deps.onQueued(mailboxHandle, sessionId, operationId, card)
      return {
        step: 'next',
        fitted: card.length,
        holdsOthers:
          foldsWhileWorking(mailboxHandle) && card.some((message) => message.type !== 'escalation')
      }
    case 'sent':
      // In doubt, including a resend the host answered from an earlier admission: never again.
      if (outcome.state === 'accepted' || outcome.state === 'unknown') {
        let released = false
        for (const attempt of attempts) {
          const observed = await mailCustody.observeStructuredMailAttempt(deps.host, attempt)
          const settled = mailCustody.settleStructuredMailAttempt(db, attempt, observed, () =>
            deps.owedTo(sessionId, mailboxHandle, [attempt.message_id])
          )
          released ||= settled.released
        }
        if (released) {
          queueMicrotask(() => deps.redeliver(mailboxHandle))
        }
      }
      // Pending or rejected: the record decides on a later pass.
      return { step: 'next', fitted: card.length, holdsOthers: false }
  }
}
