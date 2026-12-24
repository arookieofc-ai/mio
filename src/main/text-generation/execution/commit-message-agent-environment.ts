import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import {
  isNativeCliAccountProvider,
  nativeCliHome
} from '../../../shared/agent-accounts/managed-account-types'
import { bindNativeCliHome } from '../../../shared/agent-launch/environment/native-cli-account-environment'
import { activeNativeCliHome } from '../../managed-data-accounts/service'
import { wslAccountLaunchEnvironment } from '../../managed-data-accounts/wsl-launch-environment'
import { applyClaudeEnvPatch } from '../../claude-accounts/runtime-auth/environment'
import { readShellStartupEnvVar } from '../../pty/shell-startup/shell-startup-env'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import {
  processEnvWithoutAgentSession,
  stripInheritedAgentSessionEnv
} from '../../../shared/agent-launch/startup/parent-agent-session-env'

export type CommitMessageAgentEnvironmentResolvers = {
  prepareForCodexLaunch?: (
    target?: CommitMessageAgentRuntimeTarget
  ) => string | null | Promise<string | null>
  prepareForClaudeLaunch?: (
    target?: CommitMessageAgentRuntimeTarget
  ) => Promise<ClaudeRuntimeAuthPreparation>
  /** The login-shell base env chats start from; a host-only source, never used for WSL. */
  resolveBaseEnvironment?: () => Promise<Record<string, string>>
}

export type CommitMessageAgentRuntimeTarget = {
  runtime?: 'host' | 'wsl'
  wslDistro?: string | null
}

function cloneProcessEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(processEnvWithoutAgentSession())) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  return env
}

// System-default routing strips only Mio-marked inherited CODEX_HOME overlays; preserve user overrides.
function withoutMioCodexHomeOverride(base: Record<string, string>): Record<string, string> {
  const env = { ...base }
  if (env.MIO_CODEX_HOME && env.CODEX_HOME === env.MIO_CODEX_HOME) {
    delete env.CODEX_HOME
  }
  delete env.MIO_CODEX_HOME
  return env
}

function readInheritedOrShellEnvVar(
  name: string,
  sourceName: string | undefined,
  base: Record<string, string> | undefined
): string | undefined {
  // Prefer saved overlay source, then chat login-shell base, over inherited Mio values.
  return (
    (sourceName ? process.env[sourceName] : undefined) ??
    base?.[name] ??
    process.env[name] ??
    readShellStartupEnvVar(name, process.env.HOME, process.env.SHELL)
  )
}

function prepareShellConfigDirEnv(
  agentId: string,
  base: Record<string, string> | undefined
): { ok: true; env?: NodeJS.ProcessEnv } | null {
  const configVar =
    agentId === 'opencode' || agentId === 'opencode2'
      ? 'OPENCODE_CONFIG_DIR'
      : agentId === 'pi' || agentId === 'omp'
        ? 'PI_CODING_AGENT_DIR'
        : isNativeCliAccountProvider(agentId)
          ? nativeCliHome[agentId]
          : null
  if (!configVar) {
    return null
  }
  // Pi/OMP share a binary config var but need distinct source shadows or nested legacy overlays restore the wrong agent directory.
  const sourceVar =
    agentId === 'opencode' || agentId === 'opencode2'
      ? 'MIO_OPENCODE_SOURCE_CONFIG_DIR'
      : agentId === 'pi'
        ? 'MIO_PI_SOURCE_AGENT_DIR'
        : agentId === 'omp'
          ? 'MIO_OMP_SOURCE_AGENT_DIR'
          : undefined

  const value = readInheritedOrShellEnvVar(configVar, sourceVar, base)
  if (!value) {
    return base ? { ok: true, env: base } : { ok: true }
  }

  // Recover GUI-missing auth/config exports while preferring original sources over nested PTY overlays.
  return { ok: true, env: { ...(base ?? cloneProcessEnv()), [configVar]: value } }
}

async function resolveHostBaseEnv(
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined,
  target?: CommitMessageAgentRuntimeTarget
): Promise<Record<string, string> | undefined> {
  if (target?.runtime === 'wsl' || !resolvers?.resolveBaseEnvironment) {
    return undefined
  }
  try {
    return { ...(await resolvers.resolveBaseEnvironment()) }
  } catch (error) {
    console.error('[commit-message] Failed to resolve the login-shell environment:', error)
    return undefined
  }
}

export async function prepareClaudeTextGenerationEnvironment(
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined,
  target?: CommitMessageAgentRuntimeTarget
): Promise<NodeJS.ProcessEnv> {
  const base = (await resolveHostBaseEnv(resolvers, target)) ?? cloneProcessEnv()
  stripInheritedAgentSessionEnv(base)
  if (!resolvers?.prepareForClaudeLaunch) {
    return base
  }
  const prepared = await resolvers.prepareForClaudeLaunch(target)
  return applyClaudeEnvPatch(base, prepared.envPatch)
}

function preparationFailure(error: unknown): { ok: false; error: string } {
  console.error('[commit-message] Failed to prepare agent environment:', error)
  return {
    ok: false,
    error: 'Failed to prepare the selected agent account for commit message generation.'
  }
}

type PreparedAgentEnv = { ok: true; env?: NodeJS.ProcessEnv } | { ok: false; error: string }

export async function prepareLocalCommitMessageAgentEnv(
  agentId: string,
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined,
  target?: CommitMessageAgentRuntimeTarget
): Promise<PreparedAgentEnv> {
  if (agentId === 'claude' || agentId === 'codex') {
    return prepareTextGenerationAccountEnv(agentId, resolvers, target)
  }
  // Host agents need shell proxies/tokens; WSL resolves them in the guest.
  const base = await resolveHostBaseEnv(resolvers, target)
  if (isNativeCliAccountProvider(agentId)) {
    try {
      if (target?.runtime === 'wsl') {
        const selected = await wslAccountLaunchEnvironment(agentId, undefined, target.wslDistro)
        return selected[nativeCliHome[agentId]]
          ? { ok: true, env: { ...selected, MIO_DATA_ACCOUNT_PROVIDER: agentId } }
          : { ok: true }
      }
      const home = activeNativeCliHome(agentId)
      if (home) {
        const env = base ?? cloneProcessEnv()
        stripInheritedAgentSessionEnv(env)
        bindNativeCliHome(env, agentId, home)
        return { ok: true, env }
      }
    } catch (error) {
      return preparationFailure(error)
    }
  }
  const shellConfigEnv = target?.runtime === 'wsl' ? null : prepareShellConfigDirEnv(agentId, base)
  if (shellConfigEnv) {
    return shellConfigEnv
  }
  if (!base) {
    return { ok: true }
  }
  stripInheritedAgentSessionEnv(base)
  return { ok: true, env: base }
}

export async function prepareTextGenerationAccountEnv(
  agentId: 'claude' | 'codex',
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined,
  target?: CommitMessageAgentRuntimeTarget
): Promise<PreparedAgentEnv> {
  if (agentId === 'claude') {
    try {
      return { ok: true, env: await prepareClaudeTextGenerationEnvironment(resolvers, target) }
    } catch (error) {
      return preparationFailure(error)
    }
  }
  if (!resolvers) {
    return { ok: true }
  }
  const hostBase = await resolveHostBaseEnv(resolvers, target)
  const base = hostBase ?? cloneProcessEnv()
  stripInheritedAgentSessionEnv(base)

  try {
    if (resolvers.prepareForCodexLaunch) {
      const codexHomePath = await resolvers.prepareForCodexLaunch(target)
      const wslCodexHome = codexHomePath ? parseWslUncPath(codexHomePath) : null
      if (target?.runtime === 'wsl') {
        const codexHomeForTarget = wslCodexHome?.linuxPath ?? null
        // Fallback still strips Mio overlays so system-default WSL cannot inherit managed CODEX_HOME.
        return {
          ok: true,
          env: codexHomeForTarget
            ? { ...withoutMioCodexHomeOverride(base), CODEX_HOME: codexHomeForTarget }
            : withoutMioCodexHomeOverride(base)
        }
      }
      if (codexHomePath && wslCodexHome) {
        // Host-binary generation cannot use a guest managed home without wsl.exe routing.
        return hostBase ? { ok: true, env: hostBase } : { ok: true }
      }
      return {
        ok: true,
        env: codexHomePath
          ? { ...base, CODEX_HOME: codexHomePath }
          : withoutMioCodexHomeOverride(base)
      }
    }
  } catch (error) {
    return preparationFailure(error)
  }

  return hostBase ? { ok: true, env: base } : { ok: true }
}
