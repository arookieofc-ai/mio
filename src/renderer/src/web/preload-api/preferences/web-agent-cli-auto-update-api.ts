import type { AgentCliAutoUpdateApi } from '../../../../../shared/desktop-api/api/preferences/agent-cli-auto-update-api'
import { isAgentCliAutoUpdateState } from '@/lib/agent-cli-update/agent-cli-auto-update-contract'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import {
  getClientForEnvironment,
  isActivePairing,
  requireActiveEnvironmentOrNull
} from '../../runtime/client/web-runtime-session'
const RESUBSCRIBE_DELAY_MS = 5_000

export function createWebAgentCliAutoUpdateApi(): { agentCliAutoUpdate: AgentCliAutoUpdateApi } {
  const agentCliAutoUpdate: AgentCliAutoUpdateApi = {
    async getState() {
      const state = await callRuntimeResult<unknown>('agentCliAutoUpdate.getState')
      if (!isAgentCliAutoUpdateState(state)) {
        throw new Error('Invalid agent CLI auto-update state')
      }
      return state
    },
    async evaluate() {
      await callRuntimeResult<void>('agentCliAutoUpdate.evaluate')
    },
    async answerCard({ mode }) {
      const result = await callRuntimeResult<unknown>('agentCliAutoUpdate.answerCard', { mode })
      if (
        !result ||
        typeof result !== 'object' ||
        !('saved' in result) ||
        typeof result.saved !== 'boolean'
      ) {
        throw new Error('Invalid agent CLI auto-update answer')
      }
      return { saved: result.saved }
    },
    onChanged(callback) {
      let active = true
      let timer: ReturnType<typeof setTimeout> | undefined
      let stream: { unsubscribe: () => void } | undefined
      const subscribe = async () => {
        const environment = requireActiveEnvironmentOrNull()
        let ended = false
        const retry = () => {
          if (!active || ended) {
            return
          }
          ended = true
          const previous = stream
          stream = undefined
          previous?.unsubscribe()
          timer = setTimeout(() => void subscribe(), RESUBSCRIBE_DELAY_MS)
        }
        if (!environment) {
          retry()
          return
        }
        try {
          const handle = await getClientForEnvironment(environment).subscribe(
            'agentCliAutoUpdate.subscribe',
            null,
            {
              onResponse(response) {
                if (!active || ended) {
                  return
                }
                if (!isActivePairing(environment)) {
                  retry()
                  return
                }
                if (response.ok && isAgentCliAutoUpdateState(response.result)) {
                  callback(response.result)
                }
              },
              onError: retry,
              onClose: retry
            }
          )
          if (!active || ended) {
            handle.unsubscribe()
          } else {
            stream = handle
          }
        } catch {
          retry()
        }
      }
      void subscribe()
      return () => {
        active = false
        clearTimeout(timer)
        stream?.unsubscribe()
      }
    }
  }
  return { agentCliAutoUpdate }
}
