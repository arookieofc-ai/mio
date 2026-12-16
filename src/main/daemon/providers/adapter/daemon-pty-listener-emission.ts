import { HOST_LOST_EXIT_CAUSE } from '../../../../shared/terminal/pty/lifecycle/terminal-exit-cause'
import type {
  DaemonPtyRouterDataEvent,
  DaemonPtyRouterExitEvent
} from '../../protocol/daemon-pty-router-events'
import type { DataEvent } from '../../protocol/daemon-stream-events'

export function emitPtyListeners<T>(listeners: readonly T[], emit: (listener: T) => void): void {
  // Callbacks may change subscriptions; those changes apply to the next emission.
  if (listeners.length === 1) {
    emit(listeners[0])
  } else if (listeners.length > 1) {
    listeners.slice().forEach(emit)
  }
}

export function createPtyDataPayload({ sessionId, payload }: DataEvent): DaemonPtyRouterDataEvent {
  const result: DaemonPtyRouterDataEvent = { id: sessionId, data: payload.data }
  const sequenceChars = payload.rawLength ?? payload.sequenceChars
  if (sequenceChars !== undefined) {
    result.sequenceChars = sequenceChars
  }
  if (payload.transformed) {
    result.transformed = true
  }
  if (payload.seq !== undefined) {
    result.seq = payload.seq
  }
  return result
}

export function createPtyExitPayload(
  id: string,
  { code, incarnationId, cause, replacedByRestart, hostLost }: Omit<DaemonPtyRouterExitEvent, 'id'>
): DaemonPtyRouterExitEvent {
  return {
    id,
    code,
    ...(incarnationId ? { incarnationId } : {}),
    // Host loss is no stop request: without this a bare -1 reads as an unconfirmed stop.
    ...(cause || hostLost ? { cause: cause ?? HOST_LOST_EXIT_CAUSE } : {}),
    ...(replacedByRestart ? { replacedByRestart } : {}),
    ...(hostLost ? { hostLost } : {})
  }
}
