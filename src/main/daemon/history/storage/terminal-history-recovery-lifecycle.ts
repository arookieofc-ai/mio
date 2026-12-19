// Recovery-freeze token lifecycle for terminal history: freezing a session's on-disk
// recovery state, validating a freeze against the live generation, and abandoning it.
import { randomUUID } from 'node:crypto'
import {
  fingerprintTerminalHistorySession,
  type ActiveHistoryRecoveryFreeze,
  type HistoryRecoveryFreeze
} from './terminal-history-recovery-quarantine'
import type { TerminalHistoryRecoveryFreezes } from './terminal-history-recovery-freezes'
import type { TerminalHistoryMutationTracker } from './terminal-history-mutation-tracker'
import type { TerminalHistorySessionWriter } from './terminal-history-session-writer'

export type HistoryRecoveryFreezeDeps = {
  basePath: string
  recoveryFreezes: TerminalHistoryRecoveryFreezes
  mutations: TerminalHistoryMutationTracker
  writers: Map<string, TerminalHistorySessionWriter>
}

export async function freezeHistorySessionForRecovery(
  deps: HistoryRecoveryFreezeDeps,
  sessionId: string
): Promise<HistoryRecoveryFreeze> {
  if (deps.recoveryFreezes.has(sessionId)) {
    throw new Error('terminal_history_recovery_already_frozen')
  }

  deps.writers.delete(sessionId)
  const handle: HistoryRecoveryFreeze = {
    sessionId,
    token: randomUUID()
  }
  const activeFreeze: ActiveHistoryRecoveryFreeze = { handle }
  deps.recoveryFreezes.hold(sessionId, activeFreeze)
  try {
    await deps.mutations.wait(sessionId)
    activeFreeze.fingerprint = await fingerprintTerminalHistorySession(deps.basePath, sessionId)
    return handle
  } catch (err) {
    if (deps.recoveryFreezes.get(sessionId) === activeFreeze) {
      deps.recoveryFreezes.release(sessionId)
    }
    throw err
  }
}

export function abandonHistoryRecoveryFreeze(
  recoveryFreezes: TerminalHistoryRecoveryFreezes,
  freeze?: HistoryRecoveryFreeze
): void {
  const activeFreeze = freeze ? recoveryFreezes.get(freeze.sessionId) : undefined
  if (activeFreeze && activeFreeze.handle === freeze) {
    recoveryFreezes.release(activeFreeze.handle.sessionId)
  }
}

export function requireActiveHistoryRecoveryFreeze(
  recoveryFreezes: TerminalHistoryRecoveryFreezes,
  sessionId: string,
  recoveryFreeze: HistoryRecoveryFreeze
): ActiveHistoryRecoveryFreeze {
  const activeFreeze = recoveryFreezes.get(sessionId)
  if (
    recoveryFreeze.sessionId !== sessionId ||
    activeFreeze?.handle !== recoveryFreeze ||
    activeFreeze.fingerprint === undefined
  ) {
    throw new Error('terminal_history_recovery_freeze_invalid')
  }
  return activeFreeze
}
