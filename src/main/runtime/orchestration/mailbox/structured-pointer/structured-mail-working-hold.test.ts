import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from '../../db/orchestration-db'
import '../../db/contract-constants'
import '../../db/messages/mailbox-routing-page'
import '../../db/dispatch-row-writer'
import type { MessageType } from '../../db/orchestration-records'
import { orchestrationMailNotice } from '../../../../../shared/agent-session/journal/agent-session-message-source'
import type { AgentJournalMessageItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import { OrchestrationStructuredMailboxPointerDelivery } from './structured-mailbox-pointer-delivery'

const SESSION = 'session-1'
const MAILBOX = `mio_session_id:${SESSION}`

type Card = { ids: string[]; state: 'waiting' | 'accepted'; body: AgentJournalMessageItem }

class Chat {
  idle = true
  queues = false
  cards = new Map<string, Card>()

  host = {
    send: async (input: {
      operationId: string
      body: AgentJournalMessageItem
      stillOwed: () => boolean
    }) => {
      if (!input.stillOwed()) {
        return { kind: 'obsolete' as const }
      }
      const ids =
        orchestrationMailNotice(input.body.from)?.messages.map(({ messageId }) => messageId) ?? []
      this.cards.set(input.operationId, {
        ids,
        state: this.queues ? 'waiting' : 'accepted',
        body: input.body
      })
      return this.queues
        ? { kind: 'queued' as const }
        : { kind: 'sent' as const, state: 'accepted' as const }
    },
    observe: async (_sessionId: string, operationId: string) =>
      this.cards.get(operationId)?.state === 'waiting'
        ? { kind: 'waiting' as const }
        : { kind: 'accepted' as const },
    observeMail: async (attempt: { operation_id: string }) => ({
      epoch: 'epoch-1',
      state:
        this.cards.get(attempt.operation_id)?.state === 'waiting'
          ? ({ kind: 'waiting' } as const)
          : ({ kind: 'accepted' } as const),
      body: this.cards.get(attempt.operation_id)?.body ?? null,
      withdrawal: 'unknown' as const
    }),
    wakeQueue: () => undefined,
    withdraw: async () => ({ kind: 'withdrawn' as const }),
    waitingCard: async (_sessionId: string, operationId: string) =>
      this.cards.get(operationId)?.state === 'waiting',
    idle: async () => this.idle,
    currentFence: () => 1,
    watchJournal: () => () => undefined
  }

  takeWaiting(): void {
    for (const card of this.cards.values()) {
      if (card.state === 'waiting') {
        card.state = 'accepted'
      }
    }
  }

  handed(): string[][] {
    return [...this.cards.values()].map((card) => card.ids)
  }
}

describe('structured mail: a working chat holds later mail behind its waiting card', () => {
  let db: OrchestrationDb
  let chat: Chat

  beforeEach(() => {
    db = new OrchestrationDb(':memory:')
    chat = new Chat()
  })
  afterEach(() => db.close())

  const lane = (mailbox = MAILBOX) =>
    new OrchestrationStructuredMailboxPointerDelivery({
      getDb: () => db,
      getMessageWaiters: () => undefined,
      resolveStructuredTarget: (handle) =>
        handle === mailbox ? { sessionId: SESSION, dispatchId: null } : null,
      mailboxEnded: () => false,
      unresolvedCustody: () => 'elsewhere',
      getCliCommand: () => 'mio',
      senderSnapshot: () => ({ name: 'peer', agent: null }),
      host: chat.host
    })

  const send = (subject: string, type: MessageType = 'status', body = subject, mailbox = MAILBOX) =>
    db.insertMessage({ from: 'mio_session_id:peer', to: mailbox, subject, body, type }).id

  const drain = async () => {
    for (let turn = 0; turn < 12; turn++) {
      await new Promise<void>((resolve) => setImmediate(resolve))
    }
  }

  const arrive = async (delivery: ReturnType<typeof lane>, id: string, mailbox = MAILBOX) => {
    delivery.deliverForHandle(mailbox)
    await drain()
    return id
  }

  const handOver = async (delivery: ReturnType<typeof lane>) => {
    chat.takeWaiting()
    delivery.onJournalActivity(SESSION)
    await drain()
  }

  it('folds what arrives meanwhile into one card once the waiting card is handed over, losing none', async () => {
    chat.idle = false
    chat.queues = true
    const delivery = lane()
    const first = await arrive(delivery, send('a'))
    const later = [
      await arrive(delivery, send('b')),
      await arrive(delivery, send('c', 'question')),
      await arrive(delivery, send('d'))
    ]
    expect(chat.handed()).toEqual([[first]])
    expect(later.map((id) => db.getMessageById(id)?.delivered_at)).toEqual([null, null, null])
    await handOver(delivery)
    expect(chat.handed()).toEqual([[first], later])
  })

  it('an escalation goes at once past held mail, as its own card', async () => {
    chat.idle = false
    chat.queues = true
    const delivery = lane()
    const first = await arrive(delivery, send('a'))
    const held = [await arrive(delivery, send('b')), await arrive(delivery, send('c'))]
    const escalation = await arrive(delivery, send('blocked', 'escalation'))
    expect(chat.handed()).toEqual([[first], [escalation]])
    expect(held.map((id) => db.getMessageById(id)?.delivered_at)).toEqual([null, null])
    await handOver(delivery)
    expect(chat.handed()).toEqual([[first], [escalation], held])
  })

  it('a backlog too large for one card goes as its oldest fitting prefix, in order, never lost', async () => {
    chat.idle = false
    chat.queues = true
    const delivery = lane()
    const first = await arrive(delivery, send('a'))
    for (let i = 0; i < 51; i++) {
      send(`r${i}`, 'status', 'x'.repeat(7_000))
    }
    await handOver(delivery)
    const afterFirst = chat.handed()
    expect(afterFirst).toHaveLength(2)
    const prefix = afterFirst[1]!
    expect(prefix.length).toBeGreaterThan(1)
    expect(prefix.length).toBeLessThan(51)
    // The rest stays unread, ahead of nothing newer: no message is dropped or reordered.
    const rest = db.getUndeliveredUnreadMessages(MAILBOX).map((message) => message.id)
    expect([...prefix, ...rest].slice(0, 51)).toHaveLength(51)
    expect(new Set([...prefix, ...rest]).size).toBeGreaterThanOrEqual(51)
    await handOver(delivery)
    await handOver(delivery)
    const all = chat.handed().flat()
    expect(all[0]).toBe(first)
    expect(new Set(all.slice(1)).size).toBe(51)
    expect(chat.handed().slice(1).flat()).toEqual([...prefix, ...all.slice(1 + prefix.length)])
  })

  it('a coordinator steering its worker still sends one card per message', async () => {
    chat.idle = false
    chat.queues = true
    const mailbox = 'dispatch:ctx_steering'
    const delivery = lane(mailbox)
    const ids = ['a', 'b', 'c'].map((subject) => send(subject, 'status', subject, mailbox))
    delivery.deliverForHandle(mailbox)
    await drain()
    expect(chat.handed()).toEqual(ids.map((id) => [id]))
  })

  it('an idle chat takes its first batch as one folded card', async () => {
    const delivery = lane()
    const ids = [send('a', 'question'), send('b'), send('c')]
    delivery.deliverForHandle(MAILBOX)
    await drain()
    expect(chat.handed()).toEqual([ids])
  })
})
