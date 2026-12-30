import {
  CancelUsageLimitContinueParams,
  ListUsageLimitContinuesParams,
  ResumeUsageLimitContinueParams
} from '../../../../../../shared/rpc-contract/structured-agent-session/usage-limit-continue-params'
import { defineMethod } from '../../../core'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'

export const STRUCTURED_AGENT_SESSION_USAGE_LIMIT_CONTINUE_METHODS = [
  defineMethod({
    name: 'agentSession.listUsageLimitContinues',
    permission: 'workspace',
    params: ListUsageLimitContinuesParams,
    handler: async (params, ctx) => {
      const host = await requireInstalledStructuredHost(ctx)
      return host.usageLimitContinue.listSelected(params.provider)
    }
  }),
  defineMethod({
    name: 'agentSession.resumeUsageLimitContinue',
    permission: 'workspace',
    params: ResumeUsageLimitContinueParams,
    handler: async (params, ctx) => {
      const host = await requireInstalledStructuredHost(ctx, params.sessionId)
      return {
        outcome: await host.usageLimitContinue.resumeSelected({
          id: params.sessionId,
          provider: params.provider,
          switchedAt: params.switchedAt,
          cutId: params.cutId
        })
      }
    }
  }),
  defineMethod({
    name: 'agentSession.cancelUsageLimitContinue',
    permission: 'workspace',
    params: CancelUsageLimitContinueParams,
    handler: async (params, ctx) => {
      const host = await requireInstalledStructuredHost(ctx, params.sessionId)
      await host.usageLimitContinue.cancel(params)
      return { ok: true as const }
    }
  })
]
