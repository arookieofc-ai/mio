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
  resolveStructuredAgentCommandAsync,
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
import { acpLaunchSpecForAccount } from './acp-launch-command'
import { childEnvironmentView } from './acp-structured-launch-skill-roots'
import { resolveInstalledRuntimeReleaseAsync } from '../../node-runtime/managed-runtime-release-async'
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path'
import { homedir } from 'node:os'
import { realpath, stat } from 'node:fs/promises'
import { hasExplicitTuiLaunchCommand } from '../../../shared/agent-launch/startup/tui-agent-launch-command-override'
import type { ManagedRuntimePin } from '../../node-runtime/managed-runtime-release'
import { resolveGuestNativeProgramAsync } from '../../wsl/filesystem/wsl-guest-windows-drive-path'
import { managedAgentCommandFor } from '../../managed-agent-cli/managed-agent-cli-registry'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'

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
  const invocation = await resolveAcpLaunchCommandAsync(spec, env, {
    ...deps,
    commandSettings
  })
  return {
    ...invocation,
    env,
    envToDelete,
    spec,
    ...(antigravityChatAuth ? { antigravityChatAuth } : {})
  }
}

async function copyBesidePinnedMembersAsync(
  command: string,
  pin: ManagedRuntimePin | null
): Promise<string | null> {
  try {
    const real = await realpath(command)
    const members = pin && 'members' in pin ? pin.members : []
    for (const member of members) {
      const file = await stat(join(dirname(real), basename(member.path)))
      if (!file.isFile() || (process.platform !== 'win32' && (file.mode & 0o111) === 0)) {
        return null
      }
    }
    return real
  } catch {
    return null
  }
}

async function resolveAcpLaunchCommandAsync(
  spec: AcpLaunchSpec,
  env: Readonly<Record<string, string>>,
  options: AcpLaunchInvocationDeps & { commandSettings?: AcpLaunchSettings }
): Promise<StructuredAgentCommand & { version?: string }> {
  const homePath = env.HOME ?? env.USERPROFILE ?? options.homePath ?? homedir()
  const pathEnv = [env.PATH ?? env.Path, ...spec.installDirectories({ env, homePath })]
    .filter((entry): entry is string => Boolean(entry))
    .join(delimiter)
  const settings = spec.ignoreAgentCommandSetting ? {} : (options.commandSettings ?? {})
  const resolve = async (searchPath: string): Promise<StructuredAgentCommand> => {
    const resolved = hasExplicitTuiLaunchCommand(settings, spec.agent)
      ? await resolveStructuredAgentCommandAsync(spec.agent, settings, {
          pathEnv: searchPath,
          homePath
        })
      : {
          command: options.resolveCommand
            ? options.resolveCommand(spec.command, { pathEnv: searchPath, homePath })
            : await resolveStockCommandAsync(spec, searchPath, homePath),
          prefixArgs: []
        }
    return spec.commandSettingArgs
      ? { ...resolved, prefixArgs: spec.commandSettingArgs(resolved.prefixArgs) }
      : resolved
  }
  const { managedRuntime } = spec
  if (!managedRuntime || hasExplicitTuiLaunchCommand(settings, spec.agent)) {
    return resolve(pathEnv)
  }
  const pin = managedRuntime.pin()
  const root = options.dataDirectory && managedRuntime.root(options.dataDirectory)
  const release = root ? (await resolveInstalledRuntimeReleaseAsync(root, pin)).release : null
  if (release) {
    return { ...(await resolve(release.folder)), version: release.version }
  }
  const command = (await resolve(pathEnv)).command
  const pinned = command !== spec.command ? await copyBesidePinnedMembersAsync(command, pin) : null
  return { command: pinned || spec.command, prefixArgs: [] }
}

async function resolveStockCommandAsync(
  spec: AcpLaunchSpec,
  pathEnv: string,
  homePath: string
): Promise<string> {
  const resolved = await resolveGuestNativeProgramAsync(spec.command, { pathEnv, homePath })
  const managed =
    resolved === null || !isAbsolute(resolved) ? managedAgentCommandFor(spec.agent) : null
  if (managed) {
    return managed
  }
  if (resolved === null) {
    throw new AgentSessionPreSpawnError(
      `${spec.command} is installed only on Windows, not in WSL ${process.env.WSL_DISTRO_NAME ?? 'distro'}`,
      { reason: 'cliMissing' }
    )
  }
  return resolved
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
