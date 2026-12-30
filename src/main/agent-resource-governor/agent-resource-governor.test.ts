import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import {
  AGENT_CPU_PERIOD_US,
  DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT,
  computeAgentResourceLimits,
  enforceAgentProcessLimit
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

  it('supports separate CPU and memory budgets', () => {
    const limits = computeAgentResourceLimits(16 * 1024 ** 3, 8, 60, 40)

    expect(limits.cpuPercent).toBe(60)
    expect(limits.memoryPercent).toBe(40)
    expect(limits.cpuQuotaUs).toBe(8 * AGENT_CPU_PERIOD_US * 0.6)
    expect(limits.memoryLimitBytes).toBe(Math.floor(16 * 1024 ** 3 * 0.4))
  })

  it('observes a processless spawn error before Windows limit enforcement rejects it', () => {
    const child = Object.assign(new EventEmitter(), {
      pid: undefined,
      kill: vi.fn(() => true)
    })

    expect(() => enforceAgentProcessLimit(child, 'win32')).toThrow()
    expect(() =>
      child.emit('error', Object.assign(new Error('missing executable'), { code: 'ENOENT' }))
    ).not.toThrow()
    expect(child.kill).toHaveBeenCalledWith('SIGKILL')
  })
})
