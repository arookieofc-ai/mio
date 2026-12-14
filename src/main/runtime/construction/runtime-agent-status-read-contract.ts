import type { selectFreshExplicitAgentStatus } from '../workspaces/process-listing/runtime-hook-agent-row-selection'

import type { AgentStatusIpcPayload } from '../../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { TerminalAgent } from '../../../shared/agent-status/identity/terminal-agent'
import type { AgentStatus } from '../../../shared/agent-status/title/agent-title-core'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import type { RuntimePtyWorktreeRecord } from '../terminal/records/runtime-terminal-state-records'
import type { TuiIdleHookTurn } from '../terminal/wait/tui-idle-hook-lane'

export abstract class RuntimeAgentStatusReadContract {
  protected abstract readonly getAgentStatusSnapshotForPaneFn:
    | ((paneKey: string) => AgentStatusIpcPayload[])
    | null

  protected abstract readonly publicPaneStatusFn?: (
    paneKey: string,
    terminalHandle?: string | null
  ) => AgentStatusIpcPayload[]

  abstract readonly getAgentStatusSnapshotFn: (() => AgentStatusIpcPayload[]) | null

  protected abstract getPtyAgent(ptyId: string): TerminalAgent | null
  protected abstract getAdoptedPtyExplicitIdleStatus(
    pty: RuntimePtyWorktreeRecord
  ): AgentStatus | null
  protected abstract readTuiIdleHookTurnForPty(
    ptyId: string,
    agent: TuiAgent
  ): TuiIdleHookTurn | null

  protected abstract getFreshExplicitAgentStatusForHandle(
    handle: string,
    ptyId: string
  ): ReturnType<typeof selectFreshExplicitAgentStatus>
}
