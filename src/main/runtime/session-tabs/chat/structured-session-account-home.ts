import { chatWorkingDirectory } from '../../../ssh/direct/direct-ssh-chat'
import { launchAccountFencedError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import type {
  NamedAccountAttempt,
  NamedCodexLaunch
} from '../../agent-session/launch/structured-agent-account-route'
import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { structuredAgentRuntimeMetadata } from '../../agent-session/installation/structured-agent-runtime-metadata'
import { getProfileUserDataPath } from '../../../mio-profiles/profile-storage-paths'
import { resolveHostStructuredAgentLaunchEnvironment } from '../../agent-session/launch/structured-agent-launch-support'
import { agentWorkspaceTrustDecisionForWorkspace } from '../../../agent-launch/trust/agent-workspace-trust-spawn'
import { MioRuntimeWithStructuredSessionCliWriterHost } from './structured-session-cli-writer-host'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'

export abstract class MioRuntimeWithStructuredSessionAccountHome extends MioRuntimeWithStructuredSessionCliWriterHost {
  /** Resolve account home through this host's agent registration; null means unregistered and create refuses. */
  protected structuredAgentAccountHomeResolver(
    agent: StructuredAgentId,
    worktree: string,
    purpose: 'launch' | 'read' | 'identity' | 'catalog',
    hostLaunchDirectory?: string,
    named?: NamedCodexLaunch,
    account?: NamedAccountAttempt,
    accountFence?: AgentSessionAccountHome
  ) {
    const registration = structuredAgentRuntimeMetadata(agent)
    if (!registration) {
      return null
    }
    return async ({ launchEnv, location }, permissionMode?: string) =>
      registration.resolveAccountHome(
        {
          launchEnv,
          location: location ?? null,
          purpose,
          ...(account !== undefined ? { account } : {}),
          ...(accountFence ? { accountFence } : {}),
          ...(permissionMode ? { permissionMode } : {}),
          workspacePath:
            purpose === 'launch'
              ? async () =>
                  hostLaunchDirectory ??
                  (await chatWorkingDirectory(await this.resolveRuntimeFileTarget(worktree)))
              : null
        },
        {
          getClaudeConfigDirectory: (target) => this.accounts.getClaudeConfigDirectory(target),
          prepareCodexLaunchHome: named
            ? (input) => {
                if (!this.prepareCodexStructuredLaunchFn || !named.targetAccount.current()) {
                  throw launchAccountFencedError()
                }
                return this.prepareCodexStructuredLaunchFn({ ...input, ...named })
              }
            : this.prepareCodexStructuredLaunchFn,
          readCodexLaunchHome: this.resolveCodexStructuredLaunchHomeFn,
          workspaceTrustSettings: () => this.requireStore().getSettings(),
          workspaceTrustRepoDecision: (launchLocation) =>
            launchLocation?.workspaceKind === 'folder'
              ? undefined
              : agentWorkspaceTrustDecisionForWorkspace(
                  launchLocation?.workspaceId,
                  this.requireStore()
                ),
          // The chat host's own state root (ensureStructuredAgentSessionHost).
          stateDirectory: getProfileUserDataPath(),
          hostLaunchEnvironment: (agent) =>
            resolveHostStructuredAgentLaunchEnvironment(agent, this.requireStore().getSettings()),
          hostSettings: () => this.requireStore().getSettings()
        }
      )
  }

  /** Resolve catalog account home through the same host create-intent resolver when no session record exists. */
  async resolveStructuredAgentAccountHome(
    agent: StructuredAgentId,
    purpose: 'read' | 'catalog' = 'read'
  ): Promise<AgentSessionAccountHome> {
    const resolveAccountHome = this.structuredAgentAccountHomeResolver(agent, '', purpose)
    if (!resolveAccountHome) {
      throw agentSessionRefusalError('structured_agent_session_unsupported', {
        reason: 'hostUnsupported'
      })
    }
    // A read, not a launch: only the account push is awaited, never a folder refresh.
    await this.accounts.prepareHostAgentLaunch(null)
    const launchEnv = this.structuredAgentLaunchEnv(agent, this.requireStore().getSettings())
    return resolveAccountHome({ launchEnv, location: null })
  }

  async resolveStructuredAgentSwitchAccountHome(
    provider: StructuredAgentId,
    record: AgentSessionRecord,
    permissionMode?: string
  ): Promise<AgentSessionAccountHome> {
    const resolve = this.structuredAgentAccountHomeResolver(
      provider,
      `id:${record.location.workspaceId}`,
      'launch',
      record.launchDirectory
    )
    if (!resolve) {
      throw new Error('Target agent is unavailable')
    }
    await this.accounts.prepareHostAgentLaunch(provider)
    const launchEnv = this.structuredAgentLaunchEnv(provider, this.requireStore().getSettings())
    return resolve({ launchEnv, location: record.location }, permissionMode)
  }

  /** The account home a start of this chat would launch under now, read without side effects; null
   *  for an agent whose chats keep the account they were created on. `identity` names it before its
   *  folder exists; the default read checks availability. */
  async resolveStructuredAgentLaunchAccountHome(
    record: AgentSessionRecord,
    purpose: 'read' | 'identity' = 'read'
  ): Promise<AgentSessionAccountHome | null> {
    const { provider, location } = record
    const metadata = structuredAgentRuntimeMetadata(provider)
    // A chat with no conversation yet starts wherever the selection now points (its catalog read).
    const beforeFirstTurn =
      metadata?.followsSelectionBeforeFirstTurn === true && record.providerHandleChain.length === 0
    if (!metadata?.launchFollowsSelection?.() && !beforeFirstTurn) {
      return null
    }
    const read = this.structuredAgentAccountHomeResolver(
      provider,
      '',
      beforeFirstTurn ? 'catalog' : purpose
    )
    const launchEnv = this.structuredAgentLaunchEnv(provider, this.requireStore().getSettings())
    return (await read?.({ launchEnv, location })) ?? null
  }

  /** The same account, prepared for a start in `launchDirectory` as a create prepares it. */
  async prepareStructuredAgentLaunchAccountHome(
    record: AgentSessionRecord,
    launchDirectory: string,
    named?: NamedCodexLaunch,
    accountFence?: AgentSessionAccountHome
  ): Promise<AgentSessionAccountHome | null> {
    const { provider, location } = record
    if (accountFence) {
      // The original launch has already prepared these files. Only read the current selection.
      if (named || provider !== 'codex' || location.wslDistro !== null) {
        throw launchAccountFencedError()
      }
      return this.resolveStructuredAgentLaunchAccountHome(record, 'identity')
    }
    if (
      named &&
      (provider !== 'codex' || location.wslDistro !== null || !named.targetAccount.current())
    ) {
      throw launchAccountFencedError()
    }
    if (!structuredAgentRuntimeMetadata(provider)?.launchFollowsSelection?.()) {
      return null
    }
    const prepare = this.structuredAgentAccountHomeResolver(
      provider,
      '',
      'launch',
      launchDirectory,
      named
    )
    if (!named) {
      await this.accounts.prepareHostAgentLaunch(provider)
    }
    const launchEnv = this.structuredAgentLaunchEnv(provider, this.requireStore().getSettings())
    return (await prepare?.({ launchEnv, location })) ?? null
  }
}
