import { MIO_SESSION_ADDRESS_PREFIX } from '../../../shared/agent-session/identity/mio-session-address-prefix'
import {
  isMioSessionId,
  parseMioSessionAddress,
  type MioSessionId
} from '../../../shared/agent-session/identity/mio-session-address'
import { isTerminalHandle } from '../../../shared/terminal/terminal-handle-prefix'
import type { AgentSessionConversationView } from '../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { AGENT_CONVERSATION_REFUSAL_CODES as CODES } from '../../../shared/agent-conversations/agent-conversation-contracts'
import { lookupMioAgentSession } from '../orchestration/mailbox/routing/structured-session-mail-address'
import {
  conversationRecordReader,
  readAgentSessionRecordStore,
  type AgentSessionRecordReader
} from '../orchestration/addressing/session-lineage/structured-session-lineage'
import { canonicalMioSessionId } from '../orchestration/addressing/session-lineage/canonical-mio-session-id'
import { agentHookServer } from '../../agent-hooks/server/agent-hook-server'
import type { AgentSessionRecordStore } from '../agent-session/records/agent-session-record-store'
import { AgentConversationRefusal } from './agent-conversation-refusal'
import { isReverseLookupUnavailable } from '../../agent-hooks/identity/agent-identity-worker-protocol'

export type ResolvedAgentConversation =
  | {
      kind: 'chat'
      /** The conversation's /clear root, the ID Copy ID > Mio Session ID copies. */
      mioSessionId: MioSessionId
      record: AgentSessionConversationView
      store: AgentSessionRecordReader
    }
  | { kind: 'terminal'; mioSessionId: MioSessionId }

/** One Mio session ID to the conversation it names on this host: chats first, from the chat
 *  store alone, then this host's terminal agent ids. Resolution reads records only; it never
 *  needs, starts or wakes a running agent. */
export async function resolveAgentConversation(
  runtime: { openAgentSessionRecordStore(): Promise<AgentSessionRecordStore> },
  input: string
): Promise<ResolvedAgentConversation> {
  const text = input.trim()
  if (isTerminalHandle(text)) {
    throw new AgentConversationRefusal(
      CODES.terminalHandle,
      `${text} is a terminal handle, which changes when the terminal restarts. Use \`mio terminal …\` for it, or the agent's \`mio_session_id:\` from \`mio agent list\`.`
    )
  }
  const id = mioSessionIdOf(text)
  const store =
    readAgentSessionRecordStore() ??
    (await runtime
      .openAgentSessionRecordStore()
      .then(conversationRecordReader)
      .catch(() => null))
  // A provider's own id is matched as typed; only Mio IDs are respelled.
  const asTyped = store ? lookupMioAgentSession(store, text) : null
  if (asTyped?.kind === 'provider-id') {
    throw providerIdRefusal(text, [asTyped.mioSessionId], store)
  }
  const found = store && id ? (id === text ? asTyped : lookupMioAgentSession(store, id)) : null
  if (found?.kind === 'found' && store && id) {
    return {
      kind: 'chat',
      mioSessionId: canonicalMioSessionId(id, store),
      record: found.record,
      store
    }
  }
  if (id) {
    const known = await agentHookServer.isTerminalAgentId(id)
    if (known === true) {
      return { kind: 'terminal', mioSessionId: id }
    }
    if (known === undefined) {
      throw new AgentConversationRefusal(
        CODES.unavailable,
        `Mio can't look up terminal agent IDs right now, so it can't tell whether agent ${id} runs here. Try again in a moment.`
      )
    }
  }
  // A provider's own id (a bare UUID can also pass as an Mio ID) gets the ID to use instead.
  const linked = text ? await agentHookServer.terminalAgentIdsOfProviderSession(text) : []
  if (linked === undefined) {
    throw new AgentConversationRefusal(
      CODES.unavailable,
      `Mio can't look up agent IDs right now, so it can't tell whether ${text} names an agent here. Try again in a moment.`
    )
  }
  if (isReverseLookupUnavailable(linked)) {
    // Chat and terminal membership both missed, and this file can't convert provider ids: that
    // says nothing about whether the agent exists or where.
    throw new AgentConversationRefusal(
      CODES.unavailable,
      `Mio can't tell what ${text} names: no agent here has that ID, and this identity file can't look up provider conversation ids in the current version. Copy the agent's ID with Copy ID > Mio Session ID, or find it with \`mio agent list\`.`
    )
  }
  if (Array.isArray(linked) && linked.length > 0) {
    throw providerIdRefusal(text, linked, store)
  }
  throw id
    ? new AgentConversationRefusal(
        CODES.unknown,
        `No agent ${text} on this Mio. If it runs on another host, run this there or add \`--environment <host>\`.`
      )
    : new AgentConversationRefusal(
        CODES.invalidId,
        `${text || 'That'} is not an Mio session ID. Find agents' IDs with \`mio agent list\`, or copy one with Copy ID > Mio Session ID.`
      )
}

/** The Mio ID `text` spells: an `mio_session_id:` address or a bare ID. Older IDs spell their
 *  UUID with underscores, so a hyphenated legacy `<agent>_<uuid>` is respelled to match. */
function mioSessionIdOf(text: string): MioSessionId | null {
  const bare = (
    text.startsWith(MIO_SESSION_ADDRESS_PREFIX)
      ? text.slice(MIO_SESSION_ADDRESS_PREFIX.length)
      : text
  ).replace(
    /_([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})$/i,
    '_$1_$2_$3_$4_$5'
  )
  return text.startsWith(MIO_SESSION_ADDRESS_PREFIX)
    ? parseMioSessionAddress(`${MIO_SESSION_ADDRESS_PREFIX}${bare}`)
    : isMioSessionId(bare)
      ? bare
      : null
}

function providerIdRefusal(
  given: string,
  mioSessionIds: readonly string[],
  store: AgentSessionRecordReader | null
): AgentConversationRefusal {
  const addresses = mioSessionIds.map(
    (id) =>
      `${MIO_SESSION_ADDRESS_PREFIX}${isMioSessionId(id) ? canonicalMioSessionId(id, store) : id}`
  )
  return new AgentConversationRefusal(
    CODES.providerId,
    `${given} is the agent's own conversation id, not its Mio session ID. Address it as ${addresses.join(' or ')}.`
  )
}
