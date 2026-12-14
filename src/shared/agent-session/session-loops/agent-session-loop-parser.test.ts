import { describe, expect, it } from 'vitest'
import {
  formatAgentSessionLoopCountdown,
  formatAgentSessionLoopInterval,
  parseAgentSessionLoopArgument
} from './agent-session-loop-parser'
import { AGENT_SESSION_LOOP_DEFAULT_INTERVAL_MS } from './agent-session-loop-types'

describe('parseAgentSessionLoopArgument', () => {
  it('parses leading interval, trailing every interval, and default 10m interval', () => {
    expect(parseAgentSessionLoopArgument('1s ping status')).toEqual({
      kind: 'create',
      intervalMs: 1_000,
      prompt: 'ping status'
    })
    expect(parseAgentSessionLoopArgument('5m check CI status')).toEqual({
      kind: 'create',
      intervalMs: 300_000,
      prompt: 'check CI status'
    })
    expect(parseAgentSessionLoopArgument('check deploy every 20m')).toEqual({
      kind: 'create',
      intervalMs: 1_200_000,
      prompt: 'check deploy'
    })
    expect(parseAgentSessionLoopArgument('check deploy every 2 hours')).toEqual({
      kind: 'create',
      intervalMs: 7_200_000,
      prompt: 'check deploy'
    })
    expect(parseAgentSessionLoopArgument('check the build')).toEqual({
      kind: 'create',
      intervalMs: AGENT_SESSION_LOOP_DEFAULT_INTERVAL_MS,
      prompt: 'check the build'
    })
  })

  it('parses list, pause, resume, stop, and shorthand numeric ids', () => {
    expect(parseAgentSessionLoopArgument('')).toEqual({ kind: 'list' })
    expect(parseAgentSessionLoopArgument('status')).toEqual({ kind: 'list' })
    expect(parseAgentSessionLoopArgument('list')).toEqual({ kind: 'list' })
    expect(parseAgentSessionLoopArgument('stop')).toEqual({ kind: 'stop', loopId: undefined })
    expect(parseAgentSessionLoopArgument('clear all')).toEqual({ kind: 'stop', loopId: undefined })
    expect(parseAgentSessionLoopArgument('stop 2')).toEqual({ kind: 'stop', loopId: 'loop-2' })
    expect(parseAgentSessionLoopArgument('pause loop-3')).toEqual({
      kind: 'pause',
      loopId: 'loop-3'
    })
    expect(parseAgentSessionLoopArgument('resume 1')).toEqual({
      kind: 'resume',
      loopId: 'loop-1'
    })
  })

  it('rejects missing prompts, sub-second intervals, and oversized intervals', () => {
    expect(parseAgentSessionLoopArgument('5m')).toEqual({ kind: 'error', reason: 'missingPrompt' })
    expect(parseAgentSessionLoopArgument('0s check build')).toEqual({
      kind: 'error',
      reason: 'tooShort'
    })
    expect(parseAgentSessionLoopArgument('30d check build')).toEqual({
      kind: 'error',
      reason: 'tooLong'
    })
  })

  it('formats intervals and countdowns cleanly', () => {
    expect(formatAgentSessionLoopInterval(1_000)).toBe('1s')
    expect(formatAgentSessionLoopInterval(300_000)).toBe('5m')
    expect(formatAgentSessionLoopInterval(7_200_000)).toBe('2h')
    expect(formatAgentSessionLoopInterval(86_400_000)).toBe('1d')
    expect(formatAgentSessionLoopCountdown(45_000)).toBe('45s')
    expect(formatAgentSessionLoopCountdown(125_000)).toBe('2m 5s')
  })
})
