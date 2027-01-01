import * as z from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { OptionalFiniteNumber, OptionalString, requiredString } from '../rpc-param-primitives'

export const PeerMailMessageType = lazyZodSchema(() =>
  z.enum(['status', 'handoff', 'question', 'dispatch', 'merge_ready'])
)

const LINE = lazyZodSchema(() => z.string().max(500))

/** The most agents a paired computer names on a pull as ones this Mio's agents may ask. */
export const PAIRED_CLIENT_BOTS_MAX = 100

/** Who sent peer mail, from the sending Mio's own records; the receiver shows it beside `senderLabel`. */
export const PeerMailSender = lazyZodObject(() => ({
  name: LINE.nullable(),
  agent: z.string().min(1).max(64).optional(),
  /** The sending Mio's computer name. */
  computer: LINE,
  bot: z.object({ id: LINE, name: LINE, avatar: LINE.nullable() }).optional()
}))
export type PeerMailSender = z.infer<typeof PeerMailSender>

/** Agent mail one Mio carries to an agent on a paired Mio, inside a conversation the sender's Mio opened. */
export const PeerMailDeliverParams = lazyZodObject(() => ({
  conversationId: requiredString('Missing conversation ID'),
  messageId: requiredString('Missing message ID'),
  to: requiredString('Missing --to'),
  senderLabel: requiredString('Missing sender label'),
  subject: requiredString('Missing --subject'),
  body: OptionalString,
  type: PeerMailMessageType.optional(),
  priority: z.enum(['normal', 'high', 'urgent']).optional(),
  threadId: OptionalString,
  /** The message this replies to; an older Mio omits it. */
  replyTo: OptionalString,
  /** With a `bot:` address: one of that bot's chats, or `new`; resolved by the receiving Mio. */
  chat: OptionalString,
  /** With a `bot:` address: an item number of that bot's. */
  item: OptionalString,
  /** With `item`: files the sender uploaded to this Mio's attachment store for the item's chat. */
  attachments: z.array(z.string().min(1).max(4096)).max(30).optional(),
  sender: PeerMailSender.optional(),
  /** Whom the sending turn acts for, read by the receiver one by one so it drops a kind it doesn't
   *  know; an older Mio omits it. */
  askers: z.array(z.unknown()).max(100).optional()
}))

/** A paired computer that takes asks from this Mio's agents, named on each of its pulls. Its
 *  pulls in one `session` keep it listening until a pull's caller goes away or it leaves. */
export const PeerMailClientAsksPull = lazyZodObject(() => ({
  session: z.string().min(1).max(100),
  /** Its persisted host installation id: what `--on-client` and a mention token name it by. */
  installationId: z.string().min(1).max(100),
  name: LINE,
  /** The fingerprint this Mio saw for it under its last pairing, when that pairing was replaced. */
  previousPairing: z.string().min(1).max(200).optional(),
  /** Its agents a person always lets this Mio's agents ask, so `mio bot list` here can name
   *  them; an older computer omits it, and a malformed list is dropped, never the pull. */
  bots: z
    .array(z.object({ id: z.string().regex(/^[\w-]{1,100}$/), name: LINE }))
    .max(PAIRED_CLIENT_BOTS_MAX)
    .optional()
    .catch(undefined),
  /** It allows more agents than `bots` could name. */
  moreBots: z.boolean().optional().catch(undefined),
  /** Ends the session now; the pull answers at once. */
  leave: z.boolean().optional()
}))

/** The opening Mio pulls replies queued for its conversations; waits up to waitMs for one. */
export const PeerMailPullParams = lazyZodObject(() => ({
  waitMs: OptionalFiniteNumber,
  /** Conversations it could not read and is waiting to retry: their items neither return nor end the wait. */
  holdBack: z.array(z.string()).max(50).optional(),
  clientAsks: PeerMailClientAsksPull.optional()
}))

/** One queued item on the wire, pulled from or returned to a paired Mio. */
export const PeerMailItem = lazyZodObject(() => ({
  conversationId: z.string(),
  sequence: z.number().int().positive(),
  messageId: z.string(),
  kind: z.string().optional(),
  payload: z.string()
}))

/** Replies and notices a paired computer owes asks from this Mio's agents, in the pull's item shape. */
export const PeerMailReturnParams = lazyZodObject(() => ({
  items: z.array(PeerMailItem).max(50)
}))

export const PeerMailAckParams = lazyZodObject(() => ({
  acknowledgments: z
    .array(
      z.object({
        conversationId: requiredString('Missing conversation ID'),
        throughSequence: z.number().int().nonnegative()
      })
    )
    .max(50)
}))

/** One reply on the wire: the fields the opening Mio stores as mail for its agent. */
export const PeerMailRelayPayload = lazyZodObject(() => ({
  senderLabel: z.string().min(1),
  /** The replier on the paired Mio, where a reply to this one goes. */
  fromAddress: z.string().min(1),
  subject: z.string(),
  body: z.string(),
  threadId: z.string().nullable(),
  /** The message this answers. Every reply an Mio sends names it; an older Mio omits it. */
  replyTo: LINE.optional(),
  sender: PeerMailSender.optional(),
  /** A bot's answer to a request the opening Mio sent, and what the asker does with it. */
  botAnswer: z.object({ requestId: LINE, view: z.record(z.string(), LINE) }).optional(),
  /** A notice that a request the opening Mio sent went unanswered; an older Mio ignores it. */
  notice: z.object({ requestId: LINE }).optional()
}))

/** An ask an agent here queued for a paired computer to pull: peer mail it delivers there, plus the
 *  chat the asker acts for, which that computer checks its introductions against. */
export const ClientAskPayload = lazyZodSchema(() =>
  PeerMailDeliverParams.omit({
    conversationId: true,
    messageId: true,
    attachments: true
  }).extend({
    rootSession: z.string().min(1).max(500)
  })
)

/** A reply an agent here sent to mail a paired computer's agent sent it, on the same conversation. */
export const ClientReplyPayload = lazyZodObject(() => ({
  senderLabel: z.string().min(1),
  /** The agent on that computer it answers. */
  to: z.string().min(1),
  subject: z.string(),
  body: z.string(),
  threadId: z.string().nullable(),
  /** The message this answers; an older Mio omits it. */
  replyTo: LINE.optional(),
  sender: PeerMailSender.optional()
}))
