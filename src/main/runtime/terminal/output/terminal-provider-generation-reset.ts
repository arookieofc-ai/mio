import type {
  RuntimeLeafRecord,
  RuntimePtyWorktreeRecord
} from '../records/runtime-terminal-state-records'

export function resetTerminalProviderGenerationRecords(
  pty: RuntimePtyWorktreeRecord | undefined,
  leaves: readonly RuntimeLeafRecord[]
): void {
  if (pty) {
    pty.lastOscTitle = null
    pty.lastOscTitleAt = null
    pty.lastOscTitleEpochMs = null
    pty.titleDisplayClear = null
    pty.lastAgentStatus = null
    // Why: the prior process's first-party status would otherwise veto idle for its
    // replacement — a stale `working` keeps tui-idle unresolved on the new generation.
    pty.lastExplicitAgentStatus = null
    // Why: the prior process's live frames say nothing about the replacement,
    // so the seed a same-id restore applies must not inherit its authority.
    pty.lastAgentStatusObservedLive = false
    pty.lastAgentStatusStartedAtEpochMs = null
    pty.lastAgentStatusWorkingStartedAtEpochMs = null
    pty.lastAgentStatusEndedTurn = false
    const resetAtEpochMs = Date.now()
    pty.lastAgentStatusRichInvalidatedAtEpochMs = resetAtEpochMs
    pty.providerGenerationResetAtEpochMs = resetAtEpochMs
    pty.managementTitle = null
    pty.managementTitleAt = null
    pty.waitBlockedAt = null
    pty.tailWaitState = undefined
    pty.commandPaint = undefined
  }
  for (const leaf of leaves) {
    leaf.lastOscTitle = null
    leaf.lastOscTitleAt = null
    leaf.lastAgentStatus = null
    leaf.lastAgentStatusObservedLive = false
    leaf.waitBlockedAt = null
    leaf.tailWaitState = undefined
  }
}
