import type {
  AgentCliAutoUpdateAnswerMode,
  AgentCliAutoUpdateApi,
  AgentCliAutoUpdateState
} from '../../../../shared/desktop-api/api/preferences/agent-cli-auto-update-api'

export type { AgentCliAutoUpdateState }
export type AgentCliAutoUpdateMode = AgentCliAutoUpdateAnswerMode
export type AgentCliAutoUpdateBridge = AgentCliAutoUpdateApi

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isAgentCliAutoUpdateState(value: unknown): value is AgentCliAutoUpdateState {
  if (
    !isRecord(value) ||
    value.agent !== 'claude' ||
    typeof value.showCard !== 'boolean' ||
    typeof value.status !== 'string'
  ) {
    return false
  }
  switch (value.status) {
    case 'idle':
      return true
    case 'running':
    case 'succeeded':
      return typeof value.targetVersion === 'string'
    case 'failed':
      return typeof value.targetVersion === 'string' && typeof value.detail === 'string'
    default:
      return false
  }
}

function isAgentCliAutoUpdateBridge(value: unknown): value is AgentCliAutoUpdateBridge {
  return (
    isRecord(value) &&
    typeof value.getState === 'function' &&
    typeof value.evaluate === 'function' &&
    typeof value.answerCard === 'function' &&
    typeof value.onChanged === 'function'
  )
}

/** The host owns eligibility, policy and idleness; this bridge only exposes its state and answers. */
export function getAgentCliAutoUpdateBridge(): AgentCliAutoUpdateBridge | null {
  const bridge = window.api?.agentCliAutoUpdate
  return isAgentCliAutoUpdateBridge(bridge) ? bridge : null
}
