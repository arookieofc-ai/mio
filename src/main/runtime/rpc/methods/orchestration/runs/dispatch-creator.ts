import type { DispatchCreator } from '../../../../orchestration/db/dispatch-depth'
import {
  sessionCallerOf,
  type OrchestrationEntryCaller
} from '../../../../orchestration/addressing/orchestration-caller-identity'
import type { MioRuntimeService } from '../../../../mio-runtime'
import { orchestrationCallerIdentity } from './run-scope'
import { runtimeChatHost } from '../../../../../external-conversations/external-conversation-chat'

/** Use runtime-attested pane/incarnation for nesting identity; remote attachment matching requires the exact process and params are untrusted. */
export function resolveDispatchCreator(
  runtime: MioRuntimeService,
  callerHandle: string | undefined,
  callerSession: OrchestrationEntryCaller | undefined
): DispatchCreator {
  if (!callerHandle) {
    // No declared caller resolves no parent; retain legacy Run-binding depth zero.
    return { kind: 'system' }
  }
  const caller = orchestrationCallerIdentity(runtime, {
    handle: callerHandle,
    session: callerSession,
    paneKey: null
  })
  // A chat's workers report where the turn that started them came from.
  const chatSession = sessionCallerOf(callerSession)
  const seam = runtime.getExternalConversationSeam()
  const chats = runtimeChatHost(runtime)
  const fromConversation = Boolean(
    chatSession && seam?.conversationTurn(chats, chatSession.sessionId)
  )
  const answerDeliveryId = fromConversation
    ? seam?.turnAnswerDeliveryId?.(chats, chatSession!.sessionId)
    : undefined
  const turnSource = fromConversation
    ? { turnSource: 'connector' as const, ...(answerDeliveryId ? { answerDeliveryId } : {}) }
    : {}
  if (caller.terminalHandle === null) {
    // A handle-less session: its Mio session id is its whole identity.
    return caller.mioSessionId
      ? { kind: 'session', mioSessionId: caller.mioSessionId, ...turnSource }
      : { kind: 'system' }
  }
  const authority = runtime.getOrchestrationDispatchAuthority?.(caller.terminalHandle)
  return {
    kind: 'terminal',
    handle: caller.terminalHandle,
    paneKey:
      authority?.paneKey ??
      caller.paneKey ??
      runtime.getTerminalPaneKey(caller.terminalHandle) ??
      undefined,
    processIncarnation: authority?.processIncarnation ?? undefined,
    ...(caller.mioSessionId ? { mioSessionId: caller.mioSessionId } : {}),
    ...turnSource
  }
}
