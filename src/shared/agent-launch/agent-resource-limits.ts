export const DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT = 80
export const MIN_AGENT_RESOURCE_LIMIT_PERCENT = 1
export const MAX_AGENT_RESOURCE_LIMIT_PERCENT = 100

export type AgentResourceLimitSettings = {
  /** Host-wide CPU budget for newly launched agent processes on supported hosts. */
  agentCpuLimitPercent?: number
  /** Host memory budget for newly launched agent processes on supported hosts. */
  agentMemoryLimitPercent?: number
}

export type ResolvedAgentResourceLimitSettings = {
  cpuPercent: number
  memoryPercent: number
}

export function normalizeAgentResourceLimitPercent(
  value: unknown,
  fallback = DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT
): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) {
    return fallback
  }
  return Math.min(
    MAX_AGENT_RESOURCE_LIMIT_PERCENT,
    Math.max(MIN_AGENT_RESOURCE_LIMIT_PERCENT, Math.floor(numeric))
  )
}

export function resolveAgentResourceLimitSettings(
  settings?: AgentResourceLimitSettings | null
): ResolvedAgentResourceLimitSettings {
  return {
    cpuPercent: normalizeAgentResourceLimitPercent(settings?.agentCpuLimitPercent),
    memoryPercent: normalizeAgentResourceLimitPercent(settings?.agentMemoryLimitPercent)
  }
}

export function normalizeAgentResourceLimitSettingsUpdates(
  settings: AgentResourceLimitSettings
): AgentResourceLimitSettings {
  const normalized: AgentResourceLimitSettings = {}
  if ('agentCpuLimitPercent' in settings) {
    normalized.agentCpuLimitPercent = normalizeAgentResourceLimitPercent(
      settings.agentCpuLimitPercent
    )
  }
  if ('agentMemoryLimitPercent' in settings) {
    normalized.agentMemoryLimitPercent = normalizeAgentResourceLimitPercent(
      settings.agentMemoryLimitPercent
    )
  }
  return normalized
}
