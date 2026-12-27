import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { windowsJobObjectApi } from '../windows/windows-job-object'

export const DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT = 80
export const AGENT_CPU_PERIOD_US = 100_000

type AgentResourceLimits = {
  cpuPercent: number
  cpuRate: number
  cpuQuotaUs: number
  memoryLimitBytes: number
}

export type AgentResourceGovernorStatus = {
  state: 'enabled' | 'unavailable'
  platform: NodeJS.Platform
  mechanism: 'windows-job' | 'linux-cgroup-v2' | null
  cpuPercent: number
  memoryLimitBytes: number
  cpuQuotaUs: number
  location?: string
  reason?: string
}

type LinuxCgroup = {
  path: string
  cpuMax: string
  memoryMax: string
  memoryHigh: string
  processes: string
}

const CGROUP_ROOT = '/sys/fs/cgroup'
const AGENT_CGROUP_NAME = 'mio-agents'

let status: AgentResourceGovernorStatus | null = null
let windowsJob: object | null = null
let linuxCgroup: LinuxCgroup | null = null
let warningShown = false

export function computeAgentResourceLimits(
  totalMemory = os.totalmem(),
  cpuCount = os.cpus().length,
  cpuPercent = DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT
): AgentResourceLimits {
  const normalizedMemory = Number.isFinite(totalMemory) && totalMemory > 0 ? totalMemory : 0
  const normalizedCpuCount = Number.isFinite(cpuCount) && cpuCount > 0 ? cpuCount : 1
  const normalizedPercent = Math.min(100, Math.max(1, Math.floor(cpuPercent)))
  const memoryLimitBytes = Math.floor((normalizedMemory * normalizedPercent) / 100)
  const cpuQuotaUs = Math.max(
    1,
    Math.floor((normalizedCpuCount * AGENT_CPU_PERIOD_US * normalizedPercent) / 100)
  )
  return {
    cpuPercent: normalizedPercent,
    cpuRate: normalizedPercent * 100,
    cpuQuotaUs,
    memoryLimitBytes
  }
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

function readUnifiedCgroupPathFromFile(procCgroupPath: string): string | null {
  try {
    const line = readFileSync(procCgroupPath, 'utf8')
      .split('\n')
      .find((entry) => entry.startsWith('0::'))
    const relative = line?.slice('0::'.length).trim()
    return relative && relative.startsWith('/') ? relative : null
  } catch {
    return null
  }
}

function readUnifiedCgroupPath(): string | null {
  return readUnifiedCgroupPathFromFile('/proc/self/cgroup')
}

function absoluteCgroupPath(relative: string): string {
  return path.join(CGROUP_ROOT, relative.replace(/^[/\\]+/, ''))
}

function prepareLinuxCgroup(limits: AgentResourceLimits): LinuxCgroup | { reason: string } {
  if (!existsSync(path.join(CGROUP_ROOT, 'cgroup.controllers'))) {
    return { reason: 'cgroup v2 is not mounted' }
  }
  const relativeParent = readUnifiedCgroupPath()
  if (!relativeParent) {
    return { reason: 'the current process has no unified cgroup v2 membership' }
  }
  const parentPath = absoluteCgroupPath(relativeParent)
  const cgroupPath =
    path.basename(parentPath) === AGENT_CGROUP_NAME
      ? parentPath
      : path.join(parentPath, AGENT_CGROUP_NAME)
  try {
    mkdirSync(cgroupPath, { recursive: true })
  } catch (error) {
    return {
      reason: `cannot create ${cgroupPath}: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  const cpuMax = path.join(cgroupPath, 'cpu.max')
  const memoryMax = path.join(cgroupPath, 'memory.max')
  const memoryHigh = path.join(cgroupPath, 'memory.high')
  const processes = path.join(cgroupPath, 'cgroup.procs')
  if (![cpuMax, memoryMax, memoryHigh, processes].every(existsSync)) {
    return { reason: 'the cgroup lacks delegated cpu or memory controllers' }
  }

  const expectedCpuMax = `${limits.cpuQuotaUs} ${AGENT_CPU_PERIOD_US}`
  const expectedMemory = String(limits.memoryLimitBytes)
  try {
    writeFileSync(cpuMax, `${expectedCpuMax}\n`)
    writeFileSync(memoryHigh, `${expectedMemory}\n`)
    writeFileSync(memoryMax, `${expectedMemory}\n`)
    if (readFileSync(cpuMax, 'utf8').trim() !== expectedCpuMax) {
      return { reason: 'the kernel did not apply cpu.max' }
    }
    if (readFileSync(memoryHigh, 'utf8').trim() !== expectedMemory) {
      return { reason: 'the kernel did not apply memory.high' }
    }
    if (readFileSync(memoryMax, 'utf8').trim() !== expectedMemory) {
      return { reason: 'the kernel did not apply memory.max' }
    }
  } catch (error) {
    return {
      reason: `cannot configure the agent cgroup: ${error instanceof Error ? error.message : String(error)}`
    }
  }
  return { path: cgroupPath, cpuMax, memoryMax, memoryHigh, processes }
}

function initializeGovernor(platform: NodeJS.Platform): AgentResourceGovernorStatus {
  const limits = computeAgentResourceLimits()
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
      memoryLimitBytes: limits.memoryLimitBytes,
      cpuQuotaUs: limits.cpuQuotaUs,
      location: 'Mio agent Job Object'
    }
  }
  if (platform === 'linux') {
    const prepared = prepareLinuxCgroup(limits)
    if ('reason' in prepared) {
      return unavailable(limits, platform, prepared.reason)
    }
    linuxCgroup = prepared
    return {
      state: 'enabled',
      platform,
      mechanism: 'linux-cgroup-v2',
      cpuPercent: limits.cpuPercent,
      memoryLimitBytes: limits.memoryLimitBytes,
      cpuQuotaUs: limits.cpuQuotaUs,
      location: prepared.path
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
  if (status?.platform === platform) {
    return status
  }
  windowsJob = null
  linuxCgroup = null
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
        computeAgentResourceLimits(),
        platform,
        `cannot add agent process ${pid} to the Windows Job Object: ${error instanceof Error ? error.message : String(error)}`
      )
      windowsJob = null
      return false
    }
  }
  if (platform === 'linux' && linuxCgroup) {
    try {
      writeFileSync(linuxCgroup.processes, `${pid}\n`)
      const processCgroup = readUnifiedCgroupPathFromFile(`/proc/${pid}/cgroup`)
      return processCgroup !== null && absoluteCgroupPath(processCgroup) === linuxCgroup.path
    } catch (error) {
      status = unavailable(
        computeAgentResourceLimits(),
        platform,
        `cannot add agent process ${pid} to ${linuxCgroup.path}: ${error instanceof Error ? error.message : String(error)}`
      )
      linuxCgroup = null
    }
  }
  return false
}

export function enforceAgentProcessLimit(
  child: Pick<ChildProcess, 'pid' | 'kill'>,
  platform: NodeJS.Platform = process.platform
): void {
  if (!agentResourceLimitsAreSupported(platform)) {
    return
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
