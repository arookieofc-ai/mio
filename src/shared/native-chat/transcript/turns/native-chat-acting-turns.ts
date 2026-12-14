import type { NativeChatMessage } from '../../native-chat-types'
import { isQuietBotResult, quietBotResultText } from '../../../bot-quiet-result'
import { nativeChatBotMessageCardOf } from '../../bot-cards/native-chat-bot-card-kind'

// The mio and gh invocations that post where someone else reads them.
const POSTS =
  /(?:\bmio\}?"?\s+(?:slack\s+(?:post|attach)|bot\s+reply|linear\s+(?:comment|create|save-issue))|\bgh\s+(?:pr|issue)\s+(?:comment|review|create))\b/

function toolCommand(input: unknown): string {
  const command =
    typeof input === 'object' && input !== null && 'command' in input ? input.command : input
  return Array.isArray(command) ? command.join(' ') : typeof command === 'string' ? command : ''
}

function rowSays(message: NativeChatMessage): boolean {
  return (
    message.role === 'assistant' &&
    message.blocks.some((block) => block.type === 'text' && quietBotResultText(block.text).trim())
  )
}

function rowActs(message: NativeChatMessage): boolean {
  return (
    rowSays(message) ||
    message.botItemNote?.by === 'bot' ||
    message.agentStart === true ||
    message.automationSaved !== undefined ||
    nativeChatBotMessageCardOf(message) !== null ||
    message.blocks.some(
      (block) =>
        block.type === 'tool-call' &&
        block.state !== 'failed' &&
        POSTS.test(toolCommand(block.input))
    )
  )
}

/** The quiet turns where the bot said something or did something others see: changed an item,
 *  started a worker, saved an automation or posted to a source. Its quiet result there is not
 *  "nothing to report". */
export function nativeChatActingTurnKeys(
  rows: readonly NativeChatMessage[],
  turnKeys: readonly (string | undefined)[]
): ReadonlySet<string> {
  const quiet = new Set<string>()
  rows.forEach((message, index) => {
    const key = turnKeys[index]
    if (
      key !== undefined &&
      message.role === 'assistant' &&
      !quiet.has(key) &&
      message.blocks.some((block) => block.type === 'text' && isQuietBotResult(block.text))
    ) {
      quiet.add(key)
    }
  })
  if (quiet.size === 0) {
    return quiet
  }
  const acting = new Set<string>()
  rows.forEach((message, index) => {
    const key = turnKeys[index]
    if (key !== undefined && quiet.has(key) && !acting.has(key) && rowActs(message)) {
      acting.add(key)
    }
  })
  return acting
}
