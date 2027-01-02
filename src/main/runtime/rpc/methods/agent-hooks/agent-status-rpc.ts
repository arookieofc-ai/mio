import { defineStreamingMethod } from '../../core'
import { workspaceMethod } from '../method-by-permission'
import { agentHookServer } from '../../../../agent-hooks/server/agent-hook-server'
import { toAgentStatusIpcPayload } from '../../../../agent-hooks/server/server-status-identity'
import { getMigrationUnsupportedPtySnapshot } from '../../../../agent-hooks/observations/migration-unsupported-pty-state'
import type { AgentStatusCacheIdentity } from '../../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import {
  AgentStatusCacheIdentitySchema,
  AgentStatusDropByTabPrefixParams,
  AgentStatusDropPersistedBatchParams,
  AgentStatusInferInterruptParams,
  AgentStatusInferQuestionAnsweredParams,
  AgentStatusPaneKeyParams,
  AgentStatusPublishListVerdictsParams,
  AgentStatusRetirePaneAuthorityParams,
  AgentStatusTransferPaneAuthorityParams
} from '../../../../../shared/rpc-contract/accounts/agent-status-params'

function dropMatchingPersistedIdentity(identity: AgentStatusCacheIdentity): void {
  const rows = agentHookServer.getStatusSnapshotForPane(identity.paneKey)
  const matches = rows.some(
    (row) =>
      row.paneKey === identity.paneKey &&
      row.receivedAt === identity.receivedAt &&
      row.stateStartedAt === identity.stateStartedAt
  )
  if (matches) {
    agentHookServer.dropStatusEntry(identity.paneKey, { preserveResumeIdentity: false })
  }
}

export const AGENT_STATUS_RPC_METHODS = [
  workspaceMethod('agentStatus.getSnapshot', null, async () => agentHookServer.getStatusSnapshot()),
  workspaceMethod('agentStatus.inferInterrupt', AgentStatusInferInterruptParams, async (params) =>
    agentHookServer.inferInterrupt({
      ...params,
      baselineAgentType: params.baselineAgentType
    })
  ),
  workspaceMethod(
    'agentStatus.inferQuestionAnswered',
    AgentStatusInferQuestionAnsweredParams,
    async (params) =>
      agentHookServer.inferQuestionAnswered({
        ...params,
        baselineAgentType: params.baselineAgentType
      })
  ),
  workspaceMethod(
    'agentStatus.hasVerifiableAgentProcess',
    AgentStatusPaneKeyParams,
    async (params) => agentHookServer.hasVerifiableAgentProcess(params.paneKey)
  ),
  workspaceMethod('agentStatus.getMigrationUnsupportedSnapshot', null, async () =>
    getMigrationUnsupportedPtySnapshot()
  ),
  workspaceMethod('agentStatus.hasRestartOffers', null, async () => false),
  workspaceMethod('agentStatus.drop', AgentStatusPaneKeyParams, async (params) => {
    agentHookServer.dropStatusEntry(params.paneKey)
    return { ok: true as const }
  }),
  workspaceMethod('agentStatus.dropPersisted', AgentStatusCacheIdentitySchema, async (params) => {
    dropMatchingPersistedIdentity(params)
    return { ok: true as const }
  }),
  workspaceMethod(
    'agentStatus.dropPersistedBatch',
    AgentStatusDropPersistedBatchParams,
    async (params) => {
      for (const identity of params.identities) {
        dropMatchingPersistedIdentity(identity)
      }
      return { ok: true as const }
    }
  ),
  workspaceMethod('agentStatus.reconcileEndedProcess', AgentStatusPaneKeyParams, async (params) => {
    agentHookServer.reconcileEndedProcessForPaneKeys([params.paneKey], { confirmedExit: true })
    return { ok: true as const }
  }),
  workspaceMethod(
    'agentStatus.dropByTabPrefix',
    AgentStatusDropByTabPrefixParams,
    async (params) => {
      const prefix = `${params.tabId}:`
      for (const row of agentHookServer.getStatusSnapshot()) {
        if (row.paneKey === params.tabId || row.paneKey.startsWith(prefix)) {
          agentHookServer.dropStatusEntry(row.paneKey)
        }
      }
      return { ok: true as const }
    }
  ),
  workspaceMethod(
    'agentStatus.retirePaneAuthority',
    AgentStatusRetirePaneAuthorityParams,
    async (params) => {
      agentHookServer.retirePaneAuthority(params.paneKey, params.retirementId)
      return { ok: true as const }
    }
  ),
  workspaceMethod('agentStatus.restorePaneAuthority', AgentStatusPaneKeyParams, async (params) => {
    agentHookServer.restorePaneAuthority(params.paneKey)
    return { ok: true as const }
  }),
  workspaceMethod(
    'agentStatus.transferPaneAuthority',
    AgentStatusTransferPaneAuthorityParams,
    async (params) => {
      agentHookServer.transferPaneAuthority(params.fromPaneKey, params.toPaneKey, params.ptyId)
      return { ok: true as const }
    }
  ),
  workspaceMethod(
    'agentStatus.publishListVerdicts',
    AgentStatusPublishListVerdictsParams,
    async () => ({ ok: true as const })
  ),
  defineStreamingMethod({
    name: 'agentStatus.subscribe',
    permission: 'workspace',
    params: null,
    handler: async (_params, ctx, emit) => {
      await new Promise<void>((resolve) => {
        const unsubSet = agentHookServer.subscribeEnrichedStatus((enriched) => {
          emit({ type: 'set', payload: toAgentStatusIpcPayload(enriched) })
        })
        const unsubClear = agentHookServer.subscribePaneStatusClear((clear) => {
          emit({ type: 'clear', payload: clear })
        })
        const subscriptionId = `agent-status-${ctx.connectionId ?? 'local'}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        ctx.runtime.registerSubscriptionCleanup(
          subscriptionId,
          () => {
            unsubSet()
            unsubClear()
            emit({ type: 'end' })
            resolve()
          },
          ctx.connectionId
        )
        emit({ type: 'ready', subscriptionId })
      })
    }
  })
]
