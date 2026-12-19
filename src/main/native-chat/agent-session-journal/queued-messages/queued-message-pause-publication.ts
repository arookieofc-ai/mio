import { createHash } from 'node:crypto'

import type * as journalTypes from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { JournalQueueReadCard } from '../journal-domain-queue-reads'
import type { DerivedQueuePause } from './queued-message-pause'

export function queueBatchRevision(
  epoch: string,
  rows: readonly JournalQueueReadCard[],
  pauses: readonly DerivedQueuePause[]
): string {
  const members = rows
    .filter((row) => row.state === 'waiting' || row.state === 'returned')
    .map(({ messageId, position, rowRevision, holdReason }) => [
      messageId,
      position,
      rowRevision,
      holdReason
    ])
  return createHash('sha256')
    .update(JSON.stringify([epoch, members, pauses]))
    .digest('hex')
}

export function queuePauseLiftOnItsWay<
  Submission extends Pick<journalTypes.AgentJournalSubmission, 'dispatchState' | 'acceptedSequence'>
>(
  pause: DerivedQueuePause,
  submissions: readonly Submission[],
  owesSend: (submission: Submission) => boolean = () => true
): boolean {
  const anchor = pause.since?.sequence ?? 0
  return submissions.some(
    (submission) =>
      submission.dispatchState === 'pending' &&
      (submission.acceptedSequence ?? 0) > anchor &&
      owesSend(submission)
  )
}
