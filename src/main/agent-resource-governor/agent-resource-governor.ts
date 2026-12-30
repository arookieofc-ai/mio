import os from 'node:os'
import type { ChildProcess } from 'node:child_process'
import type { ProcessSpec } from '@mio/process-host/process-spec'
import { windowsJobObjectApi } from '../windows/windows-job-object'
import {
  DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT,
  resolveAgentResourceLimitSettings,
  type AgentResourceLimitSettings
} from '../../shared/agent-launch/agent-resource-limits'

export { DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT } from '../../shared/agent-launch/agent-resource-limits'
export const AGENT_CPU_PERIOD_US = 100_000

type AgentResourceLimits = {
  cpuPercent: number
  memoryPercent: number
  cpuRate: number
  cpuQuotaUs: number
  memoryLimitBytes: number
}

export type AgentResourceGovernorStatus = {
  state: 'enabled' | 'unavailable'
  platform: NodeJS.Platform
  mechanism: 'windows-job' | 'linux-cgroup-v2' | null
  cpuPercent: number
  memoryPercent: number
  memoryLimitBytes: number
  cpuQuotaUs: number
  location?: string
  reason?: string
}

let status: AgentResourceGovernorStatus | null = null
let windowsJob: object | null = null
const retiredWindowsJobs = new Set<object>()
let warningShown = false
let resourceSettingsSource: (() => AgentResourceLimitSettings | null) | null = null

export function setAgentResourceLimitSettingsSource(
  source: (() => AgentResourceLimitSettings | null) | null
): void {
  resourceSettingsSource = source
  status = null
}

export function installAgentResourceLimitSettingsSource(
  source: () => AgentResourceLimitSettings | null,
  registerCleanup: (cleanup: () => void) => void
): void {
  setAgentResourceLimitSettingsSource(source)
  registerCleanup(() => setAgentResourceLimitSettingsSource(null))
}

export function computeAgentResourceLimits(
  totalMemory = os.totalmem(),
  cpuCount = os.cpus().length,
  cpuPercent = DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT,
  memoryPercent = cpuPercent
): AgentResourceLimits {
  const normalizedMemory = Number.isFinite(totalMemory) && totalMemory > 0 ? totalMemory : 0
  const normalizedCpuCount = Number.isFinite(cpuCount) && cpuCount > 0 ? cpuCount : 1
  const resolved = resolveAgentResourceLimitSettings({
    agentCpuLimitPercent: cpuPercent,
    agentMemoryLimitPercent: memoryPercent
  })
  const memoryLimitBytes = Math.floor((normalizedMemory * resolved.memoryPercent) / 100)
  const cpuQuotaUs = Math.max(
    1,
    Math.floor((normalizedCpuCount * AGENT_CPU_PERIOD_US * resolved.cpuPercent) / 100)
  )
  return {
    cpuPercent: resolved.cpuPercent,
    memoryPercent: resolved.memoryPercent,
    cpuRate: resolved.cpuPercent * 100,
    cpuQuotaUs,
    memoryLimitBytes
  }
}

function currentAgentResourceLimits(): AgentResourceLimits {
  const settings = resolveAgentResourceLimitSettings(resourceSettingsSource?.() ?? null)
  return computeAgentResourceLimits(
    os.totalmem(),
    os.cpus().length,
    settings.cpuPercent,
    settings.memoryPercent
  )
}

function unavailable(
  limits: AgentResourceLimits,
  platform: NodeJS.Platform,
  reason: string
): AgentResourceGovernorStatus {
  const next: AgentResourceGovernorStatus = {
    state: 'unavailable',
    platform,
    mechanism: null,
    cpuPercent: limits.cpuPercent,
    memoryPercent: limits.memoryPercent,
    memoryLimitBytes: limits.memoryLimitBytes,
    cpuQuotaUs: limits.cpuQuotaUs,
    reason
  }
  if (!warningShown) {
    warningShown = true
    console.warn(`[agent-resource-governor] resource limits unavailable: ${reason}`)
  }
  return next
}

function initializeGovernor(platform: NodeJS.Platform): AgentResourceGovernorStatus {
  const limits = currentAgentResourceLimits()
  if (platform === 'win32') {
    const api = windowsJobObjectApi()
    const create = api?.createResourceLimitedKillOnCloseJob
    if (!create) {
      return unavailable(limits, platform, 'the patched Windows Job Object addon is unavailable')
    }
    try {
      const createdJob = create(limits.memoryLimitBytes, limits.cpuRate)
      if (typeof createdJob !== 'object' || createdJob === null) {
        return unavailable(limits, platform, 'Windows refused the CPU or memory Job Object limit')
      }
      if (windowsJob !== null) {
        retiredWindowsJobs.add(windowsJob)
      }
      windowsJob = createdJob
    } catch (error) {
      windowsJob = null
      return unavailable(
        limits,
        platform,
        `Windows refused the CPU or memory Job Object limit: ${error instanceof Error ? error.message : String(error)}`
      )
    }
    return {
      state: 'enabled',
      platform,
      mechanism: 'windows-job',
      cpuPercent: limits.cpuPercent,
      memoryPercent: limits.memoryPercent,
      memoryLimitBytes: limits.memoryLimitBytes,
      cpuQuotaUs: limits.cpuQuotaUs,
      location: 'Mio agent Job Object'
    }
  }
  if (platform === 'linux') {
    return {
      state: 'enabled',
      platform,
      mechanism: 'linux-cgroup-v2',
      cpuPercent: limits.cpuPercent,
      memoryPercent: limits.memoryPercent,
      memoryLimitBytes: limits.memoryLimitBytes,
      cpuQuotaUs: limits.cpuQuotaUs,
      location: 'Mio agent systemd cgroup v2 scope'
    }
  }
  return unavailable(
    limits,
    platform,
    'agent resource limits are implemented only on Windows and Linux'
  )
}

export function agentResourceGovernorStatus(
  platform: NodeJS.Platform = process.platform
): AgentResourceGovernorStatus {
  const limits = currentAgentResourceLimits()
  if (
    status?.platform === platform &&
    status.cpuPercent === limits.cpuPercent &&
    status.memoryPercent === limits.memoryPercent
  ) {
    return status
  }
  status = initializeGovernor(platform)
  return status
}

export function ensureAgentResourceLimitsAvailable(
  platform: NodeJS.Platform = process.platform
): AgentResourceGovernorStatus {
  const current = agentResourceGovernorStatus(platform)
  if ((platform === 'win32' || platform === 'linux') && current.state !== 'enabled') {
    throw new Error(
      `[agent-resource-governor] cannot start an agent without a hard resource limit: ${current.reason ?? 'unknown reason'}`
    )
  }
  return current
}

export function agentResourceLimitsAreSupported(
  platform: NodeJS.Platform = process.platform
): boolean {
  return platform === 'win32' || platform === 'linux'
}

export function applyAgentProcessLimit(
  pid: number,
  platform: NodeJS.Platform = process.platform
): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 1) {
    return false
  }
  const current = agentResourceGovernorStatus(platform)
  if (current.state !== 'enabled') {
    return false
  }
  if (platform === 'win32') {
    const api = windowsJobObjectApi()
    if (windowsJob === null || !api) {
      return false
    }
    try {
      if (!api.assignProcessToJob(windowsJob, pid)) {
        return false
      }
      return api.isProcessInJob(windowsJob, pid) === true
    } catch (error) {
      status = unavailable(
        currentAgentResourceLimits(),
        platform,
        `cannot add agent process ${pid} to the Windows Job Object: ${error instanceof Error ? error.message : String(error)}`
      )
      windowsJob = null
      return false
    }
  }
  if (platform === 'linux') {
    return true
  }
  return false
}

/** Launch Linux agents inside a systemd-managed cgroup v2 scope. */
export function withAgentResourceLimit(
  spec: ProcessSpec,
  platform: NodeJS.Platform = process.platform
): ProcessSpec {
  if (platform !== 'linux' || process.env.VITEST) {
    return spec
  }
  const limits = currentAgentResourceLimits()
  const cpuQuotaPercent = limits.cpuPercent * Math.max(1, os.cpus().length)
  return {
    ...spec,
    program: 'systemd-run',
    args: [
      '--user',
      '--scope',
      '--quiet',
      '--collect',
      `--property=CPUQuota=${cpuQuotaPercent}%`,
      `--property=MemoryMax=${limits.memoryLimitBytes}`,
      '--',
      spec.program,
      ...(spec.args ?? [])
    ]
  }
}

type AgentProcessWithErrorListener = Pick<ChildProcess, 'pid' | 'kill'> & {
  once(event: 'error', listener: (error: Error) => void): unknown
}

export function enforceAgentProcessLimit(
  child: AgentProcessWithErrorListener,
  platform: NodeJS.Platform = process.platform
): void {
  if (!agentResourceLimitsAreSupported(platform)) {
    return
  }
  if (platform === 'linux') {
    return
  }
  // A failed spawn emits `error` after this synchronous limit check can throw.
  if (child.pid === undefined) {
    child.once('error', () => {})
  }
  try {
    ensureAgentResourceLimitsAvailable(platform)
  } catch (error) {
    child.kill('SIGKILL')
    throw error
  }
  if (child.pid !== undefined && applyAgentProcessLimit(child.pid, platform)) {
    return
  }
  child.kill('SIGKILL')
  throw new Error('Agent process could not be placed under the hard resource limit')
}
