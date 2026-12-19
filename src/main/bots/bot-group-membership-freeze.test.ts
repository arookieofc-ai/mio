import { afterEach, expect, it, vi } from 'vitest'
import { agentSessionFailureFact } from '../../shared/agent-session/failures/agent-session-failure'
import type {
  AgentJournalItemBody,
  AgentJournalRenderItem,
  AgentJournalSnapshot,
  AgentJournalSubmission
} from '../../shared/agent-session/journal/agent-session-journal-types'
import { DISPATCH_REJECTED_CANCELLED } from '../../shared/agent-session/requests/structured-agent-session-dispatch-rejection'
import { indexBotGroupJournal, type BotGroup } from '../../shared/bots/bot-group'
import type { JournalOperationWindowAnchors } from '../native-chat/agent-session-journal/journal-domain-operation-window'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { removeBotFromGroups } from './bot-group-membership'
import type { BotGroupRuntime } from './bot-group-runtime'
import { BotGroupStore } from './bot-group-store'
import { reserveGroupTurns } from './bot-group-turn-reservation'
import { journalSubmission } from './bot-journal-submission.test-fixture'
import { makeTestBot } from './bot.test-fixture'

const journal = vi.hoisted(() => vi.fn())
vi.mock('./bot-chat-session', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  requireStructuredHost: async () => ({
    journalReads: async () => ({ operationWindow: journal })
  })
}))
vi.mock('./bot-mail-chat', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  closeMemberChat: async () => {}
}))

const SCOUT = 'bot-group-member-scout'
const BOB = 'bot-group-member-bob'
const MEMBER = { avatar: null, agent: 'claude' } as const
const TURN_COUNT = 40
const TURNS_PER_REPLY = 8

const databases: OrchestrationDb[] = []
afterEach(() => {
  journal.mockReset()
  for (const database of databases.splice(0)) {
    database.close()
  }
})

const item = (
  id: string,
  body: AgentJournalItemBody,
  turnItemId?: string
): AgentJournalRenderItem => ({
  itemId: id,
  revision: 1,
  sequence: 1,
  observedAt: 0,
  ...(turnItemId ? { turnScope: { kind: 'turn' as const, turnItemId } } : {}),
  body
})

const groupTurnSnapshot = (
  operationId: string,
  ...bodies: AgentJournalItemBody[]
): Pick<AgentJournalSnapshot, 'items' | 'submissions'> => ({
  items: [
    item(`user-${operationId}`, {
      kind: 'message',
      role: 'user',
      blocks: [{ type: 'text', text: 'Check the item' }]
    }),
    item(`turn-${operationId}`, {
      kind: 'turn',
      state: 'completed',
      outcome: 'success',
      turnId: `turn-${operationId}`
    }),
    ...bodies.map((body, index) =>
      item(`item-${operationId}-${index}`, body, `turn-${operationId}`)
    )
  ],
  submissions: [
    journalSubmission({
      clientMessageId: operationId,
      providerItemId: `user-${operationId}`
    })
  ]
})

const say = (text: string): AgentJournalItemBody => ({
  kind: 'message',
  role: 'assistant',
  blocks: [{ type: 'text', text }]
})

function setupRoom(): BotGroupRuntime {
  const orchestration = new OrchestrationDb(':memory:')
  databases.push(orchestration)
  const store = new BotGroupStore(orchestration.db)
  const group: BotGroup = {
    id: 'room-1',
    name: 'Crew',
    hostId: 'local',
    revision: 1,
    folder: 'group-crew',
    folderWorkspaceId: 'home-1',
    createdAt: 1,
    members: [
      { botId: 'bot-0', sessionId: SCOUT },
      { botId: 'bot-1', sessionId: BOB }
    ],
    replyMode: { kind: 'bot', botId: 'bot-0' }
  }
  store.put(group)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: retireMembers reads only store, queues, runtime and changed.
  return {
    store,
    queues: new Map(),
    runtime: {},
    changed: () => {}
  } as unknown as BotGroupRuntime
}

it('carries missed room posts until the latest attempt reaches the member', async () => {
  const groups = setupRoom()
  const bot = makeTestBot({ ...MEMBER, id: 'bot-0', name: 'Scout' })
  const turn = { ...MEMBER, botId: bot.id, botName: bot.name, sessionId: SCOUT }
  for (const [id, text, turns] of [
    ['asked', '@Scout plan it', [{ ...turn, operationId: 'asked', reply: 'Planned' }]],
    ['note', 'Ship on Friday', []],
    ['dropped', '@Scout ready?', [{ ...turn, operationId: 'dropped' }]]
  ] as const) {
    groups.store.append({
      id,
      groupId: 'room-1',
      author: { kind: 'owner' },
      text,
      createdAt: 1,
      turns: [...turns]
    })
  }
  const refused = {
    dispatchState: 'rejected',
    reason: DISPATCH_REJECTED_CANCELLED,
    rejection: agentSessionFailureFact('cancelled', { neverReachedAgent: true }),
    answeredInTurn: null
  } satisfies Partial<AgentJournalSubmission>
  const contextAfter = async (...submissions: AgentJournalSubmission[]) => {
    journal.mockResolvedValueOnce({ snapshot: { items: [], submissions } })
    const { contexts } = await reserveGroupTurns(
      groups,
      groups.store.get('room-1'),
      undefined,
      [bot],
      [bot.id],
      () => 'next'
    )
    return JSON.parse(contexts.get('next') ?? '')
  }
  expect(await contextAfter(journalSubmission({ clientMessageId: 'dropped', ...refused }))).toEqual(
    [
      { author: { kind: 'owner' }, text: 'Ship on Friday' },
      { author: { kind: 'owner' }, text: '@Scout ready?' }
    ]
  )
  expect(
    await contextAfter(
      journalSubmission({ clientMessageId: 'attempt-1', queuedMessageId: 'dropped', ...refused }),
      journalSubmission({ clientMessageId: 'attempt-2', queuedMessageId: 'dropped' })
    )
  ).toEqual([])
})

it('removes a member whose room turns together pass one journal reply', async () => {
  const groups = setupRoom()
  const operationIds = Array.from({ length: TURN_COUNT }, (_, index) => `post-${index}`)
  for (const id of operationIds) {
    groups.store.append({
      id,
      groupId: 'room-1',
      author: { kind: 'owner' },
      text: 'Check the item',
      createdAt: 0,
      turns: [
        { ...MEMBER, botId: 'bot-0', botName: 'Scout', sessionId: SCOUT, operationId: id },
        { ...MEMBER, botId: 'bot-1', botName: 'Bob', sessionId: BOB, operationId: `${id}-bob` }
      ]
    })
  }
  const snapshot = (id: string) => groupTurnSnapshot(id, say(`Done with ${id}`))
  journal.mockImplementation(async (anchors: JournalOperationWindowAnchors) => {
    const anchored = (anchors.operationIds ?? []).map((id) => operationIds.indexOf(id))
    const first = Math.min(...anchored)
    // Without its turns' end, a window runs on to the chat's head.
    const last = anchors.throughAnchoredTurns ? Math.max(...anchored) : TURN_COUNT - 1
    if (last - first + 1 > TURNS_PER_REPLY) {
      throw new Error('journal operation window (81988846 bytes after cutting) exceeds 67108864')
    }
    const held = operationIds.slice(first, last + 1).map(snapshot)
    return {
      snapshot: {
        items: held.flatMap((turn) => turn.items),
        submissions: held.flatMap((turn) => turn.submissions)
      }
    }
  })

  await removeBotFromGroups(groups, 'bot-0')

  const group = groups.store.get('room-1')
  expect(group).toMatchObject({ revision: 2, members: [{ botId: 'bot-1', sessionId: BOB }] })
  expect(group.formerSessionIds).toEqual([SCOUT])
  expect(journal).toHaveBeenCalledTimes(TURN_COUNT)
  for (const [anchors] of journal.mock.calls) {
    expect(anchors).toMatchObject({
      throughAnchoredTurns: true,
      anchorsOnly: true,
      withoutToolOutput: true
    })
  }
  for (const id of operationIds) {
    const [scout, bob] = groups.store.message(id)?.turns ?? []
    const expected = indexBotGroupJournal(snapshot(id))(id)
    expect(expected.length).toBeGreaterThan(0)
    expect(scout).toMatchObject({
      revoked: true,
      frozenItems: expected
    })
    expect(bob?.revoked).toBeUndefined()
    expect(bob?.frozenItems).toBeUndefined()
  }
})
