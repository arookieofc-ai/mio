import type { BotLinkOpenTarget } from '../../../../../src/shared/bots/bot-link-open-target'
import {
  openStructuredAgentSession,
  structuredSessionOpenFailure,
  type StructuredSessionOpenSource,
  type StructuredSessionOpenResult,
  type StructuredSessionOpenTab,
  type StructuredSessionOpenTarget
} from '../../../../../src/shared/agent-session/view/open-structured-agent-session'
import { isStructuredAgentId } from '../../../../../src/shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import {
  structuredOpenLocation,
  structuredOpenParty,
  structuredOpenReveal,
  structuredOpenTabs
} from './mobile-structured-session-open-rpc'
import { sessionTabActivate } from '../../tabs/mobile-session-tab-write-operations'
import { groupList } from '../../../bots/bot-group-operations'
import {
  groupMemberSessionOfSource,
  groupRoomOfMemberSession,
  type MobileGroupRoomTarget
} from './mobile-group-member-room'
import { isBotGroupMemberSession } from '../../../../../src/shared/bots/bot-group'
import { readWhileBotLinkConnected } from '../../../bots/bot-link-connection-read'
import type { SendRequestOptions } from '../../../transport/rpc/unvalidated-rpc-request-port'
import { chatPaneKey } from '../../../../../src/shared/agent-session/view/chat-pane-address'
import { worktreeIdentityKey } from '../../../../../src/shared/worktree/id'

/** The workspace client already carries executionHost; a single budget includes connect waits. */
export async function openMobileStructuredSession(args: {
  botLinkTarget?: BotLinkOpenTarget
  client: RpcClient
  source: StructuredSessionOpenSource
  current: () => boolean
  signal?: AbortSignal
  inventory?: { worktreeId: string; tabs: readonly StructuredSessionOpenTab[] }
}): Promise<StructuredSessionOpenResult | MobileGroupRoomTarget> {
  const deadline = Date.now() + 15_000
  const generation = args.client.getGeneration?.()
  // A bot link's open stops when the desktop reports its server connection reset, rather than
  // letting advisory inventory failures carry it on to activate or reveal through the next one.
  let relayReset = false
  const current = () =>
    !relayReset &&
    !args.signal?.aborted &&
    args.current() &&
    args.client.getState() === 'connected' &&
    args.client.getGeneration?.() === generation &&
    Date.now() < deadline
  const stage = async <T>(request: (options: SendRequestOptions) => Promise<T>): Promise<T> => {
    if (!current()) {
      throw new Error('Opening no longer belongs to this view')
    }
    const timeoutMs = Math.min(5_000, deadline - Date.now())
    const reply = await readWhileBotLinkConnected(
      args.client,
      (signal) =>
        request({
          signal,
          timeoutMs,
          budgetSpansConnect: true,
          failWhenDisconnected: true,
          beforeSend: () => {
            if (!current() || signal.aborted) {
              throw new Error('Opening cancelled')
            }
          }
        }),
      { signal: args.signal, timeoutMs }
    )
    if (args.botLinkTarget && isRelayResetReply(reply)) {
      relayReset = true
    }
    if (!current()) {
      throw new Error('Opening cancelled')
    }
    return reply
  }
  const openMemberRoom = async (sessionId: string) => {
    try {
      const reply = await stage((options) => groupList.request(args.client, undefined, options))
      return groupRoomOfMemberSession(reply, sessionId)
    } catch (error) {
      return current()
        ? ({ kind: 'failed', failure: structuredSessionOpenFailure(error) } as const)
        : ({ kind: 'superseded' } as const)
    }
  }
  const namedMember = groupMemberSessionOfSource(args.source)
  if (namedMember) {
    return openMemberRoom(namedMember)
  }
  const agent = args.source.kind === 'sender' ? args.source.fallback?.agent : args.source.agent
  if (agent && !isStructuredAgentId(agent)) {
    return {
      kind: 'failed',
      failure: { reason: 'unsupported', beforeEffects: true }
    } as const
  }
  const located: { member?: string } = {}
  const inventoryWorktreeId = args.inventory?.worktreeId
  const inventoryKey = inventoryWorktreeId ? worktreeIdentityKey(inventoryWorktreeId) : null
  const canonicalWorktreeId = (worktreeId: string): string =>
    inventoryWorktreeId && inventoryKey === worktreeIdentityKey(worktreeId)
      ? inventoryWorktreeId
      : worktreeId
  const tabs = new Map<string, readonly StructuredSessionOpenTab[]>(
    args.inventory && inventoryKey ? [[inventoryKey, args.inventory.tabs]] : []
  )
  const party = async (
    operation: typeof structuredOpenLocation | typeof structuredOpenParty,
    address: string,
    messageIds: readonly string[]
  ) => {
    const reply = await stage((options) =>
      operation.request(
        args.client,
        { address, ...(messageIds.length ? { messageIds: [...messageIds] } : {}) },
        options
      )
    )
    if (!reply.ok) {
      return structuredSessionOpenFailure(reply.error)
    }
    const found = operation.interpret(reply)
    if (
      args.botLinkTarget &&
      (found.location?.kind !== 'chat' ||
        found.location.sessionId !== args.botLinkTarget.sessionId ||
        found.location.worktreeId !== args.botLinkTarget.worktreeId)
    ) {
      return { reason: 'gone', beforeEffects: true } as const
    }
    if (found.location?.kind === 'chat' && isBotGroupMemberSession(found.location.sessionId)) {
      located.member = found.location.sessionId
      // Stops the open before any tab lookup or reveal; the room replaces this result below.
      return { reason: 'unknown', beforeEffects: true } as const
    }
    if (found.location?.kind === 'chat') {
      const worktreeId = canonicalWorktreeId(found.location.worktreeId)
      if (worktreeId !== found.location.worktreeId) {
        return { ...found, location: { ...found.location, worktreeId } }
      }
    }
    return found
  }
  const opened = await openStructuredAgentSession(args.source, {
    current,
    locate: (address, messageIds) => party(structuredOpenLocation, address, messageIds),
    open: (address, messageIds) => party(structuredOpenParty, address, messageIds),
    tabs: (target) => tabs.get(worktreeIdentityKey(target.worktreeId)) ?? [],
    refresh: async (target) => {
      const worktreeId = canonicalWorktreeId(target.worktreeId)
      const reply = await stage((options) =>
        structuredOpenTabs.request(args.client, { worktree: `id:${worktreeId}` }, options)
      )
      if (!reply.ok) {
        throw Object.assign(new Error('Inventory refused'), reply.error)
      }
      const rows = structuredOpenTabs
        .interpret(reply)
        .tabs.flatMap((tab) =>
          tab.type === 'agent-session' && tab.sessionId
            ? [{ id: tab.id, sessionId: tab.sessionId, agent: tab.agent }]
            : []
        )
      tabs.set(worktreeIdentityKey(worktreeId), rows)
    },
    activate: async (tab, target) => {
      if (!isStructuredAgentId(tab.agent)) {
        throw Object.assign(new Error('Chat cannot render'), {
          code: 'structured_agent_session_unsupported'
        })
      }
      const worktreeId = canonicalWorktreeId(target.worktreeId)
      const reply = await stage((options) =>
        sessionTabActivate.request(
          args.client,
          {
            worktree: `id:${worktreeId}`,
            tabId: tab.id,
            navigation: 'caller',
            notifyClients: false,
            intent: 'user',
            ...(args.botLinkTarget ? { botLinkTarget: args.botLinkTarget } : {})
          },
          options
        )
      )
      if (!reply.ok) {
        throw Object.assign(new Error('Activation refused'), reply.error)
      }
      return true
    },
    reveal: async (target) => {
      if (target.agent && !isStructuredAgentId(target.agent)) {
        return { reason: 'unsupported', beforeEffects: true }
      }
      const reply = await stage((options) =>
        structuredOpenReveal.request(
          args.client,
          {
            sessionId: target.sessionId,
            navigation: 'caller',
            ...(args.botLinkTarget ? { botLinkTarget: args.botLinkTarget } : {})
          },
          options
        )
      )
      if (!reply.ok) {
        return structuredSessionOpenFailure(reply.error)
      }
      const result = structuredOpenReveal.interpret(reply)
      return result.ok
        ? {
            sessionId: result.sessionId,
            worktreeId: canonicalWorktreeId(result.workspaceId),
            agent: result.agent
          }
        : structuredSessionOpenFailure(result.refusal)
    }
  })
  if (located.member) {
    return openMemberRoom(located.member)
  }
  if (opened.kind === 'opened') {
    const worktreeId = canonicalWorktreeId(opened.target.worktreeId)
    if (worktreeId !== opened.target.worktreeId) {
      return { ...opened, target: { ...opened.target, worktreeId } }
    }
  }
  return opened
}

function isRelayResetReply(reply: unknown): boolean {
  return (
    typeof reply === 'object' &&
    reply !== null &&
    'ok' in reply &&
    reply.ok === false &&
    'error' in reply &&
    typeof reply.error === 'object' &&
    reply.error !== null &&
    'code' in reply.error &&
    reply.error.code === 'remote_runtime_unavailable'
  )
}

export function mobileStructuredSessionHref(
  hostId: string,
  target: StructuredSessionOpenTarget
): string {
  const paneKey = chatPaneKey(target.sessionId)
  return `/h/${encodeURIComponent(hostId)}/session/${encodeURIComponent(target.worktreeId)}?paneKey=${encodeURIComponent(paneKey)}`
}
