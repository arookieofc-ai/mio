import { createRevisionBase } from '../../../../../../shared/agent-session/view/revised-in-place-lists'
import { projectionBesideStreamedText } from '../../../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { isCommandToolName } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import { sameNativeChatRowPlacement } from '../../../../../../shared/native-chat/transcript/native-chat-transcript-projection'

export function onlyRunningCommandOutputChanged(
  before: NativeChatMessage,
  current: NativeChatMessage
): boolean {
  if (
    before.role !== 'assistant' ||
    before.timestamp !== current.timestamp ||
    before.blocks.length !== current.blocks.length ||
    !sameNativeChatRowPlacement(before, current)
  ) {
    return false
  }
  let revised = false
  for (let index = 0; index < before.blocks.length; index++) {
    const call = before.blocks[index]!
    const next = current.blocks[index]!
    if (call.type !== 'tool-call') {
      if (call !== next || call.type === 'tool-result') {
        return false
      }
      continue
    }
    index++
    const result = before.blocks[index]
    const update = current.blocks[index]
    if (result?.type !== 'tool-result' || result.callId !== call.callId) {
      return false
    }
    if (call === next && result === update) {
      continue
    }
    if (
      call.state !== 'running' ||
      !isCommandToolName(call.name) ||
      update?.type !== 'tool-result' ||
      JSON.stringify(call) !== JSON.stringify(next)
    ) {
      return false
    }
    const { output: _before, ...priorResult } = result
    const { output: _after, ...nextResult } = update
    if (JSON.stringify(priorResult) !== JSON.stringify(nextResult)) {
      return false
    }
    revised = true
  }
  return revised
}

const besideCommandOutput = createRevisionBase(onlyRunningCommandOutputChanged)

export function messagesBesideStreamedTextAndCommands(
  messages: readonly NativeChatMessage[]
): readonly NativeChatMessage[] {
  return besideCommandOutput(projectionBesideStreamedText(messages))
}
