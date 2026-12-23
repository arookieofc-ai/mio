import { isMioSessionId } from '../../shared/agent-session/identity/mio-session-address'
import type { Bot } from '../../shared/bot-types'
import { isBotGroupMemberSession } from '../../shared/bots/bot-group'
import { botOfHomeWorkspace } from '../../shared/bots/bot-homes'
import type { BotChatCloseOutcome } from '../../shared/bots/bot-chat-row'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { closeStructuredAgentSessionChild } from '../runtime/agent-session/lifecycle/structured-agent-session-close'
import type { MioRuntimeService } from '../runtime/mio-runtime'
import { canonicalMioSessionId } from '../runtime/orchestration/addressing/session-lineage/canonical-mio-session-id'
import {
  readAgentSessionRecordStore,
  resolveLineageRunningSession
} from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { resolveStructuredWorkerIdentityForSession } from '../runtime/orchestration/terminal-authority/structured-sessions/structured-worker-authority'
import { sessionTabPlaceCheck } from '../runtime/orchestration/mailbox/routing/structured-session-mail-address'
import { isBotBackgroundRun } from './bot-background-run-records'
import { BOT_ITEM_OPEN_STATUSES } from '../../shared/bots/bot-items'
import { isQueuedAgentJournalSubmission } from '../../shared/agent-session/requests/agent-session-queued-submission'
import { journalSqlReads } from '../native-chat/agent-session-journal/journal-sql-reads'
import { botChatHasOutstandingWork } from './bot-chat-outstanding-work'

const WORKING = 'It is working, has a message waiting, or waits for an answer.'
const UNKNOWN = 'Mio cannot tell yet whether it is working. Try again.'
const CHANGED = 'It changed while it was being closed. Try again.'

/** Closes `chatId`, or leaves it open and says why. `askingChatId` is the chat the request came from. */
export async function closeBotChatOnRequest(
  runtime: MioRuntimeService,
  bot: Bot,
  chatId: string,
  askingChatId?: string
): Promise<BotChatCloseOutcome> {
  const requestedAt = Date.now()
  const host = getStructuredAgentSessionHost()
  const store = readAgentSessionRecordStore()
  const resolved =
    store && isMioSessionId(chatId) ? resolveLineageRunningSession(store, chatId) : null
  if (
    !host ||
    !store ||
    resolved?.kind !== 'here' ||
    !isMioSessionId(resolved.sessionId) ||
    !botOfHomeWorkspace([bot], resolved.record.location.workspaceId) ||
    isBotBackgroundRun(runtime.lookAround, resolved.record)
  ) {
    return { chatId, title: null, status: 'refused', reason: `${bot.name} has no such chat here.` }
  }
  if (host.deps.store.readOnly) {
    throw new Error('Mio cannot close chats on this computer right now.')
  }
  const sessionId = resolved.sessionId
  const title = resolved.record.conversationName ?? null
  const refused = (reason: string): BotChatCloseOutcome => ({
    chatId,
    title,
    status: 'refused',
    reason
  })
  const rootId = canonicalMioSessionId(sessionId, store)
  const fromIds = [...new Set([rootId, sessionId])]
  const matchIds = new Set<string>([...fromIds, ...resolved.lineage])
  const chatIds = [...matchIds]

  /** Why it must stay open, from facts that can be read again right before its agent stops. */
  const keptOpenBecause = (): string | null => {
    const liveBot = runtime.bots.list().find((entry) => entry.id === bot.id)
    if (
      !liveBot ||
      liveBot.folderWorkspaceId !== bot.folderWorkspaceId ||
      host !== getStructuredAgentSessionHost()
    ) {
      return CHANGED
    }
    const source = runtime.botItems.chatSource(
      liveBot,
      rootId,
      (id) => runtime.botItems.chatRootOf(id),
      title
    )
    if (source.kind !== 'chat') {
      return 'It is a Home Chat, a linked conversation or an automation run.'
    }
    if (
      resolveStructuredWorkerIdentityForSession(sessionId, runtime.getExistingOrchestrationDb())
    ) {
      return 'It is a worker.'
    }
    if (isBotGroupMemberSession(sessionId) || isBotGroupMemberSession(rootId)) {
      return 'It belongs to a group chat.'
    }
    if (
      runtime
        .listAutomations()
        .some(
          ({ bot: target }) =>
            target?.botId === bot.id &&
            target.runsIn === 'chat' &&
            matchIds.has(target.chat?.sessionId ?? '')
        )
    ) {
      return 'An automation runs in it.'
    }
    if (botChatHasOutstandingWork(runtime.getOrchestrationDb(), fromIds)) {
      return 'It has running workers, unread mail or an unanswered request.'
    }
    const status = host.readStatusSummary(sessionId)
    if (status?.status === 'attention' || status?.awaitsAnswer || status?.usageLimitContinue) {
      return WORKING
    }
    return host.reads.isViewed(sessionId) ? 'Someone is looking at it.' : null
  }

  if (askingChatId && isMioSessionId(askingChatId)) {
    if (canonicalMioSessionId(askingChatId, store) === rootId) {
      return refused('It is the chat you are asking from.')
    }
  }
  const place = sessionTabPlaceCheck(store)
  if (place(sessionId) === 'closed') {
    return { chatId, title, status: 'already-closed' }
  }
  const reason = keptOpenBecause()
  if (reason) {
    return refused(reason)
  }
  const items = runtime.botItems.store(false)
  const itemsRev = runtime.botItems.itemGeneration()
  if (itemsRev === null) {
    return refused(CHANGED)
  }
  try {
    const page = await items.list({
      botId: bot.id,
      chatIds,
      statuses: BOT_ITEM_OPEN_STATUSES,
      limit: 1
    })
    if (page.items.length > 0) {
      return refused('It has open items.')
    }
    if (!host.hasSession(sessionId)) {
      const { submissions } = await journalSqlReads(
        host.deps.journalDatabase.readers,
        sessionId
      ).input({ kind: 'recoverable-submissions' })
      if (submissions.some(isQueuedAgentJournalSubmission)) {
        return refused(WORKING)
      }
    }
  } catch {
    return refused(UNKNOWN)
  }
  const late: { reason: string | null } = { reason: UNKNOWN }
  const outcome = await closeStructuredAgentSessionChild(sessionId, {
    runtime,
    keepPersonInputAfter: requestedAt,
    admitClose: (work) => {
      const live = resolveLineageRunningSession(store, sessionId)
      const same =
        work.sessionId === sessionId &&
        live.kind === 'here' &&
        live.sessionId === sessionId &&
        live.record.location.workspaceId === resolved.record.location.workspaceId
      late.reason =
        work.state !== 'idle'
          ? work.state === 'busy'
            ? WORKING
            : UNKNOWN
          : !same ||
              runtime.botItems.itemGeneration() !== itemsRev ||
              runtime.botItems.openedStore() !== items
            ? CHANGED
            : keptOpenBecause()
      return late.reason === null
    }
  })
  if (outcome.stopped && sessionTabPlaceCheck(store)(sessionId) === 'closed') {
    return { chatId, title, status: 'closed' }
  }
  // A message that landed after the agent stopped started it again.
  const cameBack = host.hasSession(sessionId) || host.reads.agentStarting(sessionId)
  return refused(
    late.reason ??
      (cameBack ? CHANGED : 'Its agent stopped, but Mio could not close the chat. Try again.')
  )
}
