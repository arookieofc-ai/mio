// Commit an in-chat harness switch once the outgoing harness owes no work.

import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { attachParamsForRecord } from '../host/structured-agent-session-conversation-open'
import type { StructuredAgentSessionHostSession } from '../host/structured-agent-session-host-types'
import type { StructuredAgentSessionMutationContext } from './structured-agent-session-mutation-context'
import * as switchRecord from '../../../runtime/agent-session/records/agent-session-record-provider-switch'
import type { AgentSessionChangeOrigin } from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import {
  buildProviderSwitchHandoff,
  hasConversationHistorySinceClear,
  resolveSwitchModelDisplayLabel,
  writeOwedProviderSwitchDivider
} from './structured-agent-session-provider-handoff'
type ProviderSwitchHostContext = Pick<
  StructuredAgentSessionMutationContext,
  'deps' | 'publish' | 'clearPromptSuggestion' | 'publishWorkChanged' | 'now'
>

export async function commitProviderSwitchOnRecord(
  context: ProviderSwitchHostContext,
  sessionId: string,
  session: StructuredAgentSessionHostSession,
  record: AgentSessionRecord,
  target: {
    provider: StructuredAgentId
    accountHome: AgentSessionAccountHome
    options?: Record<string, string>
    permissionMode?: string
    changedBy?: AgentSessionChangeOrigin
  }
): Promise<AgentSessionRecord> {
  // An earlier switch's divider lands first, so a new switch never replaces one still owed.
  await writeOwedProviderSwitchDivider(session.journal, record)
  const now = context.now()
  const hasHistory = await hasConversationHistorySinceClear(
    session.journal,
    record.lease.runtimeFence
  )
  const previousHandoff = switchRecord.isProviderHandoffBoundaryIntact(record)
    ? record.providerHandoff
    : undefined
  const restorePrevious = switchRecord.canRestorePreviousProviderHandleChain(
    record,
    target.provider,
    target.accountHome
  )
  const switchBoundaryOperationId = `switch:${now}:${target.provider}`
  const handoff =
    hasHistory && !restorePrevious
      ? buildProviderSwitchHandoff({
          record,
          previousHandoff,
          fromProvider: previousHandoff?.fromProvider ?? record.provider,
          targetProvider: target.provider,
          switchBoundaryOperationId,
          now
        })
      : undefined
  const fromModel = record.options?.model
  const model = target.options?.model
  const label = (agent: StructuredAgentId, m?: string) => {
    const sid = agent === record.provider ? sessionId : undefined
    return resolveSwitchModelDisplayLabel(context.deps, agent, m, sid, record.launchDirectory)
  }
  const [fromModelLabel, toModelLabel] = hasHistory
    ? await Promise.all([label(record.provider, fromModel), label(target.provider, model)])
    : [undefined, undefined]
  // The record commit is the switch; its divider row is derived from it, here or at next open.
  const updated = await context.deps.store.updateRecord(sessionId, {
    kind: 'commit-provider-switch',
    commit: {
      provider: target.provider,
      accountHome: target.accountHome,
      options: target.options,
      permissionMode: target.permissionMode,
      handoff,
      ...(hasHistory
        ? {
            divider: {
              fromAgent: record.provider,
              toAgent: target.provider,
              ...(fromModel ? { fromModel } : {}),
              ...(model ? { toModel: model } : {}),
              ...(fromModelLabel ? { fromModelLabel } : {}),
              ...(toModelLabel ? { toModelLabel } : {}),
              ...(target.changedBy ? { changedBy: target.changedBy } : {})
            }
          }
        : {}),
      ...(restorePrevious ? { restorePrevious: true } : { switchBoundaryOperationId }),
      now
    }
  })
  const providerChanged = record.provider !== target.provider
  if (providerChanged) {
    context.clearPromptSuggestion?.(sessionId)
  }
  const conversation = context.deps.store.getConversation(sessionId)
  if (conversation) {
    session.params = attachParamsForRecord(conversation, {
      clientOperationId: session.params.envelope.clientOperationId,
      expectedRuntimeFence: updated.lease.runtimeFence
    })
  }
  const journalChanged = await writeOwedProviderSwitchDivider(session.journal, updated)
  if (journalChanged) {
    context.publish(sessionId, session.journal)
  }
  context.publishWorkChanged(sessionId)
  return updated
}
