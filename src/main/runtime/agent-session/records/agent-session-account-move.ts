import { agentSessionNeverStarted } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { isNativeLocalLocation } from '../../../../shared/execution-host/execution-host'
import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import {
  canonicalAgentSessionAccountId,
  isOptionalAgentSessionLaunchedAccount
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecordStore } from './agent-session-record-store'

type Move = NonNullable<AgentSessionRecord['pendingAccountMove']>
type Segment = Pick<
  AgentSessionRecord,
  'accountHome' | 'providerSwitchedAtFence' | 'launchedAccount' | 'pendingAccountMove'
>

export function validAccountId(id: unknown): id is string | null {
  return canonicalAgentSessionAccountId(id) !== undefined
}

export function provenAccountId(record: Segment): string | null | undefined {
  const proof = record.launchedAccount
  if (
    !proof ||
    !isOptionalAgentSessionLaunchedAccount(proof) ||
    !('variable' in proof.accountHome) ||
    !('variable' in record.accountHome) ||
    proof.accountHome.variable !== record.accountHome.variable ||
    proof.fence <= (record.providerSwitchedAtFence ?? 0)
  ) {
    return undefined
  }
  if (proof.accountId === undefined) {
    return 'path' in proof.accountHome &&
      'path' in record.accountHome &&
      proof.accountHome.path === record.accountHome.path
      ? null
      : undefined
  }
  return typeof proof.accountId === 'string' && validAccountId(proof.accountId)
    ? proof.accountId
    : undefined
}

export function pendingAccountMove(record: Segment): Move | undefined {
  const move = record.pendingAccountMove
  return move &&
    move.launchFence === record.launchedAccount?.fence &&
    validAccountId(move.accountId) &&
    provenAccountId(record) !== undefined
    ? move
    : undefined
}

type SessionAccountRecord = Segment & Pick<AgentSessionRecord, 'selectedAccountId'>

export function declaredSessionAccountId(record: SessionAccountRecord): string | null | undefined {
  const move = pendingAccountMove(record)
  return move ? move.accountId : record.selectedAccountId
}

export function sessionAccountForDisplay(
  record: SessionAccountRecord & Pick<AgentSessionRecord, 'provider' | 'location'>
): { accountId: string | null } | undefined {
  if (
    !isNativeLocalLocation(record.location) ||
    (record.provider !== 'claude' && record.provider !== 'codex')
  ) {
    return undefined
  }
  const declared = declaredSessionAccountId(record)
  const accountId = declared === undefined ? provenAccountId(record) : declared
  return accountId === undefined ? undefined : { accountId }
}

export type AccountSelectionCommand = {
  kind: 'account-selection'
  provider: AgentSessionRecord['provider']
  runtimeFence: number
  expected: string | null | undefined
  destination: string | null | undefined
  liveAccount: string | null | undefined
}

export function applyAccountSelection(
  record: AgentSessionRecord,
  command: AccountSelectionCommand
): AgentSessionRecord {
  const allowed =
    command.liveAccount === undefined
      ? agentSessionNeverStarted(record)
      : record.lease.claimStatus === 'live' &&
        record.launchedAccount?.fence === command.runtimeFence &&
        provenAccountId(record) === command.liveAccount
  if (
    !allowed ||
    record.provider !== command.provider ||
    (record.provider !== 'claude' && record.provider !== 'codex') ||
    !isNativeLocalLocation(record.location) ||
    record.lease.runtimeFence !== command.runtimeFence ||
    record.selectedAccountId !== command.expected ||
    record.pendingAccountMove !== undefined ||
    (command.destination !== undefined && !validAccountId(command.destination))
  ) {
    throw agentSessionRefusalError('agent_session_ownership_unknown', { reason: 'leaseMoved' })
  }
  const { selectedAccountId: _previous, ...rest } = record
  return command.destination === undefined
    ? rest
    : { ...rest, selectedAccountId: command.destination }
}

export type AccountMoveCommand = {
  kind: 'account-move'
  provider: AgentSessionRecord['provider']
  launchFence: number
  expected: Move | undefined
  destination: { accountId: string | null } | null
}

function checkMove(record: AgentSessionRecord, command: AccountMoveCommand): void {
  const prior = pendingAccountMove(record)
  if (
    record.provider !== command.provider ||
    (record.provider !== 'claude' && record.provider !== 'codex') ||
    !isNativeLocalLocation(record.location) ||
    record.lease.ownerProcess !== null ||
    record.lease.claimStatus !== 'released' ||
    provenAccountId(record) === undefined ||
    record.launchedAccount?.fence !== command.launchFence ||
    prior?.launchFence !== command.expected?.launchFence ||
    prior?.accountId !== command.expected?.accountId ||
    (command.destination !== null && !validAccountId(command.destination.accountId))
  ) {
    throw agentSessionRefusalError('agent_session_ownership_unknown', { reason: 'leaseMoved' })
  }
}

export function applyAccountMove(
  record: AgentSessionRecord,
  command: AccountMoveCommand
): AgentSessionRecord {
  checkMove(record, command)
  const { pendingAccountMove: _previous, ...rest } = record
  return command.destination
    ? {
        ...rest,
        pendingAccountMove: {
          accountId: command.destination.accountId,
          launchFence: command.launchFence
        }
      }
    : rest
}

export async function commitAccountMove(
  store: Pick<AgentSessionRecordStore, 'updateRecord' | 'requireWritableRecord'>,
  expected: AgentSessionRecord,
  destination: AccountMoveCommand['destination'],
  check: () => void
): Promise<Move | undefined> {
  const command: AccountMoveCommand = {
    kind: 'account-move',
    provider: expected.provider,
    launchFence: expected.launchedAccount?.fence ?? 0,
    expected: pendingAccountMove(expected),
    destination
  }
  const record = await store.updateRecord(expected.sessionId, command, () => {
    check()
    checkMove(store.requireWritableRecord(expected.sessionId), command)
  })
  return record.pendingAccountMove
}

export function reconcileAccountMove(
  previous: AgentSessionRecord,
  proved: AgentSessionRecord,
  kept: boolean
): AgentSessionRecord {
  const move = pendingAccountMove(previous)
  if (
    !move ||
    !proved.launchedAccount ||
    proved.launchedAccount.fence <= move.launchFence ||
    proved.pendingAccountMove?.launchFence !== move.launchFence ||
    proved.pendingAccountMove.accountId !== move.accountId
  ) {
    return proved
  }
  if (kept) {
    return { ...proved, pendingAccountMove: { ...move, launchFence: proved.launchedAccount.fence } }
  }
  const { pendingAccountMove: _consumed, ...rest } = proved
  return { ...rest, selectedAccountId: move.accountId }
}
