import {
  CancelUsageLimitContinueParams,
  ListUsageLimitContinuesParams,
  ResumeUsageLimitContinueParams
} from '../../../../../../shared/rpc-contract/structured-agent-session/usage-limit-continue-params'
import { workspaceMethod } from '../../method-by-permission'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'

export const STRUCTURED_AGENT_SESSION_USAGE_LIMIT_CONTINUE_METHODS = [
  workspaceMethod(
    'agentSession.listUsageLimitContinues',
    ListUsageLimitContinuesParams,
    async (params, ctx) => {
      const host = await requireInstalledStructuredHost(ctx)
      return host.usageLimitContinue.listSelected(params.provider)
    }
  ),
  workspaceMethod(
    'agentSession.resumeUsageLimitContinue',
    ResumeUsageLimitContinueParams,
    async (params, ctx) => {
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
  ),
  workspaceMethod(
    'agentSession.cancelUsageLimitContinue',
    CancelUsageLimitContinueParams,
    async (params, ctx) => {
      const host = await requireInstalledStructuredHost(ctx, params.sessionId)
      await host.usageLimitContinue.cancel(params)
      return { ok: true as const }
    }
  )
]
