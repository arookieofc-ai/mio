import { useLayoutEffect } from 'react'
import { doesBotNoticeAffectPurposes } from '../../../src/shared/bots/bot-change-scope'
import { createPairedHostReadLimiter } from '../../../src/shared/bots/paired-host-read-limiter'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../src/shared/execution-host/execution-host'
import { defineHostQuery, type HostQueryRead, useHostQuery } from '../query/host-query'
import type { HostQueryParams, HostQueryTarget } from '../query/host-query-key'
import { ReadCrossedReconnectError } from '../query/host-query-errors'
import { hostConnectionEpoch } from '../query/host-status-query'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { botClientId } from './host-bots-read'
import { BOT_PURPOSES_FAMILY } from './host-bot-store'
import { botRoster } from './bot-group-operations'

const NO_PURPOSES: ReadonlyMap<string, string> = new Map()
const activePurposes = new Map<string, number>()
const obsKey = (hostId: string, exec: string, id: number) => `${hostId}\0${exec}\0${id}`
function trackPurposeReader(key: string) {
  activePurposes.set(key, (activePurposes.get(key) ?? 0) + 1)
  return () => {
    const remaining = (activePurposes.get(key) ?? 1) - 1
    if (remaining > 0) {
      activePurposes.set(key, remaining)
    } else {
      activePurposes.delete(key)
    }
  }
}
export const mobileMentionReadLimiter = createPairedHostReadLimiter()

export async function readHostBotPurposesRaw(
  client: RpcClient
): Promise<ReadonlyMap<string, string>> {
  const epoch = hostConnectionEpoch(client)
  const outcome = await botRoster.request(client, { withoutChats: true })
  if (epoch !== hostConnectionEpoch(client)) {
    throw new ReadCrossedReconnectError()
  }
  const { bots } = botRoster.interpret(outcome)
  return new Map(bots.flatMap((bot) => (bot.specialty ? [[bot.id, bot.specialty]] : [])))
}

export async function readHostBotPurposes(
  client: RpcClient,
  target?: HostQueryTarget,
  input?: HostQueryParams,
  _previous?: ReadonlyMap<string, string>,
  read?: HostQueryRead
): Promise<ReadonlyMap<string, string>> {
  const clientId = input?.clientId
  const key =
    read && !read.live && target && typeof clientId === 'number'
      ? obsKey(read.hostId, target.exec, clientId)
      : null
  const options = {
    priority: true,
    wanted: key ? () => (activePurposes.get(key) ?? 0) > 0 : undefined
  }
  const result = await mobileMentionReadLimiter.run(() => readHostBotPurposesRaw(client), options)
  if (!result) {
    throw new Error('Cancelled')
  }
  return result
}

export const botPurposesQuery = defineHostQuery({
  family: BOT_PURPOSES_FAMILY,
  fetch: readHostBotPurposes,
  staleTime: 60_000,
  retry: (failureCount, error) => failureCount < 1 && error instanceof ReadCrossedReconnectError,
  signal: {
    events: ['botsChanged', 'relayHostsChanged'],
    floorMs: 3000,
    matches: (event, target, key, source) => {
      if (event.type === 'relayHostsChanged') {
        return target.exec !== LOCAL_EXECUTION_HOST_ID
      }
      if (source && key && key[4].clientId !== botClientId(source)) {
        return false
      }
      return event.type === 'botsChanged' && doesBotNoticeAffectPurposes(event)
    }
  }
})

/** What each bot is for (by bot id), from its SOUL.md; empty until the host answers. */
export function useBotPurposes(
  client: RpcClient | null,
  pairedHostId?: string,
  exec: ExecutionHostId = LOCAL_EXECUTION_HOST_ID,
  active = true
): ReadonlyMap<string, string> {
  const enabled = active && client !== null && !!pairedHostId
  const key = enabled ? obsKey(pairedHostId, exec, botClientId(client)) : null
  useLayoutEffect(() => (key ? trackPurposeReader(key) : undefined), [key])
  const query = useHostQuery(
    botPurposesQuery,
    { hostId: pairedHostId ?? '', client },
    { exec },
    { clientId: client ? botClientId(client) : null },
    { enabled, subscribed: enabled }
  )
  return query.data ?? NO_PURPOSES
}
