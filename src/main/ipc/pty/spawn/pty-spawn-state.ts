import type { StartupCwdFallback } from '../../../../shared/shell/launch/startup-cwd-fallback'
import type { CodexAccountSelectionTarget } from '../../../../shared/agent-accounts/codex/codex-selection-lane'
import type { TerminalMcpPaneLaunch } from '../../../mcp-servers/terminal/terminal-mcp-launch'
import type { PtyRegistrationClaim } from '../../../runtime/terminal/records/runtime-terminal-state-records'
import type { IPtyProvider, PtySpawnOptions } from '../../../providers/pty/provider-contract'
import type { PtySpawnResult } from '../../../providers/pty/spawn-result'
import type { CodexPaneHomeRoute } from '../../../codex/configuration/homes/codex-pane-account-registry-types'
import type { ClaudeRuntimeAuthPreparation } from '../../../claude-accounts/runtime-auth/runtime-auth-types'
import type { ResumeSpawnAdmission } from '../host-env/saved-resume-admission'
import type { StablePaneOwner } from '../pane/stable-owner'
import type { PaneSpawnReservation } from '../pane/spawn-reservation'
import { localProvider } from '../provider/registry'
import type { AdoptStablePaneResult } from '../ipc/spawn-types'
import type { PtySpawnSizeSeed } from './spawn-options-assembly'

export type PtySpawnState = {
  codexHomeLaunchStartedAt: Date | undefined
  codexHomeLaunchStartedSequence: number | undefined
  spawnRequestedAt: number
  reattachedCodexHomeRoutes: Map<string, CodexPaneHomeRoute | null>
  cwd: string | undefined
  prevalidatedCwd: string | undefined
  requestedCwd: string | undefined
  correctStartupCwd?: string
  startupCwdFallback: StartupCwdFallback | undefined
  paneSpawnReservationKey: string | null
  paneSpawnReservation: PaneSpawnReservation | null
  finishTerminalInstall: () => void
  result: PtySpawnResult
  stablePaneOwner: StablePaneOwner | null
  stablePaneBindingPersisted: boolean
  rejectedRegistrationCandidate: PtySpawnResult | null
  pendingRegistrationPtyId: string | null
  pendingRegistrationClaim?: PtyRegistrationClaim
  provedSnapshotSeq: number | undefined
  preparedProvisionalExecutionContext: boolean
  releaseWorktreeSpawn: (() => void) | undefined
  provider: IPtyProvider
  preAdoptedStablePane: AdoptStablePaneResult | null
  isClaudeLaunch: boolean
  claudeAuth: ClaudeRuntimeAuthPreparation | null
  terminalRuntimeOptions: {
    shellOverride?: string
    terminalWindowsWslDistro?: string | null
  }
  isDaemonHostSpawn: boolean
  ownsNewIncarnation: boolean
  effectiveSessionAppId: string | undefined
  expectedWslDistro: string | null
  wslHoldReadAnchor: number | undefined
  requestedAgentTeamsPath: string | undefined
  metadataLeafId: string | null
  metadataPaneKey: string | null
  codexSelectionTarget: CodexAccountSelectionTarget
  /** The host's verdict on the spawn's resume; a refused one starts the pane's plain shell. */
  resumeAdmission: ResumeSpawnAdmission | null
  launchCommand: string | undefined
  /** What the host's MCP server list gave the pane, recorded at commit. */
  terminalMcp?: TerminalMcpPaneLaunch | null
  env: Record<string, string> | undefined
  selectedCodexHomePath: string | null
  spawnOptions: PtySpawnOptions
  applyTeamRules?: (spawnOptions: PtySpawnOptions) => void
  skipCodexHomeEnv: boolean
  stripInheritedMioCodexHome: boolean
  codexResumeHomeSelected: boolean
  provisionalPtySize: PtySpawnSizeSeed | undefined
  preSpawnHiddenMarkId: string | null
}

export function createPtySpawnState(args: Pick<PtySpawnOptions, 'cols' | 'rows'>): PtySpawnState {
  return {
    codexHomeLaunchStartedAt: undefined,
    codexHomeLaunchStartedSequence: undefined,
    spawnRequestedAt: Date.now(),
    reattachedCodexHomeRoutes: new Map(),
    cwd: undefined,
    prevalidatedCwd: undefined,
    requestedCwd: undefined,
    startupCwdFallback: undefined,
    paneSpawnReservationKey: null,
    paneSpawnReservation: null,
    finishTerminalInstall: () => {},
    result: { id: '' },
    stablePaneOwner: null,
    stablePaneBindingPersisted: false,
    rejectedRegistrationCandidate: null,
    pendingRegistrationPtyId: null,
    provedSnapshotSeq: undefined,
    preparedProvisionalExecutionContext: false,
    releaseWorktreeSpawn: undefined,
    provider: localProvider,
    preAdoptedStablePane: null,
    isClaudeLaunch: false,
    claudeAuth: null,
    terminalRuntimeOptions: {},
    isDaemonHostSpawn: false,
    ownsNewIncarnation: false,
    effectiveSessionAppId: undefined,
    expectedWslDistro: null,
    wslHoldReadAnchor: undefined,
    requestedAgentTeamsPath: undefined,
    metadataLeafId: null,
    metadataPaneKey: null,
    codexSelectionTarget: { runtime: 'host' },
    resumeAdmission: null,
    launchCommand: undefined,
    env: undefined,
    selectedCodexHomePath: null,
    spawnOptions: { cols: args.cols, rows: args.rows },
    skipCodexHomeEnv: false,
    stripInheritedMioCodexHome: false,
    codexResumeHomeSelected: false,
    provisionalPtySize: undefined,
    preSpawnHiddenMarkId: null
  }
}
