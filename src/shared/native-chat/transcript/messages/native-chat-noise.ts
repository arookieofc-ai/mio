import { isKnownHarnessInjectedUserTurnText } from '../../../agent-session/journal/harness-injected-user-turns'
import { isTextBlock, type NativeChatMessage } from '../../native-chat-types'
import { isNativeChatMioCard } from '../../native-chat-mio-card'
import { isNativeChatProviderTurnStart } from '../turns/native-chat-provider-turn-start'

function messageText(message: NativeChatMessage): string {
  if (message.blocks.length === 1) {
    const block = message.blocks[0]!
    return isTextBlock(block) ? block.text.trim() : ''
  }
  return message.blocks
    .filter(isTextBlock)
    .map((block) => block.text)
    .join('')
    .trim()
}

/** Harness-injected user/system turns are transport machinery, not conversation. */
export function isNoiseMessage(message: NativeChatMessage): boolean {
  if (message.role !== 'user' && message.role !== 'system') {
    return false
  }
  if (isNativeChatMioCard(message) || isNativeChatProviderTurnStart(message)) {
    return false
  }
  if (message.blocks.some((block) => block.type === 'tool-call' || block.type === 'tool-result')) {
    return false
  }
  return isKnownHarnessInjectedUserTurnText(messageText(message))
}

export function stripNoiseMessages(messages: readonly NativeChatMessage[]): NativeChatMessage[] {
  if (messages.length === 1) {
    const row = messages[0]!
    return isNoiseMessage(row) ? [] : [row]
  }
  return messages.filter((message) => !isNoiseMessage(message))
}
