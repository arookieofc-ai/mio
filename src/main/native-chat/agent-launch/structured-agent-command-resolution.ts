import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import { delimiter, isAbsolute, posix, resolve as resolvePath, win32 } from 'node:path'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import {
  runCliFsReadsAsync,
  runCliFsReadsSync,
  type CliFsReads
} from '../../../shared/shell/command-resolution/cli-fs-reads'
import {
  executableCommandLookup,
  expandHomeArgs,
  isSpawnableCommand,
  resolveCliCommand,
  type ResolveCommandOptions
} from '../../../shared/shell/command-resolution/node-cli-command-resolution'
import { allowedAgentCommandPlan } from '../../../shared/agent-launch/startup/allowed-agent-command-plan'
import { hasExplicitTuiLaunchCommand } from '../../../shared/agent-launch/startup/tui-agent-launch-command-override'
import '../agent-session-wire/providers/structured-agent-session-adapter'
import {
  providerDiagnostic,
  withProviderDiagnostic
} from '../../../shared/agent-session/failures/agent-session-failure'
import {
  AgentSessionPreSpawnError,
  isAgentSessionPreSpawnError
} from '../agent-session-wire/providers/structured-agent-session-adapter-errors'
import {
  guestNativePathEnv,
  readGuestWindowsDriveMounts,
  readGuestWindowsDriveMountsAsync,
  resolveGuestNativeProgram,
  resolveGuestNativeProgramAsync
} from '../../wsl/filesystem/wsl-guest-windows-drive-path'
import { managedAgentCommandFor } from '../../managed-agent-cli/managed-agent-cli-registry'

export type StructuredAgentResolutionOperation = {
  deadline?: number
  current?: () => boolean
  signal?: AbortSignal
}

export function assertStructuredAgentResolutionCurrent(
  operation?: StructuredAgentResolutionOperation
): void {
  operation?.signal?.throwIfAborted()
  if (
    operation?.current?.() === false ||
    (operation?.deadline !== undefined && Date.now() >= operation.deadline)
  ) {
    throw new Error('Agent resolution operation ended')
  }
}

/** `antigravityChatAuth` picks the home a host backend launches agy in. */
export type StructuredAgentCommandSettings = Partial<
  Pick<GlobalSettings, 'agentCmdOverrides' | 'agentDefaultEnv' | 'antigravityChatAuth'>
>
type CommandSettings = StructuredAgentCommandSettings

export type StructuredAgentCommand = {
  command: string
  prefixArgs: string[]
  /** The name of the program the user's Command runs, never its arguments; absent for the stock CLI. */
  configuredProgram?: string
}

function stockAgentCommand(
  agent: TuiAgent,
  command: string,
  resolved: string | null
): StructuredAgentCommand {
  // The user's own install wins; Mio's copy serves hosts that have none.
  const managed = resolved === null || !isAbsolute(resolved) ? managedAgentCommandFor(agent) : null
  if (managed) {
    return { command: managed, prefixArgs: [] }
  }
  if (resolved === null) {
    throw new AgentSessionPreSpawnError(
      `${command} is installed only on Windows, not in WSL ${process.env.WSL_DISTRO_NAME ?? 'distro'}`,
      { reason: 'cliMissing' }
    )
  }
  return { command: resolved, prefixArgs: [] }
}

/** An invalid explicit command must refuse instead of launching the stock CLI. */
function* overrideCommandLookup(
  agent: TuiAgent,
  settings: CommandSettings,
  options: ResolveCommandOptions,
  mounts: readonly string[]
): CliFsReads<StructuredAgentCommand> {
  const platform = options.platform ?? process.platform
  const plan = allowedAgentCommandPlan(agent, settings, platform)
  const overlay = settings.agentDefaultEnv?.[agent]
  const command = plan
    ? yield* executableCommandLookup(plan.program, {
        ...options,
        pathEnv: guestNativePathEnv(options.pathEnv ?? overlay?.PATH ?? overlay?.Path, mounts)
      })
    : null
  if (!plan || !command || !isSpawnableCommand(platform, command)) {
    const refusal = new AgentSessionPreSpawnError(
      `the ${agent} Command setting is not a runnable program`,
      { reason: 'agentCommandNotRunnable' }
    )
    // Shell syntax keeps the general sentence, which says how to fix it; only a name not found is named.
    throw plan && !command
      ? withProviderDiagnostic(
          refusal,
          providerDiagnostic(`'${plan.program}' isn't a program Mio can find`, 'person')
        )
      : refusal
  }
  return {
    command,
    prefixArgs: expandHomeArgs(plan.prefixArgs, options.homePath),
    configuredProgram: (platform === 'win32' ? win32 : posix).basename(plan.program)
  }
}

export function resolveStructuredAgentCommand(
  agent: TuiAgent,
  settings: CommandSettings,
  options: ResolveCommandOptions = {},
  stock: { command?: string; resolve?: typeof resolveCliCommand } = {}
): StructuredAgentCommand {
  if (hasExplicitTuiLaunchCommand(settings, agent)) {
    return runCliFsReadsSync(
      overrideCommandLookup(agent, settings, options, readGuestWindowsDriveMounts())
    )
  }
  const command = stock.command ?? agent
  return stockAgentCommand(
    agent,
    command,
    resolveGuestNativeProgram(command, options, stock.resolve)
  )
}

export async function resolveStructuredAgentCommandAsync(
  agent: TuiAgent,
  settings: CommandSettings,
  options: ResolveCommandOptions = {},
  command: string = agent
): Promise<StructuredAgentCommand> {
  if (hasExplicitTuiLaunchCommand(settings, agent)) {
    const mounts = await readGuestWindowsDriveMountsAsync()
    return runCliFsReadsAsync(overrideCommandLookup(agent, settings, options, mounts))
  }
  return stockAgentCommand(agent, command, await resolveGuestNativeProgramAsync(command, options))
}

export type ProgramSearch<T> = {
  signal?: AbortSignal
  env: (resolved: T) => NodeJS.ProcessEnv | undefined
  cwd?: () => Promise<string> | string
}

/** Bare names may resolve only at spawn through a relative PATH entry under the launch cwd. */
async function foundNothing<T extends { command: string }>(
  resolved: T,
  search: ProgramSearch<T>,
  operation?: StructuredAgentResolutionOperation
): Promise<boolean> {
  if (isAbsolute(resolved.command) || /[\\/]/.test(resolved.command)) {
    return false
  }
  const env = search.env(resolved)
  const relative = (env?.PATH ?? env?.Path ?? '')
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry && !isAbsolute(entry))
  if (relative.length === 0) {
    return true
  }
  const from =
    (await waitForPromiseWithSignal(Promise.resolve(search.cwd?.()), search.signal)) ??
    process.cwd()
  assertStructuredAgentResolutionCurrent(operation)
  const found = resolveCliCommand(resolved.command, {
    pathEnv: relative.map((entry) => resolvePath(from, entry)).join(delimiter),
    homePath: env?.HOME ?? env?.USERPROFILE
  })
  return !isAbsolute(found)
}

/** On a miss, await a shell refresh started after this lookup and retry once; found programs never wait. */
export async function resolveAgainAfterRefreshOnMissingProgram<T extends { command: string }>(
  resolve: () => Promise<T>,
  refreshAfterMiss: ((askedAt: number) => Promise<void>) | undefined,
  search: ProgramSearch<T>,
  operation?: StructuredAgentResolutionOperation
): Promise<T> {
  assertStructuredAgentResolutionCurrent(operation)
  if (!refreshAfterMiss) {
    return waitForPromiseWithSignal(resolve(), search.signal)
  }
  const askedAt = Date.now()
  try {
    const resolved = await waitForPromiseWithSignal(resolve(), search.signal)
    assertStructuredAgentResolutionCurrent(operation)
    const missing = await foundNothing(resolved, search, operation)
    assertStructuredAgentResolutionCurrent(operation)
    if (!missing) {
      return resolved
    }
  } catch (error) {
    // cliMissing: only a Windows copy was found; a refreshed shell may now show a WSL install.
    if (
      !isAgentSessionPreSpawnError(error) ||
      (error.reason !== 'agentCommandNotRunnable' && error.reason !== 'cliMissing')
    ) {
      throw error
    }
  }
  assertStructuredAgentResolutionCurrent(operation)
  search.signal?.throwIfAborted()
  await waitForPromiseWithSignal(refreshAfterMiss(askedAt), search.signal)
  search.signal?.throwIfAborted()
  assertStructuredAgentResolutionCurrent(operation)
  return waitForPromiseWithSignal(resolve(), search.signal)
}
