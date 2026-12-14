import type { NativeChatMessage } from '../../native-chat-types'

/** The turns an automation's row opens: a run, or one no chat took. */
export function nativeChatAutomationTurnKeys(
  rows: readonly NativeChatMessage[],
  turnKeys: readonly (string | undefined)[]
): ReadonlySet<string> {
  const turns = new Set<string>()
  rows.forEach((message, index) => {
    const key = turnKeys[index]
    if (key !== undefined && (message.automationRun || message.automationRunNotStarted)) {
      turns.add(key)
    }
  })
  return turns
}
