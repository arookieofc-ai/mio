import type { AgentJournalSubmission } from '../../../shared/agent-session/journal/agent-session-journal-types'
import type { JournalInputPlaceStorage } from './journal-index-storage'
import type { JournalKeyedMap, JournalKeyedSet } from './journal-keyed-storage'

export type JournalInputEvidenceFacts = {
  inputIds: JournalKeyedMap<string, string>
  keptCards: JournalKeyedMap<string, JournalKeyedSet<string>>
  keptBySubmission: JournalKeyedMap<string, string>
  ordinals: JournalKeyedMap<string, number>
  statusPending: JournalKeyedMap<string, AgentJournalSubmission>
  steers: JournalKeyedMap<string, JournalInputPlaceStorage>
  steerTurns: JournalKeyedMap<string, string>
  /** Known inputs per send fingerprint, ordered (submittedAt, ordinal) like the echo claimant's scan. */
  echoCandidates: JournalKeyedMap<string, JournalInputPlaceStorage>
  /** The same minus inputs found already echoed; a refresh re-admits one. */
  openEchoCandidates: JournalKeyedMap<string, JournalInputPlaceStorage>
  echoFingerprints: JournalKeyedMap<string, string>
  /** Current /clear dividers by sequence; undefined until a query seeds it from the items. */
  clearDividers: JournalInputPlaceStorage | undefined
  statusPendingIds: () => Iterable<string>
  nextOrdinal: number
  personAcceptedSequence: number
}

export type JournalSubmissionLinkFacts = {
  linked: JournalKeyedMap<string, JournalKeyedMap<string, AgentJournalSubmission>>
  ids: JournalKeyedMap<string, { family: string; sequence: number }>
  latest: JournalKeyedMap<string, string>
  familyMembers: (family: string) => Iterable<AgentJournalSubmission>
  familyMemberIds: (family: string) => Iterable<string>
  /** Provider-accepted handover position, which can follow the admission coordinate. */
  acceptedHandoverAt: number
}
