import type { AgentJournalCursor } from '../../../shared/agent-session/journal/agent-session-journal-identity'
import type { JournalWriterSettled } from './journal-sql-failure'
import type { JournalWriterCoordinate } from './journal-writer-effects'
import {
  journalDomainCommit,
  type JournalDomainCommit,
  type JournalDomainSubmissionCoordinate
} from './journal-domain-submission-records'

export type JournalDomainInputCoordinate =
  | JournalDomainSubmissionCoordinate
  | {
      kind: 'queue' | 'item' | 'command-settle'
      cursor: AgentJournalCursor
      fence: number
      observedAt: number
    }

export function journalInputCoordinate(
  position: Pick<JournalDomainInputCoordinate, 'kind' | 'cursor'>,
  epoch = position.cursor.epoch
): JournalWriterCoordinate {
  return {
    kind:
      position.kind === 'queue-reopen'
        ? 'tombstone'
        : position.kind === 'command-settle'
          ? 'lifecycle-batch'
          : position.kind,
    epoch,
    seq: position.cursor.sequence
  }
}

/** Only successful savepoints contribute payloads and receipt coordinates to publication. */
export type JournalDomainInputCommit<Value> = JournalDomainCommit<
  JournalWriterSettled<Value>,
  JournalDomainInputCoordinate
>

export function journalDomainInputCommit<Value>(
  cursor: AgentJournalCursor,
  value: Value
): JournalDomainInputCommit<Value> {
  return journalDomainCommit(cursor, { value })
}

export function appendJournalDomainInputCommit<Value>(
  result: JournalDomainInputCommit<Value>,
  commit: Omit<JournalDomainInputCommit<unknown>, 'value'>
): void {
  result.cursor = commit.cursor
  result.coordinates.push(...commit.coordinates)
  result.items.push(...commit.items)
  result.insertedItemIds ??= []
  result.insertedItemIds.push(...(commit.insertedItemIds ?? []))
  result.removedItemIds.push(...commit.removedItemIds)
  result.receipts.push(...commit.receipts)
  result.cards.push(...commit.cards)
  result.inputChanged ||= commit.inputChanged
  if (commit.promptDispatches?.length) {
    result.promptDispatches ??= []
    result.promptDispatches.push(...commit.promptDispatches)
  }
  result.acceptedInputs = commit.acceptedInputs ?? result.acceptedInputs
  if (commit.editDeadline !== undefined) {
    result.editDeadline = commit.editDeadline
  }
  if (commit.referencedUploads?.length) {
    result.referencedUploads = [...(result.referencedUploads ?? []), ...commit.referencedUploads]
  }
}
