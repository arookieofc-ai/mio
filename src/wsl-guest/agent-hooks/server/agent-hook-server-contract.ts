import type { AgentHookRelayEnvelope } from '../../../shared/agent-hook-listener/transport/agent-hook-relay'
import type { HookRootEvidenceReader } from '../../../shared/agent-hook-listener/presence/hook-process-root-evidence'

export type RelayHookForward = (envelope: AgentHookRelayEnvelope) => void

export type RelayHookServerOptions = {
  endpointDir: string
  // Default remote tag avoids main’s dev/prod mismatch warnings.
  env?: string
  // WSL passes the host token via WSLENV for unmodified hook clients; otherwise generate a UUID.
  token?: string
  // Prefer the Windows listener’s port for env-discovered WSL hooks; fall back to ephemeral if occupied.
  preferredPort?: number
  forward: RelayHookForward
  forwardClaudeAgentView?: (body: unknown) => Promise<unknown>
  /** Token captured from the successful host spawn; absent authority keeps the physical poster. */
  getAgentLaunchToken?: (paneKey: string) => string | undefined
  isPaneSurfaceRetired?: (paneKey: string) => boolean
  /** Reads this guest's process table when a hook tries to acquire a pane with no proven owner. */
  readHookRootEvidence?: HookRootEvidenceReader
}

export type RelayHookServerStartOptions = {
  publishEndpoint?: boolean
}
