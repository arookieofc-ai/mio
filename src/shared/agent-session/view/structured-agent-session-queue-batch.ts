import { structuralValuesEqual } from '../../collections/structural-value-equality'
import type { AgentJournalMessageItem } from '../journal/agent-session-journal-types'
import {
  readAgentSessionExecutionOptions,
  type AgentSessionExecutionOptions
} from '../options/protocol/agent-session-execution-options'
import {
  QUEUE_BATCH_BLOCK_COPY,
  type AgentSessionQueuedMessage,
  type AgentSessionQueueBatch,
  type AgentSessionQueueBatchBlock
} from '../requests/agent-session-queued-message-wire'
import type { QueuedMessageCard } from './structured-agent-session-queued-cards'
import { structuredAgentSessionDomainFingerprint } from '../lifecycle/operations/structured-agent-session-mutation'
import { isStructuredAgentSessionCommandTurnId } from './structured-agent-session-command-turn-identity'

export const QUEUE_BATCH_METHOD = 'agentSession.queuedMessagesSendAll'

export type QueueBatchControl = {
  block: AgentSessionQueueBatchBlock | undefined
  send: () => Promise<boolean>
}

/** The running ordinary turn a batch may join, on a host advertising `agent-session.queue-batch-live.v1`. */
export type QueueBatchLive = { turnId: string }

/** Only a real running turn is a target: never a command, nor the queue about to drain on its own. */
export function queueBatchLive(
  liveSupported: boolean,
  turnId: string | null | undefined,
  queueSendsNext: boolean
): QueueBatchLive | undefined {
  return liveSupported &&
    turnId &&
    !queueSendsNext &&
    !isStructuredAgentSessionCommandTurnId(turnId)
    ? { turnId }
    : undefined
}

/** A blocker update has the same card revision and does not invalidate card projections. */
export function createQueueBatchCardSource() {
  let source: readonly AgentSessionQueuedMessage[] | null = null
  return (cards: readonly AgentSessionQueuedMessage[] | null) => {
    const revision = cards?.[0]?.batchRevision
    if (revision && source?.[0]?.batchRevision === revision && source.length === cards?.length) {
      return source
    }
    source = revision ? cards : null
    return cards
  }
}

const clientBlocks = ['stopping', 'prompt', 'editing', 'working', 'unavailable'] as const
type ClientBatchBlock = (typeof clientBlocks)[number]

export function queueBatchClientBlock(
  state: Partial<Record<ClientBatchBlock, boolean>>
): ClientBatchBlock | undefined {
  return clientBlocks.find((block) => state[block])
}

type QueueBatchOffer =
  | {
      /** The request payload, built on first call: call it only from a press, never in render. */
      buildBatch: () => AgentSessionQueueBatch
      /** `buildBatch()`, for callers that read the payload only inside a press. */
      readonly batch: AgentSessionQueueBatch
      block?: never
    }
  | { buildBatch?: never; batch?: never; block: AgentSessionQueueBatchBlock }

export function queueBatchOffer(
  messages: readonly AgentSessionQueuedMessage[] | null,
  cards: readonly QueuedMessageCard[],
  clientBlock: AgentSessionQueueBatchBlock | undefined,
  live?: QueueBatchLive
): QueueBatchOffer {
  const head = messages?.[0]
  const block = clientBlock ?? head?.batchBlock
  if (block) {
    return { block: Object.hasOwn(QUEUE_BATCH_BLOCK_COPY, block) ? block : 'unavailable' }
  }
  if (!head?.batchRevision || cards.length < 2) {
    return { block: 'changed' }
  }
  let sending = false
  let held = false
  let command = false
  let separate = false
  let otherAgent = false
  for (const card of cards) {
    sending ||= card.hold === 'sending'
    held ||= card.hold === 'paused'
    command ||= card.command === true
    // Paired mobile (and an empty desktop chat) displays waiting mail as cards.
    separate ||= Boolean(card.from)
    otherAgent ||= card.targetsOtherAgent === true
  }
  const reason = sending
    ? 'working'
    : held
      ? 'held'
      : command
        ? 'command'
        : separate
          ? 'separate'
          : live && otherAgent
            ? 'settings'
            : undefined
  if (reason) {
    return { block: reason }
  }
  const revision = head.batchRevision
  let batch: AgentSessionQueueBatch | undefined
  // Never built for a control a blocker or local action holds disabled.
  const buildBatch = () => {
    batch ??= {
      ...(live ? { liveTurnId: live.turnId } : {}),
      revision,
      messageIds: cards.map(({ messageId }) => messageId)
    }
    return batch
  }
  return {
    buildBatch,
    get batch() {
      return buildBatch()
    }
  }
}

/** Recomputes only when the cards, queue, blocker or live target change, never per streamed update. */
export function createQueueBatchOffer() {
  let last: { inputs: readonly unknown[]; offer: QueueBatchOffer } | null = null
  const offer = (
    messages: readonly AgentSessionQueuedMessage[] | null,
    cards: readonly QueuedMessageCard[],
    clientBlock: AgentSessionQueueBatchBlock | undefined,
    live?: QueueBatchLive
  ): QueueBatchOffer => {
    const inputs = [messages, cards, clientBlock, live?.turnId]
    const previous = last
    if (previous && inputs.every((input, index) => input === previous.inputs[index])) {
      return previous.offer
    }
    const next = queueBatchOffer(messages, cards, clientBlock, live)
    last = { inputs, offer: next }
    return next
  }
  /** Drops the retained cards once no batch is offered, as when the queue drains. */
  offer.clear = (): undefined => {
    last = null
    return undefined
  }
  return offer
}

export type QueueBatchAttempt = { key: string; operationId: string }

export function queueBatchAttempt(
  batch: AgentSessionQueueBatch,
  previous: QueueBatchAttempt | null,
  newId: () => string
): QueueBatchAttempt {
  const key = structuredAgentSessionDomainFingerprint({
    domain: QUEUE_BATCH_METHOD,
    sessionId: '',
    fields: batch
  })
  return previous?.key === key ? previous : { key, operationId: newId() }
}

type QueueBatchRow = {
  body: AgentJournalMessageItem
  holdReason: string | null
  options?: AgentSessionExecutionOptions
  optionsAgent?: string
  unattended?: boolean
  recovers?: string
  targetSelection?: {
    agent: string
    options?: AgentSessionExecutionOptions
    permissionMode?: string
  }
}

const ordinaryBatchFields = {
  kind: true,
  role: true,
  blocks: true,
  skills: true,
  typedBy: true,
  command: true,
  state: true,
  completedAt: true
}

/** A card for a different harness must stay queued until its agent can own the chat. */
export function queuedCardMatchesAgent(
  card: Pick<QueueBatchRow, 'optionsAgent' | 'targetSelection'>,
  currentAgent: string | undefined
): boolean {
  return (
    (card.optionsAgent === undefined || card.optionsAgent === currentAgent) &&
    (!card.targetSelection || card.targetSelection.agent === currentAgent) &&
    card.targetSelection?.permissionMode === undefined
  )
}

export function queuedCardTurnOptions(card: Pick<QueueBatchRow, 'options' | 'targetSelection'>) {
  return card.targetSelection?.options ?? card.options
}

export function queueBatchCompatibility(
  cards: readonly QueueBatchRow[],
  currentAgent: string | undefined
):
  | { options: AgentSessionExecutionOptions | null; block?: never }
  | { block: AgentSessionQueueBatchBlock } {
  const options = cards[0]
    ? readAgentSessionExecutionOptions(queuedCardTurnOptions(cards[0]))
    : null
  for (const card of cards) {
    if (!queuedCardMatchesAgent(card, currentAgent)) {
      return { block: 'settings' }
    }
    if (card.holdReason !== null) {
      return { block: 'held' }
    }
    const first = card.body.blocks.find((block) => block.type === 'text' && block.text.length > 0)
    if (card.body.command || (first?.type === 'text' && first.text.startsWith('/'))) {
      return { block: 'command' }
    }
    if (
      card.unattended ||
      card.recovers ||
      Object.entries(card.body).some(
        ([field, value]) => Boolean(value) && !Object.hasOwn(ordinaryBatchFields, field)
      )
    ) {
      return { block: 'separate' }
    }
    const saved = queuedCardTurnOptions(card)
    const normalized = readAgentSessionExecutionOptions(saved)
    if ((saved && !normalized) || !structuralValuesEqual(options, normalized)) {
      return { block: 'settings' }
    }
  }
  return { options }
}
