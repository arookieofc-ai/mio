import type {
  AgentProviderSessionMetadata,
  SleepingAgentLaunchConfig
} from '../../agent-session/lifecycle/agent-session-resume'
import type { StartupCommandDelivery } from '../../agent-launch/startup/codex-startup-delivery'
import type { TuiAgent } from '../../agent-launch/catalog/tui-agent'
import type { AgentLaunchTabViewerRule } from '../../agent-launch/contracts/agent-launch-tab-publication'
import type { TerminalPaneSplitSource } from '../../feature-education/feature-education-telemetry'

export type RuntimeTerminalPresentation = 'background' | 'focused'

type RuntimeTerminalOpenOptions = {
  afterTabId?: string
  targetGroupId?: string
  cwd?: string
  launchConfig?: SleepingAgentLaunchConfig
  launchToken?: string
  launchAgent?: TuiAgent
  /** Options `command` applies; the window spawns with them so paired phones can show them. */
  sessionOptions?: Record<string, string | boolean>
  viewMode?: 'terminal' | 'chat'
  activate?: boolean
  presentation?: RuntimeTerminalPresentation
  surfaceOwner?: false
  /** Windows shell the created tab spawns AS, instead of the host default. */
  shellOverride?: string
}

export type RuntimeTerminalAttachOptions = RuntimeTerminalOpenOptions & {
  focus?: boolean
  agentLaunchViewer?: AgentLaunchTabViewerRule
  tabId?: string
  leafId?: string
  splitFromLeafId?: string
  splitDirection?: 'horizontal' | 'vertical'
  splitTelemetrySource?: TerminalPaneSplitSource
}

type RuntimeTerminalCreateBaseRequestPayload = RuntimeTerminalOpenOptions & {
  requestId: string
  worktreeId?: string
  command?: string
  env?: Record<string, string>
  envToDelete?: string[]
  resumeProviderSession?: AgentProviderSessionMetadata
  trustWorktreeId?: string
  startupCommandDelivery?: StartupCommandDelivery
  title?: string
}

export type RuntimeTerminalCreateRequestPayload =
  | (RuntimeTerminalCreateBaseRequestPayload & { source?: undefined })
  | (RuntimeTerminalCreateBaseRequestPayload & {
      worktreeId: string
      source: 'runtime-session'
    })
