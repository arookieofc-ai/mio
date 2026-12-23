import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { isNativeLocalLocation } from '../../../../shared/execution-host/execution-host'
import type { AgentSessionJournalIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { AgentChatPermissionChoice } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import {
  pendingAccountMove,
  provenAccountId,
  validAccountId
} from '../records/agent-session-account-move'

export type StructuredLaunchRequest = {
  identity: AgentSessionJournalIdentity
  /** The operation's named account, when its params declared one. */
  account?: NamedAccountAttempt
  targetAccount?: TargetAccount
  accountFence?: AgentSessionRecord['accountHome']
  /** The reservation's token, which the seal hands the child. */
  spawnToken: string
  permissionMode?: AgentChatPermissionChoice
}

export type TargetAccount = {
  readonly accountId: string | null
  readonly current: () => boolean
}

/** The account a create/send/attach explicitly asks for; the launch honors it or refuses. */
export type NamedAccountAttempt = { accountId: string | null }

export type NamedCodexLaunch = {
  targetAccount: TargetAccount
  onVerified: (check: (home: string | null) => Promise<void>) => void
}

export { validAccountId }

export type AccountFacts = {
  executionHostId: string
  provider: AgentSessionRecord['provider']
  hostCredentials: boolean
  live: boolean
  selectedId: string | null
  hostPick?: { id: string | null; by: 'person' | 'automatic' }
  autoSwitch: boolean
  availability: ReadonlyMap<string | null, 'available' | 'removed' | 'unavailable'>
  attempt?: NamedAccountAttempt
}

export type StructuredAccountRoute =
  | { kind: 'existing' }
  | { kind: 'keep-child' }
  | { kind: 'account'; accountId: string | null }
  | { kind: 'unavailable' }

export function structuredAgentAccountRoute(
  record: AgentSessionRecord,
  facts?: AccountFacts
): StructuredAccountRoute {
  if (!facts) {
    return { kind: 'existing' }
  }
  if (
    !facts.hostCredentials ||
    facts.executionHostId !== record.location.executionHostId ||
    !isNativeLocalLocation(record.location) ||
    facts.provider !== record.provider ||
    (record.provider !== 'claude' && record.provider !== 'codex')
  ) {
    return facts.attempt ? { kind: 'unavailable' } : { kind: 'existing' }
  }
  if (facts.live) {
    return facts.attempt ? { kind: 'unavailable' } : { kind: 'keep-child' }
  }
  const { selectedId, hostPick, availability, attempt } = facts
  const proven = provenAccountId(record)
  if (!attempt && proven === undefined) {
    return { kind: 'existing' }
  }
  const automatic =
    hostPick === undefined
      ? facts.autoSwitch
      : hostPick?.by === 'automatic' && hostPick.id === selectedId && validAccountId(selectedId)
  const move = pendingAccountMove(record)
  const keep = move && availability.get(move.accountId) !== 'removed' ? move.accountId : proven
  const accountId = attempt ? attempt.accountId : automatic ? selectedId : keep
  return validAccountId(accountId) && availability.get(accountId) === 'available'
    ? { kind: 'account', accountId }
    : { kind: 'unavailable' }
}
