import type { AgentJournalSubmission } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { memoryJournalMap } from './journal-memory-collections'
import type {
  JournalInputEvidenceFacts,
  JournalSubmissionLinkFacts
} from './journal-input-facts-storage'
import type { JournalKeyedMap } from './journal-keyed-storage'

export function memoryJournalInputEvidenceFacts(): JournalInputEvidenceFacts {
  const statusPending = new Map<string, AgentJournalSubmission>()
  return {
    inputIds: new Map(),
    keptCards: new Map(),
    keptBySubmission: new Map(),
    ordinals: new Map(),
    statusPending,
    steers: new Map(),
    steerTurns: new Map(),
    echoCandidates: new Map(),
    openEchoCandidates: new Map(),
    echoFingerprints: new Map(),
    clearDividers: undefined,
    statusPendingIds() {
      return memoryJournalMap(this.statusPending).keys()
    },
    nextOrdinal: 0,
    personAcceptedSequence: 0
  }
}

export function memoryJournalSubmissionLinkFacts(): JournalSubmissionLinkFacts {
  const linked = new Map<string, JournalKeyedMap<string, AgentJournalSubmission>>()
  return {
    linked,
    ids: new Map(),
    latest: new Map(),
    familyMembers(family) {
      const members = this.linked.get(family)
      return members ? memoryJournalMap(members).values() : []
    },
    familyMemberIds(family) {
      const members = this.linked.get(family)
      return members ? memoryJournalMap(members).keys() : []
    },
    acceptedHandoverAt: 0
  }
}
