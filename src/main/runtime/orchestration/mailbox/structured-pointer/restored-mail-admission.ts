import { isUsageLimitChatOpen } from '../../../../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-disposition'
import type { StructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { StructuredMailPasses } from './structured-mail-passes'
import type { StructuredMailboxPointerHost } from './structured-mailbox-pointer-host-contract'

/** Restored mail: let the mailbox's pass settle, then wake an idle chat past a mail-only restart hold. */
export function wakeRestoredMailQueueAfterPass(
  delivery: {
    deliverForHandle: (mailboxHandle: string) => boolean
    receiving: (mailboxHandle: string) => string | null
  },
  host: StructuredMailboxPointerHost,
  passes: Pick<StructuredMailPasses, 'whenIdle'>,
  mailboxHandle: string
): boolean {
  const handled = delivery.deliverForHandle(mailboxHandle)
  if (handled && (mailboxHandle.startsWith('run:') || mailboxHandle.startsWith('dispatch:'))) {
    void passes
      .whenIdle(mailboxHandle)
      .then(async () => {
        const sessionId = delivery.receiving(mailboxHandle)
        if (sessionId) {
          await host.wakeRestoredMailQueue?.(sessionId)
        }
      })
      .catch(() => undefined)
  }
  return handled
}

/** Restored mail reached a chat: an idle queue held by the restart alone for agent mail resumes now. */
export async function wakeStructuredMailQueue(
  host: StructuredAgentSessionHost | null,
  sessionId: string
): Promise<void> {
  if (!host || host.agentRunning(sessionId) || !isUsageLimitChatOpen(host.deps.store, sessionId)) {
    return
  }
  const record = host.deps.store.getRecord(sessionId)
  if (!record || host.deps.usageLimitAutoContinue?.isWorkspaceAsleep(record.location.workspaceId)) {
    return
  }
  try {
    const { journal } = await host.conversation(sessionId)
    const fence = host.deps.store.getConversation(sessionId)?.currentFence
    if (
      fence == null ||
      !isUsageLimitChatOpen(host.deps.store, sessionId) ||
      host.agentRunning(sessionId)
    ) {
      return
    }
    const resumed = await journal.write({ kind: 'queue-resume', fence, onlyRestarted: 'mail' })
    if (resumed.value != null) {
      host.wakeQueuedMessages(sessionId)
    }
  } catch (error) {
    console.warn('[orchestration] waking a restored chat queue failed', { sessionId, error })
  }
}
