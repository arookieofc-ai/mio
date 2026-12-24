import * as z from 'zod'
import type { BotOthersWork } from '../../bots/bot-others-work'
import {
  isWorkspaceKey,
  type WorkspaceKey
} from '../../../../src/shared/workspace/identity/workspace-scope'
import type { BotRowLineChat } from '../../../../src/shared/bots/bot-row-line'
import {
  botChangeConcerns,
  readBotChangeScope,
  type BotChangeInterest
} from '../../../../src/shared/bots/bot-change-scope'
import { botOwnChatsRead } from '../../bots/host-bots-operations'
import { readHostMethodReply } from '../../host-screen/sidebar-feed/host-sidebar-feed-operations'
import type { NO_HOST_LIST_INPUT } from '../../host-screen/catalog/host-list-queries'
import { defineHostQuery } from '../../query/host-query'
import { hostConnectionEpoch } from '../../query/host-status-query'

const stringList = z.array(z.string()).catch([])
const workspaceEntry = z.looseObject({
  key: z.custom<WorkspaceKey>((value) => typeof value === 'string' && isWorkspaceKey(value)),
  environmentId: z.string().optional()
})
const othersWorkEntry = z.looseObject({
  chatIds: stringList,
  paneKeys: stringList,
  dispatchIds: stringList,
  workspaces: z.array(workspaceEntry).catch([]),
  automationIds: stringList
})

function readOthersWork(value: unknown): Readonly<Record<string, BotOthersWork>> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  const out: Record<string, BotOthersWork> = {}
  for (const [botId, raw] of Object.entries(value)) {
    const parsed = othersWorkEntry.safeParse(raw)
    if (parsed.success) {
      const { chatIds, paneKeys, dispatchIds, workspaces, automationIds } = parsed.data
      out[botId] = { chatIds, paneKeys, dispatchIds, workspaces, automationIds }
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

// One botsChanged burst reads once, as Home's bot list does.
const HOME_OWN_WORK_REFRESH_FLOOR_MS = 3000
// What can move whose chats and workers are whose.
const OWN_WORK_KINDS: BotChangeInterest = { kinds: ['chats', 'threads', 'bot', 'workers'] }

/** A paired computer's agents' own side chats and other people's work (`bots.chats.own`), which
 *  Home's rows count; absent from an older computer. */
export type HomeBotOwnWork = {
  chats: Readonly<Record<string, readonly BotRowLineChat[]>>
  othersWork?: Readonly<Record<string, BotOthersWork>>
  /** The connection it came over: a failed read keeps it only on that one. */
  epoch: string
}

export const homeBotOwnWorkQuery = defineHostQuery<
  typeof NO_HOST_LIST_INPUT,
  HomeBotOwnWork | null
>({
  family: 'bots.home.ownWork',
  fetch: async (client, _target, _input, previous) => {
    const epoch = hostConnectionEpoch(client)
    try {
      const read = readHostMethodReply(
        await botOwnChatsRead.request(client),
        botOwnChatsRead.interpret
      )
      if (read.kind !== 'answered') {
        return null
      }
      const { chats } = read.value
      const othersWork = readOthersWork(read.value.othersWork)
      return { chats, ...(othersWork ? { othersWork } : {}), epoch }
    } catch (error) {
      // A failed refresh keeps the last answer on the same connection, not a count of every worker.
      if (previous && previous.epoch === epoch) {
        return previous
      }
      throw error
    }
  },
  staleTime: HOME_OWN_WORK_REFRESH_FLOOR_MS,
  gcTime: Infinity,
  refetchOnWindowFocus: true,
  signal: {
    events: ['botsChanged'],
    floorMs: HOME_OWN_WORK_REFRESH_FLOOR_MS,
    matches: (event) =>
      event.type !== 'botsChanged' || botChangeConcerns(readBotChangeScope(event), OWN_WORK_KINDS)
  }
})
