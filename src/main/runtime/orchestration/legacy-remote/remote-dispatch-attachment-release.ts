import { OrchestrationError } from '../orchestration-error'
import type { OrchestrationDb } from '../db/orchestration-db'
import { requestSettledWorkerTerminalRelease } from '../db/worker-terminal/worker-terminal-release-request'

export function requestRemoteAttachmentTerminalRelease(
  this: OrchestrationDb,
  dispatchId: string,
  // Recovery resumes a committed request; it must not revive one a retain or takeover replaced.
  mode: 'interactive' | 'recovery' = 'interactive'
) {
  return requestSettledWorkerTerminalRelease(
    this,
    dispatchId,
    mode === 'recovery' ? 'recovery' : 'remote',
    () => {
      const attachment = this.getRemoteDispatchAttachment(dispatchId)
      if (!attachment) {
        throw new OrchestrationError(
          'dispatch_not_found',
          `Remote Dispatch ${dispatchId} was not found.`
        )
      }
      return attachment
    }
  )
}

export function remoteDispatchAttachmentReleaseMethods() {
  return { requestRemoteAttachmentTerminalRelease }
}

export type RemoteDispatchAttachmentReleaseMethods = ReturnType<
  typeof remoteDispatchAttachmentReleaseMethods
>
