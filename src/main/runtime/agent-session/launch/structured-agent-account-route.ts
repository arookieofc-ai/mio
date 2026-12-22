import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSessionJournalIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { AgentChatPermissionChoice } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'

export type StructuredLaunchRequest = {
  identity: AgentSessionJournalIdentity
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

export type NamedCodexLaunch = {
  targetAccount: TargetAccount
  onVerified: (check: (home: string | null) => Promise<void>) => void
}

export function validAccountId(id: unknown): id is string | null {
  return (
    id === null ||
    (typeof id === 'string' && id.trim() !== '' && id.length <= 200 && !id.includes('\0'))
  )
}
