// The one table of bot chat cards. Status-line fields, message fields and chat directives each map
// to a kind here, and every kind records whether the phone draws it or shows the host's line, so a
// new card can't reach one platform silently.
import { parseNativeChatWebhookDirectiveLine } from '../visuals/native-chat-visual-directive'
import type {
  NativeChatBotCardFieldValues,
  NativeChatBotCardFields,
  NativeChatBotMessageCardFieldValues,
  NativeChatBotMessageCardFields
} from './native-chat-bot-card-fields'

type CardField = keyof NativeChatBotCardFieldValues
type MessageCardField = keyof NativeChatBotMessageCardFieldValues

/** Each status-line card field's reader and kind, in reading order. */
const STATUS_LINE_CARDS = {
  botMemoryUpdated: (block: NativeChatBotCardFields) =>
    block.botMemoryUpdated
      ? ({ kind: 'memoryUpdated', value: block.botMemoryUpdated } as const)
      : null,
  connectorOffer: (block: NativeChatBotCardFields) =>
    block.connectorOffer
      ? ({ kind: 'connectorOffer', value: block.connectorOffer } as const)
      : null,
  botImportPlan: (block: NativeChatBotCardFields) =>
    block.botImportPlan ? ({ kind: 'importPlan', value: block.botImportPlan } as const) : null,
  botImportDone: (block: NativeChatBotCardFields) =>
    block.botImportDone ? ({ kind: 'importDone', value: block.botImportDone } as const) : null,
  botRequest: (block: NativeChatBotCardFields) =>
    block.botRequest ? ({ kind: 'botRequest', value: block.botRequest } as const) : null,
  googleSetup: (block: NativeChatBotCardFields) =>
    block.googleSetup ? ({ kind: 'googleSetup', value: block.googleSetup } as const) : null,
  composioSetup: (block: NativeChatBotCardFields) =>
    block.composioSetup ? ({ kind: 'composioSetup', value: block.composioSetup } as const) : null,
  botCreateOffer: (block: NativeChatBotCardFields) =>
    block.botCreateOffer ? ({ kind: 'createOffer', value: block.botCreateOffer } as const) : null
} satisfies {
  [F in CardField]: (block: NativeChatBotCardFields) => {
    kind: string
    value: NativeChatBotCardFieldValues[F]
  } | null
}

/** Each message card field's reader and kind. */
const MESSAGE_CARDS = {
  toolAdded: (message: NativeChatBotMessageCardFields) =>
    message.toolAdded ? ({ kind: 'toolAdded', value: message.toolAdded } as const) : null
} satisfies {
  [F in MessageCardField]: (message: NativeChatBotMessageCardFields) => {
    kind: string
    value: NativeChatBotMessageCardFieldValues[F]
  } | null
}

/** Each card a whole line of an agent's reply names, by the directive that names it. */
const DIRECTIVE_CARDS = {
  webhook: (line: string) => {
    const value = parseNativeChatWebhookDirectiveLine(line)
    return value ? ({ kind: 'webhook', value } as const) : null
  }
} satisfies Record<string, (line: string) => { kind: string; value: object } | null>

type CardOf<Readers extends Record<string, (input: never) => object | null>> = NonNullable<
  ReturnType<Readers[keyof Readers]>
>

/** A card a status line carries. */
export type NativeChatBlockBotCard = CardOf<typeof STATUS_LINE_CARDS>
export type NativeChatBlockBotCardKind = NativeChatBlockBotCard['kind']
/** A card a whole message is drawn as. */
export type NativeChatMessageBotCard = CardOf<typeof MESSAGE_CARDS>
/** A card a line of an agent's reply names. */
export type NativeChatDirectiveBotCard = CardOf<typeof DIRECTIVE_CARDS>

type AnyBotCard = NativeChatBlockBotCard | NativeChatMessageBotCard | NativeChatDirectiveBotCard

/** Every bot card kind, from the three tables above. */
export type NativeChatBotCardKind = AnyBotCard['kind']

export type NativeChatBotCardValues = { [C in AnyBotCard as C['kind']]: C['value'] }

const statusLineReaders = Object.values(STATUS_LINE_CARDS)
const messageReaders = Object.values(MESSAGE_CARDS)
const directiveReaders = Object.values(DIRECTIVE_CARDS)

function firstCard<Input, Card>(
  readers: readonly ((input: Input) => Card | null)[],
  input: Input
): Card | null {
  for (const read of readers) {
    const card = read(input)
    if (card) {
      return card
    }
  }
  return null
}

/** Every card a status line carries, in reading order. Each client picks the kinds it draws. */
export function nativeChatBotCardsOf(block: NativeChatBotCardFields): NativeChatBlockBotCard[] {
  const cards: NativeChatBlockBotCard[] = []
  for (const read of statusLineReaders) {
    const card = read(block)
    if (card) {
      cards.push(card)
    }
  }
  return cards
}

/** The first card a status line carries, in reading order; the one the desktop draws. */
export function nativeChatBotCardOf(block: NativeChatBotCardFields): NativeChatBlockBotCard | null {
  return firstCard<NativeChatBotCardFields, NativeChatBlockBotCard>(statusLineReaders, block)
}

/** The card a whole message is drawn as, or null. The only reader of the message card fields. */
export function nativeChatBotMessageCardOf(
  message: NativeChatBotMessageCardFields
): NativeChatMessageBotCard | null {
  return firstCard(messageReaders, message)
}

/** The card a whole reply line names, or null. */
export function nativeChatBotDirectiveCardOf(line: string): NativeChatDirectiveBotCard | null {
  return firstCard(directiveReaders, line)
}

/** The phone's renderer map: a kind without a renderer fails the typecheck; one returning null shows the host's line. */
export type NativeChatPhoneBotCardRenderers<Render, Context> = {
  [K in NativeChatBotCardKind]: (card: NativeChatBotCardValues[K], context: Context) => Render
}
