import { agentSessionNeverStarted } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSessionMutationResult } from '../../../../shared/agent-session/agent-session-wire'
import {
  isAgentSessionRefusalError,
  refuse
} from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { AgentSessionRecordStore } from '../../../runtime/agent-session/records/agent-session-record-store'
import {
  commitAccountMove,
  type AccountSelectionCommand,
  pendingAccountMove,
  validAccountId
} from '../../../runtime/agent-session/records/agent-session-account-move'
import type { NamedAccountAttempt } from '../../../runtime/agent-session/launch/structured-agent-account-route'
import type { AgentSessionSendResult } from '../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionTurnContext, TurnOutcome } from './structured-agent-session-turns'
import type { StructuredAgentSessionMutationContext } from './structured-agent-session-mutation-context'
import type { StructuredAgentSessionCaller } from '../host/structured-agent-session-host-types'
import type { StructuredAgentSessionHostDeps } from '../host/structured-agent-session-host-types'
import {
  admitStructuredAgentSessionSend,
  type StructuredSendAdmissionParams
} from '../delivery/structured-agent-session-send-admission'
import { sendTellingAdmitted } from './structured-agent-session-message-admitted'
import {
  forgetNativeChatPrompt,
  rememberNativeChatPrompt
} from '../../../telemetry/native-chat-prompt-submissions'

type SendAccountMoveStore = Pick<
  AgentSessionRecordStore,
  'updateRecord' | 'requireWritableRecord' | 'getRecord'
>

export type AppliedSendAccountMove =
  | { committed: true; revert: () => Promise<void> }
  | { committed: false; result: AgentSessionMutationResult<never> }

/** A send naming an account moves the chat to it before admission, or refuses when it cannot.
 *  A send the admission later refuses restores the route it found, so refused sends move nothing. */
export async function applySendAccountMove(
  store: SendAccountMoveStore,
  record: AgentSessionRecord,
  account: NamedAccountAttempt
): Promise<AppliedSendAccountMove> {
  if (!validAccountId(account.accountId)) {
    return {
      committed: false,
      result: {
        ok: false,
        refusal: refuse(
          'agent_session_operation_invalid',
          { reason: 'requestMalformed' },
          'The requested account is malformed.'
        )
      }
    }
  }
  const prior = pendingAccountMove(record)
  try {
    if (record.lease.claimStatus === 'live' || agentSessionNeverStarted(record)) {
      const command: AccountSelectionCommand = {
        kind: 'account-selection',
        provider: record.provider,
        runtimeFence: record.lease.runtimeFence,
        expected: record.selectedAccountId,
        destination: account.accountId,
        liveAccount: record.lease.claimStatus === 'live' ? account.accountId : undefined
      }
      await store.updateRecord(record.sessionId, command)
      return {
        committed: true,
        revert: async () => {
          await store.updateRecord(record.sessionId, {
            ...command,
            expected: command.destination,
            destination: command.expected
          })
        }
      }
    }
    const committed = await commitAccountMove(store, record, account, () => {})
    return {
      committed: true,
      revert: async () => {
        await commitAccountMove(
          store,
          { ...record, pendingAccountMove: committed },
          prior ? { accountId: prior.accountId } : null,
          () => {}
        )
      }
    }
  } catch (error) {
    if (isAgentSessionRefusalError(error)) {
      return { committed: false, result: { ok: false, refusal: error.refusal } }
    }
    throw error
  }
}

/** Under a committed account move, run the journaled send admission; a refusal or failure
 *  restores the route the record held before the attempt. */
export async function runAccountMovedSend(
  context: StructuredAgentSessionMutationContext,
  caller: StructuredAgentSessionCaller,
  ctx: AgentSessionTurnContext,
  record: AgentSessionRecord | null,
  params: StructuredSendAdmissionParams & {
    account?: NamedAccountAttempt
    beforeRun?: () => void | Promise<void>
  }
): Promise<TurnOutcome<AgentSessionSendResult>> {
  if (
    params.account !== undefined &&
    (!record ||
      (params.envelope.expectedRuntimeFence != null &&
        params.envelope.expectedRuntimeFence < (record.providerSwitchedAtFence ?? 0)))
  ) {
    return {
      ok: false,
      refusal: refuse(
        'agent_session_ownership_unknown',
        { reason: 'leaseMoved' },
        'The conversation owner changed.'
      )
    }
  }
  const accountMove =
    params.account !== undefined && record
      ? await applySendAccountMove(context.deps.store, record, params.account)
      : null
  if (accountMove && !accountMove.committed) {
    return accountMove.result
  }
  const restoreAccountMove = () => revertSendAccountMove(context.deps, ctx.sessionId, accountMove)
  try {
    await params.beforeRun?.()
    if (params.userSend && !params.body.command) {
      rememberNativeChatPrompt(
        ctx.journal,
        params.envelope.clientOperationId,
        ctx.agent,
        caller.userClient,
        caller.telemetryOwnerKey
      )
    }
    const sent = await sendTellingAdmitted(context.deps, record, params, ctx, () =>
      admitStructuredAgentSessionSend(context, ctx, params)
    )
    if (!sent.ok) {
      await restoreAccountMove()
      forgetNativeChatPrompt(ctx.journal, params.envelope.clientOperationId)
    }
    return sent
  } catch (error) {
    const id = params.envelope.clientOperationId
    const submission = await ctx.journal.reads.submission(id)
    const queued = await ctx.journal.queuedMessages.get(id)
    if (!submission && !queued) {
      await restoreAccountMove()
      forgetNativeChatPrompt(ctx.journal, id)
    }
    throw error
  }
}

async function revertSendAccountMove(
  deps: Pick<StructuredAgentSessionHostDeps, 'logger'>,
  sessionId: string,
  applied: AppliedSendAccountMove | null
): Promise<void> {
  if (!applied?.committed) {
    return
  }
  try {
    await applied.revert()
  } catch (error) {
    deps.logger.warn('restoring the account move of a refused send failed', {
      scope: 'send-account-move',
      sessionId,
      error
    })
  }
}
