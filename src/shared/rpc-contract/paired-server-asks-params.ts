import * as z from 'zod'
import { lazyZodObject, lazyZodSchema } from '../schema/lazy-zod-schema'
import { PeerMailSender } from './orchestration/orchestration-peer-mail-params'

const ID = lazyZodSchema(() => z.string().trim().min(1).max(500))

/** A person introduced an agent on this computer in a paired server's chat (by its root chat). */
export const PairedServerAskIntroduceParams = lazyZodObject(() => ({
  environmentId: ID,
  rootSession: ID,
  botId: ID
}))

export const PairedServerAskListParams = lazyZodObject(() => ({ botId: ID.optional() }))

export const PairedServerAskDecideParams = lazyZodObject(() => ({
  messageId: ID,
  decision: z.enum(['once', 'always', 'deny'])
}))

export const PairedServerAllowancesParams = lazyZodObject(() => ({ botId: ID }))

export const PairedServerAllowParams = lazyZodObject(() => ({ botId: ID, environmentId: ID }))

export const PairedServerDisallowParams = lazyZodObject(() => ({ botId: ID, serverKey: ID }))

export const PairedServerServersParams = lazyZodObject(() => ({}))

/** A server this computer is paired to, and whether its agents may message agents here. */
export const PairedServerListItem = lazyZodObject(() => ({
  environmentId: z.string(),
  serverName: z.string(),
  /** The server's host key fingerprint; null while its pairing can't be read. */
  serverKey: z.string().nullable(),
  /** The platform its status named (`process.platform`); null until read, absent from older hosts. */
  platform: z.string().nullish(),
  /** No choice yet: its first ask asks a person once. */
  access: z.enum(['allowed', 'dismissed']).nullable(),
  /** Whether its Mio can send asks; null until its status was read. */
  supported: z.boolean().nullable(),
  /** A shared agent's host: that agent's name, shown with the host; absent for a paired server. */
  sharedAgentName: z.string().optional()
}))
export type PairedServerListItem = z.infer<typeof PairedServerListItem>

export const PairedServerServersResult = lazyZodObject(() => ({
  servers: z.array(PairedServerListItem)
}))
export type PairedServerServersResult = z.infer<typeof PairedServerServersResult>

/** A waiting card: an agent on a paired server asked an agent here, and a person answers it. */
export const PairedServerAskCard = lazyZodObject(() => ({
  messageId: z.string(),
  environmentId: z.string(),
  /** The server's name in this computer's own catalog; absent from older hosts. */
  serverName: z.string().nullish(),
  botId: z.string(),
  /** The agent's name and Home chat, where a phone shows the card; absent from older hosts. */
  botName: z.string().nullish(),
  botChatSessionId: z.string().nullish(),
  /** The server's root chat the ask came from, as `mio_session_id:<id>`. */
  rootSession: z.string(),
  from: z.object({ label: z.string(), sender: PeerMailSender.nullable() }),
  subject: z.string(),
  body: z.string(),
  createdAt: z.string()
}))
export type PairedServerAskCard = z.infer<typeof PairedServerAskCard>

export const PairedServerAskList = lazyZodObject(() => ({ cards: z.array(PairedServerAskCard) }))
