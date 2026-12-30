import { expect, it } from 'vitest'
import { displayedMessages, type MessageIdentity } from './hermes-state-db-messages'

it('keeps the original tool output across repeated compaction copies', () => {
  const identities: MessageIdentity[] = [
    {
      id: 1,
      session_id: 'parent',
      role: 'tool',
      timestamp: 100,
      active: 0,
      compacted: 1,
      display_order: 2,
      message_uid: 'result'
    },
    {
      id: 2,
      session_id: 'parent',
      role: 'tool',
      timestamp: 100,
      active: 0,
      compacted: 1,
      display_order: 3,
      message_uid: 'result'
    },
    {
      id: 3,
      session_id: 'child',
      role: 'tool',
      timestamp: 100,
      active: 1,
      compacted: 0,
      display_order: 4,
      message_uid: 'result'
    }
  ]

  expect(displayedMessages(identities).map(({ id }) => id)).toEqual([1])
})
