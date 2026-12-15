import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from '../../db/orchestration-db'
import '../../db/contract-constants'
import '../../db/messages/mailbox-routing-page'
import '../../db/dispatch-row-writer'
import { structuredMailSource } from './structured-mail-source'
import {
  isConversationReport,
  openerAnswerDeliveryId
} from '../../../../external-conversations/external-conversation-turn-opener'
import type { DispatchStatus } from '../../db/orchestration-records'

describe('structured mail conversation routing', () => {
  let db: OrchestrationDb
  afterEach(() => db?.close())

  function deliveredAfter(status: DispatchStatus, turnSource?: 'connector') {
    db = new OrchestrationDb(':memory:')
    const run = db.createRun({
      objective: 'thread work',
      coordinatorHandle: 'term_coordinator',
      coordinatorPaneKey: null
    })
    const task = db.createTask({ runId: run.id, spec: 'work' })
    const dispatch = db.createDispatchContext({
      taskId: task.id,
      assigneeHandle: 'term_worker',
      creator: {
        kind: 'terminal',
        handle: 'term_coordinator',
        ...(turnSource ? { turnSource } : {})
      },
      maxDepth: Number.MAX_SAFE_INTEGER
    })
    const message = db.insertMessage({
      runId: run.id,
      from: 'term_worker',
      to: `run:${run.id}`,
      subject: 'Usage limit',
      type: 'escalation',
      senderDispatchId: dispatch.id
    })
    // Delivery can be held past settlement, so the Dispatch's state at delivery is arbitrary.
    db.db.prepare('UPDATE dispatch_contexts SET status = ? WHERE id = ?').run(status, dispatch.id)
    const from = structuredMailSource({
      db,
      mailboxHandle: `run:${run.id}`,
      dispatchId: null,
      batch: [message],
      senderSnapshot: () => ({ name: 'worker', agent: null })
    })
    return isConversationReport({ kind: 'message', role: 'user', blocks: [], from })
  }

  const statuses: DispatchStatus[] = [
    'pending',
    'dispatched',
    'completed',
    'failed',
    'circuit_broken'
  ]

  it.each(statuses)(
    'routes mail from a connector-started Dispatch to its thread when %s',
    (status) => {
      expect(deliveredAfter(status, 'connector')).toBe(true)
    }
  )

  it('keeps mail from an Mio-started Dispatch in Mio', () => {
    expect(deliveredAfter('failed')).toBe(false)
  })
})

it("sends the owner's answer to an item question a thread asked back to that thread, and only Mio's item mail", () => {
  const db = new OrchestrationDb(':memory:')
  const asker = 'mio_session_id:11111111-1111-4111-8111-111111111111'
  const other = 'mio_session_id:22222222-2222-4222-8222-222222222222'
  try {
    const answersThere = (
      from: string,
      askedInConversation: string | undefined,
      sessionId = asker
    ) => {
      const message = db.insertMessage({
        from,
        ...(from === 'mio:items' ? { mioAuthored: 'item-mail' as const } : {}),
        to: sessionId,
        subject: 'Item #4 answered',
        type: 'status',
        payload: JSON.stringify({
          botItems: [],
          ...(askedInConversation ? { askedInConversation } : {})
        })
      })
      const source = structuredMailSource({
        db,
        mailboxHandle: sessionId,
        dispatchId: null,
        batch: [message],
        senderSnapshot: () => ({ name: 'Items', agent: null }),
        sessionId
      })
      return isConversationReport({ kind: 'message', role: 'user', blocks: [], from: source })
    }

    expect(answersThere('mio:items', asker)).toBe(true)
    // Another chat reading it, item mail no thread asked, and anyone else's payload stay in Mio.
    expect(answersThere('mio:items', asker, other)).toBe(false)
    expect(answersThere('mio:items', undefined)).toBe(false)
    expect(answersThere(other, asker)).toBe(false)
  } finally {
    db.close()
  }
})

describe('structured mail answerDeliveryId coalescing', () => {
  let db: OrchestrationDb | null = null
  afterEach(() => {
    db?.close()
    db = null
  })

  function batchFor(deliveryIds: readonly (string | undefined)[], sameWorker = false) {
    db?.close()
    db = new OrchestrationDb(':memory:')
    const current = db
    const run = current.createRun({
      objective: 'thread work',
      coordinatorHandle: 'term_coordinator',
      coordinatorPaneKey: null
    })
    const messages = deliveryIds.map((answerDeliveryId, index) => {
      const task = current.createTask({ runId: run.id, spec: `work-${index}` })
      const handle = sameWorker ? 'term_worker_shared' : `term_worker_${index}`
      const dispatch = current.createDispatchContext({
        taskId: task.id,
        assigneeHandle: handle,
        creator: {
          kind: 'terminal',
          handle: 'term_coordinator',
          turnSource: 'connector',
          ...(answerDeliveryId ? { answerDeliveryId } : {})
        },
        maxDepth: Number.MAX_SAFE_INTEGER
      })
      const message = current.insertMessage({
        runId: run.id,
        from: handle,
        to: `run:${run.id}`,
        subject: `Done ${index}`,
        type: 'worker_done',
        payload: JSON.stringify({ taskId: task.id, dispatchId: dispatch.id, outcome: 'succeeded' }),
        senderDispatchId: dispatch.id
      })
      current.db
        .prepare(`UPDATE dispatch_contexts SET status = 'completed' WHERE id = ?`)
        .run(dispatch.id)
      return message
    })
    const source = (batch: readonly (typeof messages)[number][]) =>
      structuredMailSource({
        db: current,
        mailboxHandle: `run:${run.id}`,
        dispatchId: null,
        batch,
        senderSnapshot: (sender) => ({ name: sender.address, agent: null })
      })
    return {
      messages,
      source,
      from: source(messages)
    }
  }

  const conversation = { source: 'slack', externalId: 'T1:C1:1712.1:UBOT' }

  it('carries answerDeliveryId when every coalesced worker finished the same delivery', () => {
    const result = batchFor(['d-same', 'd-same'])
    expect(
      openerAnswerDeliveryId(
        { kind: 'message', role: 'user', blocks: [], from: result.from },
        conversation
      )
    ).toBe('d-same')
    expect(result.from.senders.map((sender) => sender.answerDeliveryId)).toEqual([
      'd-same',
      'd-same'
    ])
    for (const message of result.messages) {
      expect(result.source([message]).senders[0]?.answerDeliveryId).toBe('d-same')
    }
  })

  it('fails closed when coalesced workers came from different deliveries (different or same handle)', () => {
    for (const sameWorker of [false, true]) {
      const result = batchFor(['d-teammate', 'd-owner'], sameWorker)
      expect(
        openerAnswerDeliveryId(
          { kind: 'message', role: 'user', blocks: [], from: result.from },
          conversation
        )
      ).toBeUndefined()
      expect(result.source([result.messages[0]!]).senders[0]?.answerDeliveryId).toBe('d-teammate')
      expect(result.source([result.messages[1]!]).senders[0]?.answerDeliveryId).toBe('d-owner')
    }
  })

  it('fails closed when any coalesced worker has no delivery id', () => {
    const result = batchFor(['d-teammate', undefined], true)
    expect(
      openerAnswerDeliveryId(
        { kind: 'message', role: 'user', blocks: [], from: result.from },
        conversation
      )
    ).toBeUndefined()
    expect(result.source([result.messages[0]!]).senders[0]?.answerDeliveryId).toBe('d-teammate')
    expect(result.source([result.messages[1]!]).senders[0]?.answerDeliveryId).toBeUndefined()
  })
})
