import {
  isResumableTuiAgent,
  normalizeAgentProviderSession
} from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import { agentHookServer } from '../../../agent-hooks/server/agent-hook-server'
import { registerPty } from '../../../memory/pty-registry'
import {
  codexReattachedHomeRouteField,
  recordCodexPaneAccountForSpawn
} from '../host-env/codex-home'
import { recordTerminalMcpPaneForSpawn } from '../../../mcp-servers/terminal/terminal-mcp-panes'
import { commitAttachedPtySize } from '../delivery/attached-pty-size'
import { ptySizes } from '../delivery/visibility-state'
import { rememberPaneKeyForPty } from '../pane/key-state'
import { rendererSerializerReadiness } from '../pane/renderer-terminal-serializer-readiness'
import { seedTerminalRestoreRecordsFromSpawnResult } from '../pane/agent-session-owners'
import { seedResumeLaunchIdentityFromSpawn } from '../pane/resume-launch-identity'
import { recordAgentStartTelemetry } from '../pane/spawn-telemetry'
import type { PtySpawnOutcome } from './spawn-outcome'
import type { PtySpawnCommitInput } from './spawn-commit-assembly'

export function publishCommittedPtySpawn(input: PtySpawnCommitInput): PtySpawnOutcome {
  const { state } = input
  const { deps, args, result } = state
  const runtime = deps.runtime
  runtime?.noteTerminalSpawnCommit?.(
    { ...result, spawnRequestedAt: state.spawnRequestedAt },
    input.expectedSourceBinding
  )
  recordCodexPaneAccountForSpawn({
    ptyId: result.id,
    isDaemonHostSpawn: state.isDaemonHostSpawn,
    isReattach: result.isReattach === true,
    pinnedByResume: state.codexResumeHomeSelected,
    launchCodexHomePath: state.selectedCodexHomePath,
    target: state.codexSelectionTarget,
    settings: deps.getSettings?.()
  })
  recordTerminalMcpPaneForSpawn({
    ptyId: result.id,
    isReattach: result.isReattach === true,
    pane: state.terminalMcp
  })
  if (input.preAllocatedHandle && !state.stablePaneOwner?.handle) {
    runtime?.registerPreAllocatedHandleForPty(result.id, input.preAllocatedHandle)
  }
  // Admission must precede reflow: a replaced spawn cannot resize its successor's model.
  commitAttachedPtySize({
    result,
    requested: { cols: args.cols, rows: args.rows },
    cachedBeforeAttach: state.provisionalPtySize?.cachedBeforeAttach,
    reflowHeadlessTerminalToPtyGrid: runtime?.reflowHeadlessTerminalToPtyGrid?.bind(runtime)
  })
  if (state.effectiveSessionAppId !== undefined && state.effectiveSessionAppId !== result.id) {
    ptySizes.delete(state.effectiveSessionAppId)
  }
  rendererSerializerReadiness.beginIncarnation(result.id, result.isReattach === true)
  // Runtime list/read records remain main-owned even when renderer owns the emulator.
  seedTerminalRestoreRecordsFromSpawnResult(runtime, result)
  // Arm output detection from the launch command, matching renderer startup behavior.
  if (!state.stablePaneOwner) {
    runtime?.noteTerminalSpawnCommand?.(result.id, state.launchCommand ?? null)
  }
  // Emit agent_started only after confirmed spawn, with field validation at the telemetry boundary.
  if (args.telemetry && !state.stablePaneOwner) {
    recordAgentStartTelemetry(args.telemetry)
  }
  // Publish reverse pane lookup for hook titles and provider cleanup.
  const rememberedPaneKey = rememberPaneKeyForPty(
    result.id,
    input.paneKey,
    result.isReattach || result.agentSessionEnsure?.disposition === 'adopted'
  )
  if (
    rememberedPaneKey &&
    !result.isReattach &&
    result.agentSessionEnsure?.disposition !== 'adopted'
  ) {
    const providerSession =
      !input.resumeArgvDropped && normalizeAgentProviderSession(args.resumeProviderSession)
    agentHookServer.retireSleepingPaneOnSpawn(
      rememberedPaneKey,
      providerSession && isResumableTuiAgent(args.launchAgent)
        ? { agentType: args.launchAgent, providerSession }
        : undefined
    )
  }
  registerPty({
    ptyId: result.id,
    worktreeId: input.registration.worktreeId ?? null,
    sessionId: result.id,
    paneKey: rememberedPaneKey,
    pid:
      typeof result.pid === 'number' && Number.isFinite(result.pid) && result.pid > 0
        ? result.pid
        : null
  })
  // Rejected spawns must not leave a published resume identity.
  seedResumeLaunchIdentityFromSpawn({
    paneKey: input.paneKey,
    launchAgent: args.launchAgent,
    resumeProviderSession: args.resumeProviderSession,
    connectionId: args.connectionId,
    worktreeId: args.worktreeId,
    launchedAt: state.codexHomeLaunchStartedAt,
    resumeArgvDropped: input.resumeArgvDropped,
    result
  })
  // Inventory cannot infer background/reattached PTYs from mounted views.
  deps.sendPtySpawnedToRenderer(result.id)
  deps.options?.onCodexHomePtySpawned?.({
    id: result.id,
    codexHomePath: state.selectedCodexHomePath,
    startedAt: state.codexHomeLaunchStartedAt,
    startedSequence: state.codexHomeLaunchStartedSequence,
    ...codexReattachedHomeRouteField(
      state.reattachedCodexHomeRoutes,
      result.id,
      result.isReattach === true
    ),
    ...(result.isReattach === true
      ? { reattached: true }
      : input.codexLaunchEnv
        ? { launchEnv: input.codexLaunchEnv }
        : {})
  })
  return { kind: 'committed', result: input.response }
}
