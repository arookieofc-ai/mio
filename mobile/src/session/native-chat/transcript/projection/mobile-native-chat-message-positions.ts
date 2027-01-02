import { revisedInPlace } from '../../../../../../src/shared/agent-session/view/revised-in-place-lists'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'

const positions = new WeakMap<readonly NativeChatMessage[], ReadonlyMap<string, number>>()

export function mobileNativeChatMessagePositions(
  messages: readonly NativeChatMessage[]
): ReadonlyMap<string, number> {
  const cached = positions.get(messages)
  if (cached) {
    return cached
  }
  const revision = revisedInPlace(messages)
  const previous = revision && positions.get(revision.from)
  if (previous && revision.at.every((index) => messages[index]!.id === revision.from[index]!.id)) {
    positions.set(messages, previous)
    return previous
  }
  const byId = new Map<string, number>()
  for (let index = 0; index < messages.length; index += 1) {
    byId.set(messages[index]!.id, index)
  }
  positions.set(messages, byId)
  return byId
}
