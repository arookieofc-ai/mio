import type { AgentSessionStatusSummary } from '../../../../../../shared/agent-session/agent-session-wire'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { NativeChatStructuredViewProps } from '../../native-chat-view-types'

export function nativeChatActiveSessionProps(
  input: Omit<NativeChatStructuredViewProps, 'mode'>,
  agent: AgentSessionStatusSummary['agent'] | undefined
): Omit<NativeChatStructuredViewProps, 'mode'> {
  return agent && isTuiAgent(agent) && agent !== input.agent ? { ...input, agent } : input
}
