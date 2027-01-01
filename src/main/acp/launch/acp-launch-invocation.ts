import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { AntigravityChatAuthConfig } from '../../../shared/agent-accounts/antigravity/antigravity-chat-auth-config'
import type { AgentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { resolveCliCommand } from '../../../shared/shell/command-resolution/node-cli-command-resolution'
import {
  antigravityChatAuthEnvironment,
  launchAntigravityChatAuth
} from '../../antigravity/antigravity-chat-auth-environment'
import {
  assertStructuredAgentResolutionCurrent,
  resolveAgainAfterRefreshOnMissingProgram,
  type StructuredAgentCommand,
  type StructuredAgentCommandSettings,
  type StructuredAgentResolutionOperation
} from '../../native-chat/agent-launch/structured-agent-command-resolution'
import {
  overlayEnvironmentVariables,
  overlayLaunchEnvironment,
  readEnvironmentVariable
} from '../../../shared/shell/launch/environment-overlay'
import {
  OPENCODE_BACKGROUND_COMPACTION_MIN_VERSION,
  withOpenCodeBackgroundCompactionDisabled
} from '../../opencode/opencode-inline-config'
import { hasReachedAppVersion } from '../../../shared/app-lifecycle/identity/app-version'
import type { AcpLaunchSpec } from './acp-launch-contract'
import { acpLaunchSpecForAccount, resolveAcpLaunchCommand } from './acp-launch-command'
import { childEnvironmentView } from './acp-structured-launch-skill-roots'

export type AcpLaunchSettings = StructuredAgentCommandSettings &
  Partial<Pick<GlobalSettings, 'antigravityChatAuth'>>

export type AcpLaunchInvocationDeps = {
  operation?: StructuredAgentResolutionOperation
  /** Reread per acquisition. */
  resolveEnvironment: () => Promise<Record<string, string>>
  resolveLaunchEnv?: (agent: string) => Record<string, string>
  /** Reread per acquisition; absent uses the stock command. */
  resolveCommandSettings?: () => AcpLaunchSettings
  /** Optional environment refresh after a missing-program lookup. */
  refreshEnvironmentAfterMiss?: (askedAt: number) => Promise<void>
  /** Resolves relative PATH entries against the launch directory. */
  resolveWorkingDirectory?: () => Promise<string> | string
} & {
  resolveCommand?: typeof resolveCliCommand
  homePath?: string
  inheritedEnv?: NodeJS.ProcessEnv
  dataDirectory: string
}

/** What a launch runs, and the spec of the backend the account home pins. */
export type AcpLaunchInvocation = StructuredAgentCommand & {
  /** The managed release's version, when the launch runs one. */
  version?: string
  env: Record<string, string>
  envToDelete: string[]
  spec: AcpLaunchSpec
  antigravityChatAuth?: AntigravityChatAuthConfig
}

/** Resolve chats and probes consistently; optionally refresh once after a missing-program lookup. */
export function resolveAcpLaunchInvocation(
  spec: AcpLaunchSpec,
  accountHome: AgentSessionAccountHome,
  deps: AcpLaunchInvocationDeps
): Promise<AcpLaunchInvocation> {
  return resolveAgainAfterRefreshOnMissingProgram(
    () => readAcpLaunchInvocation(spec, accountHome, deps),
    deps.refreshEnvironmentAfterMiss,
    { env: ({ env }) => env, cwd: deps.resolveWorkingDirectory },
    deps.operation
  )
}

async function readAcpLaunchInvocation(
  agentSpec: AcpLaunchSpec,
  accountHome: AgentSessionAccountHome,
  deps: AcpLaunchInvocationDeps
): Promise<AcpLaunchInvocation> {
  const spec = acpLaunchSpecForAccount(agentSpec, accountHome)
  assertStructuredAgentResolutionCurrent(deps.operation)
  const base = await deps.resolveEnvironment()
  assertStructuredAgentResolutionCurrent(deps.operation)
  const env: Record<string, string> = await spec.account.environment(
    accountHome,
    overlayEnvironmentVariables(base, deps.resolveLaunchEnv?.(spec.agent), process.platform)
  )
  const commandSettings = deps.resolveCommandSettings?.()
  // Mio's account-type setting reaches only agy run on a home Mio owns.
  const antigravityChatAuth = launchAntigravityChatAuth(spec, commandSettings?.antigravityChatAuth)
  const envToDelete =
    spec.scrubEnvironment?.(env, deps.inheritedEnv ?? process.env, antigravityChatAuth) ?? []
  if (antigravityChatAuth) {
    Object.assign(env, await antigravityChatAuthEnvironment(antigravityChatAuth, env))
    assertStructuredAgentResolutionCurrent(deps.operation)
  }
  Object.assign(env, spec.env)
  const invocation = await resolveAcpLaunchCommand(spec, env, { ...deps, commandSettings }, 'async')
  return {
    ...invocation,
    env,
    envToDelete,
    spec,
    ...(antigravityChatAuth ? { antigravityChatAuth } : {})
  }
}

export function withOpenCodeBackgroundCompactionEnv(
  launched: { env: Record<string, string>; envToDelete: string[] },
  input: {
    agent: string
    version: string | null
    backgroundCompaction?: () => boolean
    inherited: NodeJS.ProcessEnv
  }
): { env: Record<string, string>; envToDelete: string[]; backgroundCompactionApplied?: boolean } {
  if (
    (input.agent !== 'opencode' && input.agent !== 'opencode2') ||
    !input.backgroundCompaction ||
    input.version === null ||
    !hasReachedAppVersion(input.version, OPENCODE_BACKGROUND_COMPACTION_MIN_VERSION)
  ) {
    return launched
  }
  if (input.backgroundCompaction()) {
    return { ...launched, backgroundCompactionApplied: true }
  }
  const existingContent = readEnvironmentVariable(
    childEnvironmentView(launched.env, input.inherited, launched.envToDelete),
    'OPENCODE_CONFIG_CONTENT',
    process.platform
  )
  const config = withOpenCodeBackgroundCompactionDisabled(existingContent)
  return config
    ? {
        ...overlayLaunchEnvironment(launched, process.platform, {
          OPENCODE_CONFIG_CONTENT: config
        }),
        backgroundCompactionApplied: false
      }
    : launched
}
