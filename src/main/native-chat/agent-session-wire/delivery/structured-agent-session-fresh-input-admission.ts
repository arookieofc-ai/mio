import { waitForPromiseWithSignal } from '../../../../shared/concurrency/abort-signal-reason'
import type { AgentChatPermissionChoice } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import type {
  StructuredAgentSessionAdmitHostInput,
  StructuredAgentSessionInputAdmission
} from './structured-agent-session-input-admission'
import type {
  LaunchToolsRefresh,
  StructuredAgentSessionDeliveryLoopDeps
} from './structured-agent-session-delivery-loop-deps'

export type StructuredAgentSessionFreshInputAdmissionContext = {
  deps: Pick<
    StructuredAgentSessionDeliveryLoopDeps,
    'serialize' | 'adapter' | 'immediatePermission' | 'retainedWork'
  >
  sessionId: string
  clientMessageId: string
  fence: () => number
  permissionMode: () => AgentChatPermissionChoice | undefined
  validate: (signal?: AbortSignal) => Promise<void>
  launchRefresh: () => Promise<LaunchToolsRefresh>
}

export function createStructuredAgentSessionFreshInputAdmission(
  context: StructuredAgentSessionFreshInputAdmissionContext
): StructuredAgentSessionAdmitHostInput {
  const { deps, sessionId, clientMessageId, fence, permissionMode, validate, launchRefresh } =
    context
  return async (enqueue, signal, prepare, kind = 'fresh') => {
    let admission: StructuredAgentSessionInputAdmission | undefined
    const invoked = deps.serialize(sessionId, async () => {
      await validate(signal)
      const body = kind === 'fresh' ? await prepare(fence()) : undefined
      await validate(signal)
      const mode = deps.immediatePermission?.(sessionId)
      if (
        mode &&
        (deps.adapter.permissionModeRequiresAcquisition?.(sessionId, mode) ??
          mode !== permissionMode())
      ) {
        return { kind: 'acquire' as const, reason: 'permission' as const }
      }
      // A new turn after Mio changed the bot's tools starts a child that has them; a send that
      // joins work still owed goes to this child with the tools it has.
      // Pending too: an outgrown kept child gets no input until it can be replaced.
      if ((await launchRefresh()) !== 'not-due') {
        return { kind: 'acquire' as const, reason: 'tools' as const }
      }
      const retained = await deps.retainedWork?.(sessionId, clientMessageId)
      await validate(signal)
      admission = enqueue(mode ?? 'own', retained === true, body)
      return admission
    })
    try {
      return await waitForPromiseWithSignal(invoked, signal)
    } catch (error) {
      // Enqueue is synchronous; Promise delivery must not turn an actual write into a withdrawal.
      if (admission?.kind === 'sent') {
        return admission
      }
      await validate(signal)
      throw error
    }
  }
}
