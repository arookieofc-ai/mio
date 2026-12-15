import { acpSteerCommandText } from '../requests/acp-command-text'
import {
  queuedMessageCardSteers,
  type QueuedMessageCard
} from './structured-agent-session-queued-cards'

export type QueuedMessageSendNowAction = 'steer' | 'interrupt' | 'send'

export function hermesDraftInterruptsTurn(text: string, attachmentCount: number): boolean {
  if (attachmentCount > 0) {
    return true
  }
  return (
    text.trim() !== '' &&
    !acpSteerCommandText({
      kind: 'message',
      role: 'user',
      blocks: [{ type: 'text', text }]
    })
  )
}

export function queuedMessageCardSendNowAction(
  card: Pick<QueuedMessageCard, 'hold' | 'command' | 'interruptsTurn'>,
  agentWorking: boolean,
  steerInterrupts: boolean
): QueuedMessageSendNowAction {
  // Commands never reach a running turn; held cards still do, since Send overrides their hold.
  if (!agentWorking || card.command) {
    return 'send'
  }
  if (steerInterrupts || card.interruptsTurn) {
    return 'interrupt'
  }
  return queuedMessageCardSteers(card) ? 'steer' : 'send'
}
