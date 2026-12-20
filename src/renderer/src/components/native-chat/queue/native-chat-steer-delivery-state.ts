import type { QueuedMessageCard } from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'

/**
 * What the host's own queue props say will happen to a card next. `held` never claims the message
 * reached the agent: only the card leaving the queue with a recorded submission proves that.
 */
export type NativeChatSteerDeliveryState = 'queued' | 'steering' | 'sending' | 'held'

export function nativeChatSteerDeliveryState(card: {
  hold: QueuedMessageCard['hold']
  /** The chat reads Stopping: no card steers into the turn a Stop is ending. */
  steerHeld: boolean
  /** `send` is this card's own Send or Steer on its way to the host. */
  pending: 'send' | 'delete' | 'resume' | 'clear' | 'sendAll' | null
}): NativeChatSteerDeliveryState {
  if (card.pending === 'send') {
    return 'steering'
  }
  if (card.pending === 'sendAll' || card.hold === 'sending') {
    return 'sending'
  }
  // A stop, an open question the host is still answering, or a queue pause holds the card here.
  if (card.steerHeld || card.hold === 'paused' || card.hold === 'queue-paused') {
    return 'held'
  }
  return 'queued'
}
