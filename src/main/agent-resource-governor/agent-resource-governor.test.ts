import { describe, expect, it } from 'vitest'
import {
  AGENT_CPU_PERIOD_US,
  DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT,
  computeAgentResourceLimits
} from './agent-resource-governor'

describe('agent resource limits', () => {
  it('converts the default percentage into host-wide CPU and memory limits', () => {
    const limits = computeAgentResourceLimits(16 * 1024 ** 3, 8)

    expect(limits.cpuPercent).toBe(DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT)
    expect(limits.cpuRate).toBe(8_000)
    expect(limits.cpuQuotaUs).toBe(8 * AGENT_CPU_PERIOD_US * 0.8)
    expect(limits.memoryLimitBytes).toBe(Math.floor(16 * 1024 ** 3 * 0.8))
  })

  it('keeps a usable quota on a single-core host with invalid host inputs', () => {
    const limits = computeAgentResourceLimits(0, 0)

    expect(limits.cpuQuotaUs).toBe(80_000)
    expect(limits.memoryLimitBytes).toBe(0)
  })
})
