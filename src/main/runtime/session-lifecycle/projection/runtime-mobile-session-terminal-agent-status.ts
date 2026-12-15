import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import { normalizeCompatibleAgentStatusEntryForOwner } from '../../../../shared/agent-status/title/agent-title-owner'
import type { RuntimeMobileSessionTerminalTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import { terminalTitleBlocksExplicitAgentStatus } from '../../workspaces/process-listing/runtime-worktree-status-projection'
import type { RuntimePtyWorktreeRecord } from '../../terminal/records/runtime-terminal-state-records'
import {
  demoteRuntimeMobileAgentStatus,
  renewRuntimeMobileAgentStatusFromPtyTitle
} from './runtime-mobile-agent-status-projection'
import type { RuntimeMobileSessionProjectionHost } from './runtime-mobile-session-projection-contract'

type OwnerAgent = Parameters<typeof normalizeCompatibleAgentStatusEntryForOwner>[1]
type OwnerOptions = Parameters<typeof normalizeCompatibleAgentStatusEntryForOwner>[2]
type HostProjection = ReturnType<RuntimeMobileSessionProjectionHost['buildPtyStatus']>

export function resolveRuntimeMobileTerminalAgentStatus(args: {
  tabStatus: RuntimeMobileSessionTerminalTab['agentStatus']
  resolvedHostProjection: HostProjection | null
  ownerAgent: OwnerAgent
  ownerOptions: OwnerOptions
  hookProviderSession: AgentStatusEntry['providerSession'] | null | undefined
  statusPty: RuntimePtyWorktreeRecord | null
  liveTitleEvidence: string | null
}): { agentStatus: AgentStatusEntry } | null {
  const {
    tabStatus,
    resolvedHostProjection,
    ownerAgent,
    ownerOptions,
    hookProviderSession,
    statusPty,
    liveTitleEvidence
  } = args
  const normalizedTabAgentStatus = resolvedHostProjection
    ? resolvedHostProjection.agentStatus
      ? {
          ...resolvedHostProjection.agentStatus,
          // The hook-built projection passes a null handle and omits orchestration; paired clients nest workers by the renderer row's.
          ...(tabStatus?.terminalHandle ? { terminalHandle: tabStatus.terminalHandle } : {}),
          ...(tabStatus?.orchestration ? { orchestration: tabStatus.orchestration } : {}),
          updatedAt: Math.max(
            resolvedHostProjection.agentStatus.updatedAt,
            tabStatus?.updatedAt ?? 0
          )
        }
      : null
    : renewRuntimeMobileAgentStatusFromPtyTitle(
        tabStatus
          ? normalizeCompatibleAgentStatusEntryForOwner(
              {
                ...tabStatus,
                ...(hookProviderSession ? { providerSession: hookProviderSession } : {})
              },
              ownerAgent,
              ownerOptions
            )
          : null,
        statusPty,
        { preserveQuestionUnderShellTitle: true }
      )
  // Live prompt/tool status must survive non-agent titles or interactivePrompt disappears.
  const hasLiveAgentSignal =
    normalizedTabAgentStatus?.interactivePrompt != null ||
    normalizedTabAgentStatus?.toolName != null
  // A title renew already dated against the hook (e.g. ConPTY's spawn-time shell title) cannot re-demote it (#32467).
  const hookOutlivedAdjudicatedTitle =
    normalizedTabAgentStatus?.state !== 'done' &&
    statusPty?.lastOscTitleEpochMs != null &&
    liveTitleEvidence === (statusPty.lastOscTitle?.trim() || null)
  // Only shell/management proves release; neutral Terminal/editor/cwd titles cannot justify done that fights clients' live status.
  const keepFullAgentStatus =
    normalizedTabAgentStatus &&
    (hookOutlivedAdjudicatedTitle ||
      !terminalTitleBlocksExplicitAgentStatus(liveTitleEvidence) ||
      hasLiveAgentSignal)
  return keepFullAgentStatus
    ? { agentStatus: normalizedTabAgentStatus }
    : // Idle titles drop stale working spinners but retain transcript identity for native chat.
      normalizedTabAgentStatus?.agentType != null
      ? {
          agentStatus: demoteRuntimeMobileAgentStatus(normalizedTabAgentStatus, statusPty)
        }
      : null
}
