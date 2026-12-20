import type { AgentSessionForkedFromMark } from '../conversation-naming/agent-session-fork-name'
import type { AgentSessionProviderContextBoundary } from '../conversation-context/agent-session-provider-context'
import type { AgentSessionFailureRowWords } from '../failures/agent-session-failure-words'
import type { AgentSessionHarnessSwitchRow } from '../../native-chat/native-chat-types'
import type {
  AgentJournalBoundedPayload,
  AgentJournalThreadGoalState,
  AgentJournalTurnLifecycle
} from './agent-session-journal-types'

type AgentJournalStatusItemFields = {
  kind: 'status'
  presentation?: string
  harnessSwitch?: AgentSessionHarnessSwitchRow
  contextClear?: AgentSessionProviderContextBoundary
  tone?: string
  turnLifecycle?: AgentJournalTurnLifecycle
  providerFrame?: { provider: string; kind: string; payload: AgentJournalBoundedPayload }
  threadGoal?: AgentJournalThreadGoalState
  mioStop?: { cause: string }
  forkedFrom?: AgentSessionForkedFromMark
}

export type AgentJournalPlainStatusItem = AgentJournalStatusItemFields & {
  text: string
  failure?: undefined
}

export type AgentJournalStatusItem =
  | AgentJournalPlainStatusItem
  | (AgentJournalStatusItemFields & AgentSessionFailureRowWords)
