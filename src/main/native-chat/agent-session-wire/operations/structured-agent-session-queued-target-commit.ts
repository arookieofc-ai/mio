import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  agentJournalItemKey,
  agentJournalSubmissionKey
} from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalSubmission
} from '../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  agentSessionFailureFact,
  providerDiagnostic
} from '../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import {
  modelSwitchDividerItemId,
  stagedTargetSelectionsEqual,
  type StructuredAgentSessionStagedTargetSelection
} from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import { modelSwitchStatusBody } from '../../../runtime/agent-session/records/agent-session-record-options'
import type { StructuredAgentSessionMutationContext } from './structured-agent-session-mutation-context'
import type { StructuredAgentSessionHostSession } from '../host/structured-agent-session-host-types'
import { readHostStructuredAgentSessionWork } from '../observations/structured-agent-session-read-work'
import { adapterSupportsCreateIfDeclared } from '../providers/structured-agent-session-provider-support'
import { commitProviderSwitchOnRecord } from './structured-agent-session-provider-switch-commit'
import {
  hasConversationHistorySinceClear,
  queuedPickApprovalRefusal,
  queuedPickPermissionMode
} from './structured-agent-session-provider-handoff'

type SwitchContext = Pick<
  StructuredAgentSessionMutationContext,
  | 'deps'
  | 'sessions'
  | 'stopAgent'
  | 'now'
  | 'publish'
  | 'publishWorkChanged'
  | 'clearPromptSuggestion'
  | 'readStopping'
> & {
  owesWork: (sessionId: string, id: string) => Promise<boolean>
}

type Lookup = {
  target: StructuredAgentSessionStagedTargetSelection
  permissionMode?: string
  accountHome?: AgentSessionAccountHome
  failed?: boolean
}

export type QueuedTargetResult = 'ready' | 'stop' | 'continue' | { lookup: Promise<void> }

export async function isIndependentTargetlessTurn(
  session: StructuredAgentSessionHostSession,
  submission: AgentJournalSubmission
): Promise<boolean> {
  if (submission.handedOverAt !== undefined || submission.recovered) {
    return false
  }
  const body = await session.journal.reads.itemBody(
    agentJournalSubmissionKey(submission.clientMessageId)
  )
  if (body?.kind !== 'message' || body.command || body.connectorClaim) {
    return false
  }
  return (
    submission.queuedMessageId !== undefined ||
    submission.origin !== 'host' ||
    submission.source !== undefined ||
    body.origin !== undefined
  )
}

async function flushPendingModelChange(
  context: SwitchContext,
  session: StructuredAgentSessionHostSession,
  record: AgentSessionRecord
) {
  const { sessionId, pendingModelChange: pending, lease } = record
  const fence = lease.runtimeFence
  if (!pending || (lease.claimStatus !== 'live' && lease.claimStatus !== 'released')) {
    return
  }
  const { journal } = session
  const id = { provider: 'mio' as const, clientMessageId: modelSwitchDividerItemId(fence, pending) }
  if (
    (await hasConversationHistorySinceClear(journal, fence)) &&
    !(await journal.reads.itemBody(agentJournalItemKey(id)))
  ) {
    await journal.appendItem(id, modelSwitchStatusBody(record.provider, pending), {
      fence,
      turnScope: AGENT_JOURNAL_THREAD_SCOPE
    })
    context.publish(sessionId, journal)
  }
  await context.deps.store.replaceSessionOptions({
    sessionId,
    fence,
    options: record.options ?? {},
    pendingModelChange: null,
    expectedUpdatedAt: record.updatedAt,
    expectedOptions: record.options ?? {},
    now: context.now()
  })
  context.publishWorkChanged(sessionId)
}

// Account lookup runs outside the conversation lane. Re-read both the target and the work on return.
export function createQueuedTargetCommit(context: SwitchContext) {
  const lookups = new WeakMap<StructuredAgentSessionHostSession, Lookup>()
  const { deps, sessions } = context
  return async (
    sessionId: string,
    submission: AgentJournalSubmission
  ): Promise<QueuedTargetResult> => {
    const record = deps.store.getRecord(sessionId)
    const session = sessions.get(sessionId)
    const target = record?.stagedTargetSelection
    if (!record || !session || (!target && !record.pendingModelChange)) {
      return 'ready'
    }
    const { state } = await readHostStructuredAgentSessionWork(
      { store: deps.store, sessions },
      sessionId,
      { kind: 'state' }
    )
    if (state.activeTurn !== null) {
      return 'ready'
    }
    if (!target || target.agent === record.provider) {
      await flushPendingModelChange(context, session, record)
      return 'ready'
    }
    if (!(await isIndependentTargetlessTurn(session, submission))) {
      return 'ready'
    }
    const owesWork = async () =>
      !!session.child?.close ||
      session.child?.phase === 'starting' ||
      (await context.readStopping(sessionId)) ||
      (await context.owesWork(sessionId, submission.clientMessageId))
    if (
      state.owedEnteredSubmissions.length ||
      state.commandAdmission.promptPending ||
      (await owesWork())
    ) {
      return 'stop'
    }
    const mode = queuedPickPermissionMode(
      target.agent,
      target.permissionMode,
      record,
      () => target.permissionMode ?? null
    )
    const refusal = queuedPickApprovalRefusal(target.agent, record)
    const lookup = lookups.get(session)
    const resolve = deps.resolveSwitchAccountHome
    const supported =
      resolve &&
      deps.agents.definition(target.agent) &&
      adapterSupportsCreateIfDeclared(deps.adapter, record.location, target.agent)
    if (
      !refusal &&
      supported &&
      (!lookup ||
        !stagedTargetSelectionsEqual(lookup.target, target) ||
        lookup.permissionMode !== mode)
    ) {
      const entry: Lookup = { target, permissionMode: mode }
      lookups.set(session, entry)
      return {
        lookup: resolve(target.agent, record, mode).then(
          (home) => {
            entry.accountHome = home
          },
          (error: unknown) => {
            entry.failed = true
            deps.logger.warn('resolving the new agent account failed', {
              scope: 'bot-launch-sync',
              sessionId,
              error
            })
          }
        )
      }
    }
    lookups.delete(session)
    if (refusal || !supported || lookup?.failed || !lookup?.accountHome) {
      await deps.store.updateRecord(sessionId, {
        kind: 'staged-target-selection',
        targetSelection: null,
        onlyIfAgent: target.agent,
        now: context.now()
      })
      const reason =
        refusal ??
        `Could not switch to ${target.agent}. Check the agent and its account on this host.`
      await session.journal.resolveDispatch({
        clientMessageId: submission.clientMessageId,
        state: 'rejected',
        fence: record.lease.runtimeFence,
        ...agentSessionFailureWords(
          agentSessionFailureFact('providerRejected', {
            detail: providerDiagnostic(reason, 'person')
          }),
          { surface: 'rejection' }
        )
      })
      context.publish(sessionId, session.journal)
      context.publishWorkChanged(sessionId)
      return 'continue'
    }
    if (session.child) {
      await context.stopAgent(sessionId, { cause: 'evict', resting: true })
    }
    const latest = deps.store.getRecord(sessionId)
    if (
      !latest ||
      latest.rewind?.phase === 'prepared' ||
      latest.rewind?.phase === 'provider-succeeded' ||
      session.child ||
      latest.lease.ownerProcess !== null ||
      latest.lease.claimStatus !== 'released' ||
      !stagedTargetSelectionsEqual(latest.stagedTargetSelection, target) ||
      (await owesWork())
    ) {
      return 'stop'
    }
    await commitProviderSwitchOnRecord(context, sessionId, session, latest, {
      provider: target.agent,
      accountHome: lookup.accountHome,
      options: target.options,
      permissionMode: mode,
      changedBy: target.changedBy
    })
    return 'ready'
  }
}
