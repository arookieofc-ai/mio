import { createElement } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { BotItemsOwnerList } from '../../../src/shared/rpc-contract/bots-items-params'
import { makeTestBotItem } from '../../../src/shared/bots/bot-item.test-fixture'
import { createFakeRpcClient } from '../mobile-web-shell/test-support/bridge-host-test-fakes'
import { createMioQueryClient } from '../query/mio-query-client'
import { useMobileBotGroupItems, type MobileBotGroupItemsRead } from './use-mobile-bot-group-items'

vi.mock('./connectors/phone-connector-needs', () => ({ usePhoneConnectorNeeds: () => [] }))

const client = createFakeRpcClient()
const bot = {
  id: 'bot-a',
  name: 'Example agent',
  hostId: 'local',
  folder: 'example',
  folderWorkspaceId: 'fixture',
  agent: 'codex',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: null
}
const group = {
  id: 'group',
  name: 'Example group',
  hostId: 'local',
  revision: 1,
  folder: 'fixture',
  folderWorkspaceId: 'fixture',
  createdAt: 1,
  members: [{ botId: 'bot-a', sessionId: 'room' }],
  replyMode: { kind: 'mentions' }
}
const planned = makeTestBotItem(1, { status: 'planned' })

const bots = [bot, { ...bot, id: 'bot-b', name: 'Second' }]
const second = { botId: 'bot-b', sessionId: 'room-b' }
const question = {
  chatId: 'pending',
  title: 'A question',
  origin: 'side',
  live: 'needs-you',
  lastActiveAt: 1,
  unread: false,
  closed: false,
  running: [],
  runningTotal: 0,
  finished: [],
  finishedTotal: 0,
  failedTotal: 0
}

let queryClient = createMioQueryClient()
let current: MobileBotGroupItemsRead
let renderer: ReactTestRenderer
function Harness({ rooms, asks }: { rooms: number; asks: number }) {
  current = useMobileBotGroupItems({
    client,
    visible: true,
    hostKey: 'host',
    groupId: group.id,
    bots,
    reads: { rooms, all: 0, bots: {}, asks: { all: asks, bots: {} } },
    memberIds: { current: [] },
    now: 1
  })
  return current.readers
}

function view(rooms = 0, asks = 0) {
  return createElement(
    QueryClientProvider,
    { client: queryClient },
    createElement(Harness, { rooms, asks })
  )
}

const botId = BotItemsOwnerList.pick({ botId: true })
function request(method: string, id?: string) {
  return client.requests.findLast(
    (entry) =>
      entry.method === method &&
      (id === undefined || botId.safeParse(entry.args[1]).data?.botId === id)
  )!
}

function resolveGroup(members = group.members) {
  request('bots.groups.list').resolve({
    id: '1',
    ok: true,
    result: { groups: [{ ...group, members }] }
  })
}

function resolveMember(id: string, chats: (typeof question)[] = []) {
  request('bots.items.owner.list', id).resolve({
    id: '2',
    ok: true,
    result: { items: [planned], counts: {}, seenEventId: 'e10' }
  })
  request('bots.chatTree', id).resolve({ id: '3', ok: true, result: { chats, workspaceChats: {} } })
}

afterEach(() => {
  act(() => renderer?.unmount())
  queryClient.clear()
  queryClient = createMioQueryClient()
  client.requests.length = 0
})

it('invalidates the group on an ask notice and keeps it stale through a failed read until retry succeeds', async () => {
  await act(async () => {
    renderer = create(view())
  })
  await act(async () => resolveGroup())
  await act(async () => resolveMember('bot-a'))
  expect(current.fresh).toBe(true)

  await act(async () => renderer.update(view(0, 1)))
  expect(current.fresh).toBe(false)
  await act(async () => {
    request('bots.chatTree', 'bot-a').resolve({
      id: '4',
      ok: false,
      error: { code: 'unavailable', message: 'offline' }
    })
  })
  expect(current.failed).toBe(true)
  expect(current.fresh).toBe(false)
  await act(async () => current.retry())
  await act(async () => {
    resolveGroup()
    resolveMember('bot-a', [question])
  })
  expect(current.fresh).toBe(true)
  expect(current.asks.map(({ bot }) => bot.id)).toEqual(['bot-a'])
})

it.each([false, true])(
  'invalidates stale asks when a member rejoins with needsYouOnly=%s',
  async (needsYouOnly) => {
    const both = [...group.members, second]
    await act(async () => {
      renderer = create(view())
    })
    await act(async () => resolveGroup(both))
    await act(async () => {
      resolveMember('bot-a')
      resolveMember('bot-b')
    })
    expect(current.fresh).toBe(true)
    await act(async () => current.setNeedsYouOnly(needsYouOnly))
    await act(async () => renderer.update(view(1)))
    await act(async () => resolveGroup([second]))
    expect(current.members.map(({ id }) => id)).toEqual(['bot-b'])
    expect(current.fresh).toBe(true)

    await act(async () => renderer.update(view(2)))
    await act(async () => resolveGroup(both))
    expect(current.fresh).toBe(false)
    await act(async () => resolveMember('bot-a', [question]))
    expect(current.fresh).toBe(true)
    expect(current.asks.map(({ bot }) => bot.id)).toEqual(['bot-a'])
  }
)
