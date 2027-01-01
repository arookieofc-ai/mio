import type { ConnectorReplyJournal } from '../connector-cloud/connector-reply-outbox'
import {
  wakeReplyDrainers,
  type ReplyDrainers
} from '../external-conversations/connector-replies-filled'
import {
  enqueueLocalPostRow,
  localReplyAccount
} from '../external-conversations/local-connector-replies'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OwnerPlaceTarget } from './admission'

type LazyHost<THost> = { startIfConfigured(): Promise<THost | null> } | null | undefined
type OwnerPlaceHost = { ownerPlace(botId: string): Promise<OwnerPlaceTarget | null> }

export type PostToOwnerRuntime = ReplyDrainers & {
  larkHost?: (OwnerPlaceHost & { repliesFilled(): void }) | null
  larkHostLifecycle?: LazyHost<OwnerPlaceHost>
  telegramHost?: (OwnerPlaceHost & { repliesFilled(): void }) | null
  telegramHostLifecycle?: LazyHost<OwnerPlaceHost>
  imessageHost?: (OwnerPlaceHost & { repliesFilled(): void }) | null
  ensureStructuredAgentSessionHost?: () => Promise<unknown>
}

async function resolveRuntimeJournal(
  runtime: Pick<PostToOwnerRuntime, 'ensureStructuredAgentSessionHost'>
): Promise<ConnectorReplyJournal | null> {
  await runtime.ensureStructuredAgentSessionHost?.().catch(() => undefined)
  return getStructuredAgentSessionHost()?.deps.store.connectorReplies() ?? null
}

/** Enqueues one proactive post to an already-addressed desktop conversation over the same durable outbox. */
export async function enqueueLocalConversationPost(
  runtime: PostToOwnerRuntime,
  input: {
    conversation: { source: string; externalId: string }
    postId: string
    text: string
    sessionId?: string
  }
): Promise<boolean> {
  const account = localReplyAccount(input.conversation)
  if (!account) {
    return false
  }
  let saved = false
  try {
    saved = await enqueueLocalPostRow(await resolveRuntimeJournal(runtime), {
      account,
      postId: input.postId,
      conversation: input.conversation,
      sessionId: input.sessionId ?? `post:${input.conversation.externalId}`,
      text: input.text
    })
  } catch (error) {
    console.warn('[connector] could not save proactive post', error)
  }
  if (saved) {
    wakeReplyDrainers(runtime)
  }
  return saved
}
