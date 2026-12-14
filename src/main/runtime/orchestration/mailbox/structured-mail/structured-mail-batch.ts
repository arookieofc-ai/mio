import type { ChatMailPlace } from '../../../../../shared/connectors/external-conversation-link'
import type { AgentMessageSource } from '../../../../../shared/agent-session/journal/agent-session-message-source'
import type { AgentJournalMessageItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { MessageRow } from '../../db/orchestration-records'
import type { OrchestrationDb } from '../../db/orchestration-db'
import type { SenderSnapshotResolver } from '../senders/agent-message-sender'
import type { OrchestrationCliCommand } from '../../workers/launch/orchestration-cli-command'
import type { ReportFollowUpAction } from '../../../../../shared/orchestration/mailbox/orchestration-report-follow-up'
import type { BotItemReportFact } from '../../../../../shared/bots/bot-item-report-hint'
import { formatMessageBannerWithContent } from '../formatting/message-formatting'
import { structuredAgentSessionBlocksTooLarge } from '../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-message-params'
import { botItemMailImageBlocks } from './bot-item-mail-images'
import { structuredMailSource, withConversationNotes } from './structured-mail-source'

export type StructuredMailSplitReason = 'place' | 'size'

export type StructuredMailBatchMember = {
  message: MessageRow
  followUp: ReportFollowUpAction | undefined
  reportItem?: BotItemReportFact | null
}

/** A bound chat's note and reply routing depend on every member agreeing on where its answer lands. */
function sameConversationPlace(
  conversationPlace: ((from: AgentMessageSource) => ChatMailPlace | null) | undefined,
  db: OrchestrationDb,
  input: {
    mailboxHandle: string
    dispatchId: string | null
    senderSnapshot: SenderSnapshotResolver
    sessionId?: string
  },
  batchFrom: AgentMessageSource,
  members: readonly StructuredMailBatchMember[]
): boolean {
  if (!conversationPlace) {
    return true
  }
  const bound = conversationPlace(batchFrom) ?? null
  if (!bound) {
    return true
  }
  return members.every(({ message }) => {
    const own = conversationPlace(structuredMailSource({ db, ...input, batch: [message] })) ?? null
    return own?.place === bound.place && own?.answersThere === bound.answersThere
  })
}

/** Several messages as one card, oldest first, each whole. Null when they go one by one:
 *  `place` when their answers land in different places, `size` when no fitting note exists. */
export function structuredMailBatchMessage(input: {
  db: OrchestrationDb
  mailboxHandle: string
  dispatchId: string | null
  cliCommand: OrchestrationCliCommand
  senderSnapshot: SenderSnapshotResolver
  sessionId?: string
  conversationPlace?: (from: AgentMessageSource) => ChatMailPlace | null
  members: readonly StructuredMailBatchMember[]
}): { body: AgentJournalMessageItem | null; splitReason?: StructuredMailSplitReason } {
  const { members } = input
  if (members.some(({ message }) => botItemMailImageBlocks(message).length > 0)) {
    return { body: null, splitReason: 'place' }
  }
  const from = structuredMailSource({
    db: input.db,
    mailboxHandle: input.mailboxHandle,
    dispatchId: input.dispatchId,
    batch: members.map(({ message }) => message),
    senderSnapshot: input.senderSnapshot,
    sessionId: input.sessionId
  })
  if (!sameConversationPlace(input.conversationPlace, input.db, input, from, members)) {
    return { body: null, splitReason: 'place' }
  }
  let text = `[Mio: ${members.length} messages, oldest first; a later message from the same sender may supersede an earlier one.]`
  const contents = members.map(({ message, followUp, reportItem }) => {
    const formatted = formatMessageBannerWithContent(message, {
      cliCommand: input.cliCommand,
      followUp,
      peerMail: input.db,
      reportItem: reportItem ?? undefined
    })
    const offset = text.length + 2
    text = `${text}\n\n${formatted.text}`
    const shift = (range: readonly [number, number] | undefined) =>
      range && ([range[0] + offset, range[1] + offset] as const)
    const { subject, body, payload } = formatted.content
    return {
      subject: shift(subject)!,
      ...(body ? { body: shift(body) } : {}),
      ...(payload ? { payload: shift(payload) } : {})
    }
  })
  const blocks = withConversationNotes(text, from, input, members[0]!.message.from_handle).find(
    (noted) => !structuredAgentSessionBlocksTooLarge(noted)
  )
  if (!blocks) {
    return { body: null, splitReason: 'size' }
  }
  return {
    body: {
      kind: 'message',
      role: 'user',
      blocks,
      from: {
        ...from,
        orchestration: {
          ...from.orchestration,
          messages: from.orchestration.messages.map((message, index) => ({
            ...message,
            content: contents[index]
          }))
        }
      }
    }
  }
}
