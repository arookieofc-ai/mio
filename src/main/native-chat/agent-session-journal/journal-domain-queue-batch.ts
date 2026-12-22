import { isStructuredAgentSessionCommandTurnId } from '../../../shared/agent-session/view/structured-agent-session-command-turn-identity'
import { structuredMessageSteeringOptionsDiffer } from '../../../shared/agent-session/options/codex-message-compiler'
import type Database from '../../sqlite/sync-database'
import { isBotGroupMemberSession } from '../../../shared/bots/bot-group'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { queueBatchCompatibility } from '../../../shared/agent-session/view/structured-agent-session-queue-batch'
import { queuedMessageShowsAsCard as showsCard } from '../../../shared/agent-session/view/structured-agent-session-queued-cards'
import { queuedMessageIsWaitingAgentMail } from '../../../shared/agent-session/view/structured-agent-session-waiting-agent-mail'
import { combinedQueueBody, refuseBatch } from './journal-domain-queue-batch-body'
import { journalDomainEditLeaseDeadline } from './journal-domain-edit-leases'
import type { JournalAutomaticSelection } from './journal-automatic-submission'
import { journalDomainInputEligibility } from './journal-domain-input-eligibility'
import {
  readJournalDomainLiveQueueRows,
  readJournalDomainQueuePauses
} from './journal-domain-queue-reads'
import { JournalSqlScope } from './journal-sql-scope'
import {
  insertJournalDomainQueueRow,
  journalDomainAdmittedPersonal as isPersonalCard
} from './journal-domain-queue-rows'
import type { JournalDomainSubmissionTarget } from './journal-domain-submission-records'
import type { JournalSubmissionInput } from './journal-store-contracts'
import type { JournalWriterOperation, JournalWriterTarget } from './journal-writer-command'
import type { JournalWriterHostFacts } from './journal-writer-host-facts'
import {
  queueBatchRevision,
  queuePauseHolding,
  visibleResumableQueuePause
} from './queued-messages/queued-message-pause'
import type { QueuedMessageRow } from './queued-messages/queued-message-table'

/** Older hosts can return one card. Keep the complete prompt available to their settlement path. */
export function retainQueueBatchFallback(
  db: Database.Database,
  target: JournalDomainSubmissionTarget,
  input: JournalSubmissionInput,
  familyId: string,
  first: QueuedMessageRow
): void {
  insertJournalDomainQueueRow(db, target, {
    ...first,
    messageId: familyId,
    body: input.body,
    fingerprint: input.payloadFingerprint,
    state: 'dispatched',
    consumedAs: input.clientMessageId,
    recovers: input.clientMessageId,
    deliveryMode: 'queue'
  })
}

export type JournalBatchAuthority = JournalAutomaticSelection['authority'] & {
  live?: Pick<JournalAutomaticSelection, 'child' | 'steering'>
}

/** The displayed batch and current-work check share the submission transaction. */
export function admitJournalQueueBatch(
  db: Database.Database,
  target: JournalWriterTarget,
  operation: Extract<JournalWriterOperation, { kind: 'queue-batch' }>,
  facts: JournalWriterHostFacts & { send?: JournalBatchAuthority },
  savedAt: number
) {
  const { batch, clientMessageId, fence } = operation
  if (facts.send?.handle !== target.ownerToken) {
    refuseBatch('changed')
  }
  if (isBotGroupMemberSession(target.sessionId)) {
    refuseBatch('separate')
  }
  const authority = facts.send
  const readWork = () => {
    const state = journalDomainInputEligibility(
      new JournalSqlScope(db, target.sessionId, target.epoch),
      authority
    )
    if (state.blocked || !state.record) {
      refuseBatch('unavailable')
    }
    if (state.prompts.length) {
      refuseBatch('prompt')
    }
    return { ...state, record: state.record }
  }
  const liveWork = batch.liveTurnId === undefined ? undefined : readWork()
  const liveSelection = liveWork && authority.live
  if (liveWork) {
    if (!liveWork.activeTurnId || liveWork.activeTurnId !== batch.liveTurnId) {
      refuseBatch('changed')
    }
    const child = liveSelection?.child
    if (
      liveWork.pending ||
      liveWork.handover.length ||
      isStructuredAgentSessionCommandTurnId(liveWork.activeTurnId) ||
      !child?.ready ||
      child.closing ||
      child.stopping ||
      child.fence !== operation.fence ||
      authority.child?.fence !== child.fence
    ) {
      refuseBatch('unavailable')
    }
  }
  const live = readJournalDomainLiveQueueRows(db, target)
  const liveCards = live.map(({ card, revision }) => ({ ...card, rowRevision: revision }))
  const pauses = readJournalDomainQueuePauses(
    db,
    target,
    facts.reopenFloor ?? null,
    live,
    facts.releasedMailTurn
  )
  if (batch.revision !== queueBatchRevision(target.epoch, liveCards, pauses)) {
    refuseBatch('changed')
  }
  const work = liveWork ?? readWork()
  if (
    !liveWork &&
    (work.work.working() || work.activeTurnId || work.pending || work.handover.length)
  ) {
    refuseBatch('working')
  }

  // Match the cards covered by the published pause.
  const paused = visibleResumableQueuePause(pauses, liveCards) !== null
  const requested = new Set(batch.messageIds)
  const rows = live.filter(({ card }) => {
    const message = {
      body: card.body,
      messageId: card.messageId,
      position: card.position,
      state: card.state === 'returned' ? ('returned' as const) : ('waiting' as const),
      ...(card.holdReason !== null && card.state === 'waiting' ? { paused: true as const } : {})
    }
    // Waiting mail is normally drawn in the transcript. If a client shows it as a card,
    // keep that member in the compatibility check so the entire request is refused.
    return (
      showsCard(message, paused && (isPersonalCard(card) || !!queuePauseHolding(pauses, card))) &&
      (!queuedMessageIsWaitingAgentMail(message) || requested.has(card.messageId))
    )
  })
  if (
    rows.length < 2 ||
    rows.length !== batch.messageIds.length ||
    rows.some(({ card }, index) => card.messageId !== batch.messageIds[index])
  ) {
    refuseBatch('changed')
  }
  if (journalDomainEditLeaseDeadline(db, target, savedAt) !== null) {
    refuseBatch('editing')
  }
  const compatible = queueBatchCompatibility(
    rows.map(({ card }) => card),
    work.record.provider
  )
  if (compatible.block) {
    refuseBatch(compatible.block)
  }
  if (
    liveSelection &&
    structuredMessageSteeringOptionsDiffer(liveSelection.steering, compatible.options ?? undefined)
  ) {
    refuseBatch('settings')
  }
  const body = combinedQueueBody(rows.map(({ card }) => card))
  const input: JournalSubmissionInput = {
    clientMessageId,
    fence,
    origin: 'client',
    handoverRecorded: true,
    queuedMessageId: `queue-batch:${clientMessageId}`,
    body,
    payloadFingerprint: agentSessionSendBodyFingerprint(target.sessionId, body),
    ...(compatible.options ? { options: compatible.options } : {})
  }
  return { input, rows }
}
