// Updates for the user's own agent CLIs, checked and run on the host they are installed on.

import {
  AgentCliAutoUpdateAnswerParams,
  AgentCliUpdateCheckParams,
  AgentCliUpdateRunParams
} from '../../../../../shared/rpc-contract/host-management/agent-cli-update-params'
import { agentCliAutoUpdateService } from '../../../construction/runtime-agent-cli-auto-update'
import { effectiveAgentCliUpdateMode } from '../../../../../shared/updater/agent-cli-update-mode'
import { getActiveAgentCliPolicy } from '../../../../mio-profiles/cloud-auth/active-team-capabilities'
import { canChooseAutomaticUpdates } from './agent-cli-update-preference'
import { answerAgentCliAutoUpdateCard } from '../../../../agent-cli-update/agent-cli-consent'
import {
  checkAgentCliUpdates,
  onAgentCliUpdateFinished,
  runAgentCliUpdate
} from '../../../../agent-cli-update/agent-cli-update-service'
import { defineMethod, defineStreamingMethod } from '../../core'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'

export const AGENT_CLI_UPDATE_METHODS = [
  defineMethod({
    name: 'agentCliUpdate.check',
    permission: 'workspace',
    params: AgentCliUpdateCheckParams,
    handler: ({ agents }, { runtime }) => {
      const settings = runtime.requireStore().getSettings()
      if (effectiveAgentCliUpdateMode(settings, getActiveAgentCliPolicy()) === 'off') {
        return { updates: [], current: [] }
      }
      return checkAgentCliUpdates(settings, agents)
    }
  }),
  defineMethod({
    name: 'agentCliUpdate.run',
    permission: 'host-admin',
    params: AgentCliUpdateRunParams,
    handler: ({ agent }, { runtime }) =>
      runAgentCliUpdate(agent, runtime.requireStore().getSettings())
  }),
  defineMethod({
    name: 'agentCliAutoUpdate.getState',
    permission: 'workspace',
    params: null,
    handler: async (_params, { runtime }) => {
      const service = agentCliAutoUpdateService(runtime)
      return service.state
    }
  }),
  defineMethod({
    name: 'agentCliAutoUpdate.evaluate',
    permission: 'host-admin',
    params: null,
    handler: async (_params, { runtime }) => {
      const service = agentCliAutoUpdateService(runtime)
      await service.activate()
      await service.loaded?.refreshShowCard()
    }
  }),
  defineMethod({
    name: 'agentCliAutoUpdate.answerCard',
    permission: 'host-admin',
    params: AgentCliAutoUpdateAnswerParams,
    handler: async ({ mode }, context) => {
      if (!canChooseAutomaticUpdates(context)) {
        return { saved: false }
      }
      const { runtime } = context
      const service = agentCliAutoUpdateService(runtime)
      if (!service.state.showCard) {
        return { saved: false }
      }
      const result = await answerAgentCliAutoUpdateCard(runtime.requireStore(), mode)
      await service.loaded?.refreshShowCard()
      return result
    }
  }),
  // Names each agent whose update finished, so every client checks again.
  defineStreamingMethod({
    name: 'agentCliUpdate.subscribe',
    permission: 'workspace',
    params: null,
    handler: async (_params, ctx, emit) => {
      let dispose = (): void => {}
      const frame = ctx.requestId ? `:${ctx.requestId}` : ''
      const stream = bindStructuredAgentSessionStream(
        ctx,
        `agentCliUpdate:${ctx.connectionId ?? 'local'}${frame}`,
        () => dispose()
      )
      if (stream.isClosed()) {
        return
      }
      dispose = onAgentCliUpdateFinished((agent) => {
        if (!stream.isClosed()) {
          emit({ agent })
        }
      })
      emit({ agent: null })
    }
  }),
  defineStreamingMethod({
    name: 'agentCliAutoUpdate.subscribe',
    permission: 'workspace',
    params: null,
    handler: async (_params, ctx, emit) => {
      let dispose = (): void => {}
      const frame = ctx.requestId ? `:${ctx.requestId}` : ''
      const stream = bindStructuredAgentSessionStream(
        ctx,
        `agentCliAutoUpdate:${ctx.connectionId ?? 'local'}${frame}`,
        () => dispose()
      )
      if (stream.isClosed()) {
        return
      }
      const service = agentCliAutoUpdateService(ctx.runtime)
      dispose = service.subscribe((state) => {
        if (!stream.isClosed()) {
          emit(state)
        }
      })
      emit(service.state)
    }
  })
] as const
