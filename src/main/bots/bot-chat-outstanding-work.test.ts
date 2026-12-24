import { expect, it } from 'vitest'
import { formatMioSessionAddress } from '../../shared/agent-session/identity/mio-session-address'
import { testMioSessionId } from '../../shared/agent-session/identity/mio-session-address-test-fixture'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { botChatHasOutstandingWork } from './bot-chat-outstanding-work'

it('protects the chat that owns unfinished work or unread mail, including an earlier session in its lineage', () => {
  const db = new OrchestrationDb(':memory:')
  const original = testMioSessionId('7b0c4c55-1f7e-4c55-9d43-1b1a8c3c0a01')
  const current = testMioSessionId('7b0c4c55-1f7e-4c55-9d43-1b1a8c3c0a02')
  try {
    const run = db.createRun({
      objective: 'delegate work',
      coordinatorHandle: null,
      coordinatorPaneKey: null,
      coordinatorMioSessionId: original
    })
    expect(botChatHasOutstandingWork(db, [original, current])).toBe(false)
    db.createTask({ runId: run.id, spec: 'work' })
    expect(botChatHasOutstandingWork(db, [current])).toBe(false)
    expect(botChatHasOutstandingWork(db, [original, current])).toBe(true)
    db.insertMessage({
      runId: run.id,
      from: 'term_worker',
      to: formatMioSessionAddress(current),
      subject: 'report',
      type: 'worker_done'
    })
    expect(botChatHasOutstandingWork(db, [current])).toBe(true)
  } finally {
    db.close()
  }
})
