import { expect, it } from 'vitest'
import type { AgentSessionQueuedMessage } from '../requests/agent-session-queued-message-wire'
import {
  headSendableQueuedMessageCard,
  projectQueuedMessageCards
} from './structured-agent-session-queued-cards'
import { queuedMessageCardSendNowAction } from './queued-message-send-now-action'

it('keeps a non-interrupting Hermes steer from cancelling the turn or skipping an image ahead of it', () => {
  const text: AgentSessionQueuedMessage = {
    messageId: 'text',
    position: 2,
    state: 'waiting',
    body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'One more thing' }] }
  }
  const image: AgentSessionQueuedMessage = {
    ...text,
    messageId: 'image',
    position: 1,
    body: { ...text.body, blocks: [{ type: 'image-ref', path: 'screenshot.png' }] }
  }
  const cards = projectQueuedMessageCards([text, image], [], {
    agentWorking: true,
    chatAgent: 'hermes'
  })
  expect(headSendableQueuedMessageCard(cards, true, false)).toBeNull()
  expect(headSendableQueuedMessageCard(cards, true, true)?.messageId).toBe('image')
  expect(headSendableQueuedMessageCard(cards, false)?.messageId).toBe('image')
  expect(cards.map((card) => queuedMessageCardSendNowAction(card, true, false))).toEqual([
    'interrupt',
    'steer'
  ])
})
