import { access, constants } from 'node:fs/promises'
import {
  assertStructuredAgentResolutionCurrent,
  type StructuredAgentResolutionOperation
} from '../../native-chat/agent-launch/structured-agent-command-resolution'
import { onAgentsRefreshedOnHost } from '../../preflight/agents-refreshed-on-host'
import { onAgentCliUpdateFinished } from '../../agent-cli-update/agent-cli-update-events'
import { onManagedRuntimeReleasesChanged } from '../../node-runtime/managed-runtime-installation'
import { InFlightPromiseDedupe } from '../../../shared/concurrency/in-flight-promise-dedupe'
import { setBoundedScopeCacheEntry } from '../../../shared/native-chat/input/composer/native-chat-scope-cache'
import {
  compareAppVersions,
  parseCliVersion
} from '../../../shared/app-lifecycle/identity/app-version'
import { runProcess } from '@mio/process-host'
import { agentCliMinimumVersion } from './agent-cli-minimum-version'
import { isPermissionError } from '../../filesystem/permission-errors'
import type { ProcessSpec } from '@mio/process-host/process-spec'

function warnRefused(program: string, why: string, output = ''): void {
  const said = output.trim().replace(/\s+/g, ' ').slice(0, 200)
  console.warn(`[agent-cli-version] ${program} --version: ${why}${said ? `: ${said}` : ''}`)
}

/** Unknown versions permit launch; missing means the program never started; cwdAccessDenied, that it could not enter its cwd. */
export type AgentCliVersionCheck =
  | { status: 'ready'; version: string }
  | { status: 'tooOld'; version: string; minimumVersion: string }
  | { status: 'unknown' | 'missing' | 'cwdAccessDenied'; version: null }

export type AgentCliVersionInput = Pick<ProcessSpec, 'program' | 'cwd' | 'env'> & {
  operation?: StructuredAgentResolutionOperation
  timeoutMs?: number | null
  prefixArgs?: readonly string[]
}

type AgentCliVersionRead = {
  version: string | null
  started?: false
  cwdAccessDenied?: true
}

type AgentCliVersionProbe = AgentCliVersionRead & {
  /** ENOENT spawn: the program is not installed for this invocation. */
  notInstalled?: true
}

export type AgentCliVersionReader = (input: AgentCliVersionInput) => Promise<AgentCliVersionRead>

export async function checkAgentCliVersion(
  input: AgentCliVersionInput,
  minimumVersions: readonly string[],
  read: AgentCliVersionReader = readAgentCliVersion
): Promise<AgentCliVersionCheck> {
  const { version, started, cwdAccessDenied } = await read(input)
  if (version === null) {
    if (cwdAccessDenied) {
      return { status: 'cwdAccessDenied', version: null }
    }
    return { status: started === false ? 'missing' : 'unknown', version: null }
  }
  const minimumVersion = agentCliMinimumVersion(version, minimumVersions)
  if (minimumVersion !== null && compareAppVersions(version, minimumVersion) < 0) {
    warnRefused(input.program, `${version} is older than ${minimumVersion}`)
    return { status: 'tooOld', version, minimumVersion }
  }
  console.info(`[agent-cli-version] ${input.program} --version: ${version} is supported`)
  return { status: 'ready', version }
}

export function launchableRelease(check: AgentCliVersionCheck): boolean {
  return check.status === 'ready' || check.status === 'unknown'
}

/** A spawn's chdir runs before exec, so a denied spawn in an unsearchable cwd is the folder's fault. */
async function cwdDenied(cwd: string | undefined, spawnError: unknown): Promise<boolean> {
  if (!cwd || !isPermissionError(spawnError)) {
    return false
  }
  return access(cwd, constants.X_OK).then(() => false, isPermissionError)
}

export async function readAgentCliVersion(
  input: AgentCliVersionInput,
  parseVersion: typeof parseCliVersion = parseCliVersion
): Promise<AgentCliVersionRead> {
  // Custom parsers answer in ways the shared cache cannot key; never let them join its flights.
  if (parseVersion !== parseCliVersion) {
    return withoutInternalRead(await readAgentCliVersionUncached(input, parseVersion))
  }
  const key = versionCacheKey(input)
  const cached = versionCache.get(key)
  if (cached && cached.expiresAt > Date.now()) {
    assertStructuredAgentResolutionCurrent(input.operation)
    return withoutInternalRead(cached.result)
  }
  const result = await versionProbeInFlight.run(key, () =>
    cacheVersionRead(input, parseVersion, key)
  )
  assertStructuredAgentResolutionCurrent(input.operation)
  return withoutInternalRead(result)
}

async function cacheVersionRead(
  input: AgentCliVersionInput,
  parseVersion: typeof parseCliVersion,
  key: string
): Promise<AgentCliVersionProbe> {
  const startedIn = versionCacheGeneration
  const result = await readAgentCliVersionUncached(input, parseVersion)
  if (startedIn !== versionCacheGeneration) {
    return result
  }
  const ttl =
    result.version !== null
      ? AGENT_CLI_VERSION_CACHE_TTL_MS
      : result.notInstalled && !result.cwdAccessDenied
        ? AGENT_CLI_VERSION_MISSING_TTL_MS
        : 0
  if (ttl > 0) {
    setBoundedScopeCacheEntry(
      versionCache,
      key,
      { result, expiresAt: Date.now() + ttl },
      AGENT_CLI_VERSION_CACHE_LIMIT
    )
  }
  return result
}

function withoutInternalRead(result: AgentCliVersionProbe): AgentCliVersionRead {
  if (!result.notInstalled) {
    return result
  }
  const { notInstalled: _, ...read } = result
  return read
}

async function readAgentCliVersionUncached(
  input: AgentCliVersionInput,
  parseVersion: typeof parseCliVersion
): Promise<AgentCliVersionProbe> {
  const { prefixArgs = [], operation, timeoutMs = 5_000, ...launch } = input
  assertStructuredAgentResolutionCurrent(operation)
  let result
  try {
    result = await runProcess({
      ...launch,
      args: [...prefixArgs, '--version'],
      terminationBarrier: true,
      signal: operation?.signal,
      timeoutMs:
        timeoutMs === null
          ? null
          : Math.max(
              1,
              Math.min(
                timeoutMs,
                operation?.deadline === undefined ? Infinity : operation.deadline - Date.now()
              )
            ),
      maxOutputBytes: 4_096,
      killOnOutputLimit: true
    })
  } catch (error) {
    const cwdAccessDenied = await cwdDenied(launch.cwd, error)
    assertStructuredAgentResolutionCurrent(operation)
    if (cwdAccessDenied) {
      warnRefused(input.program, `cannot enter its working directory (${String(error)})`)
      return { version: null, started: false, cwdAccessDenied }
    }
    warnRefused(input.program, `did not start (${String(error)})`)
    return {
      version: null,
      started: false,
      ...(isMissingProgram(error) ? { notInstalled: true } : {})
    }
  }
  assertStructuredAgentResolutionCurrent(operation)
  const output = `${result.stdout}\n${result.stderr}`
  if (result.timedOut || result.outputTruncated || result.code !== 0) {
    const why = result.timedOut
      ? 'timed out'
      : result.outputTruncated
        ? 'printed too much'
        : `exited ${result.code ?? result.signal}`
    warnRefused(input.program, why, output)
    return { version: null }
  }
  const version = parseVersion(output)
  if (version === null) {
    warnRefused(input.program, 'printed no version', output)
    return { version: null }
  }
  return { version }
}

type AgentCliVersionCacheEntry = { result: AgentCliVersionProbe; expiresAt: number }

// Version answers are install-stable; spawning `--version` is the expensive part either way.
const AGENT_CLI_VERSION_CACHE_TTL_MS = 60_000
// A missing CLI is remembered briefly so bursts do not re-spawn it, while installs still land soon.
const AGENT_CLI_VERSION_MISSING_TTL_MS = 30_000
const AGENT_CLI_VERSION_CACHE_LIMIT = 32

const versionCache = new Map<string, AgentCliVersionCacheEntry>()
// A `--version` spawn may outlive the default 30s dedupe, so keep sharing its whole timeout.
const versionProbeInFlight = new InFlightPromiseDedupe<AgentCliVersionProbe>(65_000)
let versionCacheGeneration = 0

/** Drops every cached version so the next read asks each CLI again. */
export function invalidateAgentCliVersionCache(): void {
  versionCacheGeneration += 1
  versionCache.clear()
  versionProbeInFlight.clear()
}

onAgentsRefreshedOnHost(() => invalidateAgentCliVersionCache())
onAgentCliUpdateFinished(() => invalidateAgentCliVersionCache())
onManagedRuntimeReleasesChanged(() => invalidateAgentCliVersionCache())

function isMissingProgram(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

/** Program, args, working folder and launch environment all decide what `--version` runs. */
function versionCacheKey(input: AgentCliVersionInput): string {
  const envEntries = Object.entries(input.env ?? {})
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return JSON.stringify([input.program, input.prefixArgs ?? [], input.cwd ?? '', envEntries])
}
