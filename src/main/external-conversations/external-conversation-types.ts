import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentTurnOutcome } from '../../shared/agent-status/lifecycle/agent-turn-outcome'
import type { ConnectorMessageTiming } from '../../shared/connector-asker-prompt'
import type { ConnectorWorkLink } from '../../shared/connector-work-link-contract'
import type { ActivityEvent } from './external-conversation-turn-activity'
import {
  conversationPlaceText,
  type ConnectorSource,
  type ExternalConversationBot,
  type ExternalConversationLink
} from '../../shared/connectors/external-conversation-link'
import type {
  ConnectorActsFor,
  ConnectorAsker,
  ConnectorFailure,
  ConnectorPrompt,
  ConnectorTurnFor,
  ConnectorTurnOrigin
} from '../../shared/connectors/connector-cloud-contract'

export type ConversationKey = { source: ConnectorSource; externalId: string }

export type ConversationPane = {
  conversation: ConversationKey
  worktreeId: string
  paneKey: string
}

export function conversationPane(
  link: ExternalConversationLink,
  worktreeId: string
): ConversationPane {
  return {
    conversation: { source: link.source, externalId: link.externalId },
    worktreeId,
    paneKey: link.paneKey
  }
}

/** Where a chat's agent replies: its conversation and turn, the workspace it runs in, and the bot it speaks for. */
export type ReplyTarget = {
  key: ConversationKey
  turnId: number | null
  worktreeId: string
  bot?: ExternalConversationBot
  /** Where its replies land, as a bot reads it. */
  place: string
  /** The delivery whose answer the running turn owes this conversation: its opener's stamp. */
  answerDeliveryId?: string
}

export function replyTargetOf(
  { link, workspace }: { link: ExternalConversationLink; workspace: { worktreeId: string } },
  turnId: number | null,
  // The running turn's opening message: only its own request names the answer a reply gives.
  opener?: AgentJournalRenderItem | null
): ReplyTarget {
  const body = opener?.body.kind === 'message' ? opener.body : undefined
  // A continuation answers under the claim's first request for this conversation.
  const stamp = [
    ...(body?.connectorDelivery ? [body.connectorDelivery] : []),
    ...(body?.connectorClaim?.origin ?? [])
  ].find(
    (entry) =>
      entry.conversation.source === link.source && entry.conversation.externalId === link.externalId
  )
  return {
    ...(stamp ? { answerDeliveryId: stamp.deliveryId } : {}),
    key: { source: link.source, externalId: link.externalId },
    turnId,
    worktreeId: workspace.worktreeId,
    ...(link.bot ? { bot: link.bot } : {}),
    place: conversationPlaceText(link)
  }
}

export const CONNECTOR_REFUSALS = [
  'connectors_disabled',
  'agent_not_reachable',
  'disk_full',
  'unsupported_agent',
  'delivery_id_reused',
  'delivery_backlog_full',
  // An answer's: the prompt was answered or moved on, only Mio can answer it, or no such option.
  'prompt_not_pending',
  'prompt_unsupported',
  'option_not_offered',
  // Queued or held work a cancel settled before it was written.
  'conversation_cancelled',
  // A Stop pressed for a turn that is no longer the conversation's current one.
  'turn_not_running',
  // A start for a bot this Mio does not have, or one its owner paused.
  'bot_not_found',
  'bot_paused',
  // A send whose linked chat was deleted (CHAT_GONE_REFUSAL), to a cloud that then starts anew.
  'chat_gone',
  // A resume whose chat's newest turn no longer failed (NOT_FAILED_REFUSAL).
  'not_failed',
  // A Slack thread's mute or unmute that could not be saved to disk.
  'thread_mute_not_saved'
] as const
export type ConnectorRefusal = (typeof CONNECTOR_REFUSALS)[number]

/** accepted confirms the chat took the message, not that the agent acted on it. */
export type Delivery =
  | { outcome: 'accepted'; inTurn?: true; muted?: true }
  | { outcome: 'refused'; reason: ConnectorRefusal; failure?: ConnectorFailure }
  | {
      outcome: 'unknown'
      reason: 'writer_failed' | 'replayed_after_restart'
    }

/** A delivered message: the text as an older Mio reads it, and on a bot's, who asked, where, what
 *  they wrote and what came before, which the agent reads instead. `note` follows either: the bot's
 *  automations the message also matches. `memorySource` labels an event no one asked through. */
export type ConnectorMessage = {
  text: string
  asker?: ConnectorAsker
  note?: string
  memorySource?: string
  /** When it was sent and how long it waited for this machine, from a cloud that says. */
  sent?: ConnectorMessageTiming
  /** The same person's later messages that waited with it, read in the same turn. */
  later?: ConnectorLaterText[]
  /** Admitted through the account's reply outbox, with the later deliveries it carries. */
  reply?: { account: string; carried?: string[]; bindingId?: string }
  /** Resume on a failed turn's status: delivered only while the chat it reaches still awaits it. */
  resume?: true
  /** Inline images already saved in this host attachment store for the turn to see. */
  images?: readonly string[]
}

/** A later message as the turn takes it: its words as an older Mio reads them, and its asker. */
export type ConnectorLaterText = {
  text: string
  asker?: ConnectorAsker
  sent?: ConnectorMessageTiming
}

/** What a connector start carries: the bot's home and its agent, checked by the seam, and who asked. */
export type ConnectorStartInput = Pick<
  ConnectorMessage,
  'asker' | 'note' | 'sent' | 'later' | 'reply' | 'images'
> & {
  agent: string
  target: ExternalConversationBot
  prompt: string
}

export type ConversationStart = { conversation: ConversationKey; initial: Delivery }

export function refused(reason: ConnectorRefusal, failure?: ConnectorFailure): Delivery {
  return { outcome: 'refused', reason, ...(failure ? { failure } : {}) }
}

// Encode the pair structurally to avoid collisions when IDs contain delimiters.
export function conversationId(key: ConversationKey): string {
  return JSON.stringify([key.source, key.externalId])
}

export type ConversationEvent =
  // actsFor: whom the linked chat acts for, once Mio recorded it.
  | (ConversationPane & {
      kind: 'linked'
      agent: ExternalConversationLink['agent']
      actsFor?: ConnectorActsFor
    })
  // The linked chat was deleted, so its thread is free.
  | (ConversationPane & { kind: 'unlinked' })
  // answered: the agent worked past this prompt, so someone answered it in Mio.
  | (ConversationPane & {
      kind: 'prompt'
      prompt: ConnectorPrompt
      answered?: true
      answeredWith?: string
    })
  // deliveryId: the delivery the turn answers, when exactly one started it.
  | (ConversationPane & { kind: 'turn-started'; at: number; deliveryId?: string; adopted?: true })
  | (ConversationPane & {
      kind: 'turn-ended'
      /** The ended turn's turn-started `at`; null when its start predates this watch. The cloud ends
       *  its open turn when that is no newer, so a restart's end can name this start as a fence. */
      turnId: number | null
      /** Host verdict; null means none was recorded. */
      stopReason: AgentTurnOutcome | null
      lastAssistantMessage?: string
      at: number
      /** Whether a connector delivery or someone in Mio asked for the turn. */
      origin?: ConnectorTurnOrigin
      /** Why a failed turn failed. */
      failure?: ConnectorFailure
      /** Pull requests the conversation's bot work opened. */
      links?: ConnectorWorkLink[]
      /** An Mio-typed turn whose owner's words posted to the Slack thread: its reply posts too. */
      mirror?: true
      /** Whom a turn no delivery started acts for, so its final post counts as them on Slack. */
      turnFor?: ConnectorTurnFor
      answerDeliveryId?: string
      /** The thread's turn state only: its answer goes through the reply outbox. */
      stateOnly?: true
      /** Paused at a usage limit with a known reset: an automatic continue picks it up then. */
      resumes?: true
      /** Of a turn its conversation did not ask for, shown for its prompt. */
      adopted?: true
    })
  // Whether orchestration workers the chat started still run, told on each change.
  | (ConversationPane & { kind: 'workers'; running: boolean })
  // What a heard turn is doing now (the tool it is inside), a few seconds apart at most.
  | ActivityEvent
