import {
  deriveFallbackToolInputPreview,
  deriveToolInputPreview
} from '../../../shared/agent-hook-listener/tool-input-preview'
import { AGENT_STATUS_TOOL_INPUT_MAX_LENGTH } from '../../../shared/agent-status/contracts/agent-status-field-normalization'
import { normalizeChildWorkText } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import type { ToolCallUpdate } from '../generated/acp-protocol.generated'
import type { ProviderTimelineEvent } from '../../native-chat/agent-session-timeline/provider-timeline-event'
import type { AcpSubagents } from './acp-subagents'

export function recordAcpChildToolOperation(
  events: readonly ProviderTimelineEvent[],
  update: ToolCallUpdate,
  childId: string,
  allowOperation: boolean,
  subagents: AcpSubagents,
  at: number
): void {
  const first = events[0]
  const toolBody =
    first &&
    (first.type === 'item.open' || first.type === 'item.update' || first.type === 'item.close') &&
    first.body.kind === 'tool-call'
      ? first.body
      : undefined
  if (
    !allowOperation ||
    !toolBody ||
    (toolBody.state !== 'running' && update.sessionUpdate !== 'tool_call')
  ) {
    return
  }
  const input = normalizeChildWorkText(
    deriveToolInputPreview(toolBody.name, toolBody.input) ??
      deriveFallbackToolInputPreview(toolBody.input),
    AGENT_STATUS_TOOL_INPUT_MAX_LENGTH
  )
  subagents.toolCalled(
    childId,
    update.toolCallId,
    { name: toolBody.name, ...(input ? { input } : {}) },
    at
  )
}
