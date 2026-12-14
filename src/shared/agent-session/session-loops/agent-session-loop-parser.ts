import {
  AGENT_SESSION_LOOP_DEFAULT_INTERVAL_MS,
  AGENT_SESSION_LOOP_MAX_INTERVAL_MS,
  AGENT_SESSION_LOOP_MIN_INTERVAL_MS
} from './agent-session-loop-types'

export type ParsedLoopInterval =
  | { ok: true; intervalMs: number }
  | { ok: false; reason: 'invalid' | 'tooShort' | 'tooLong' }

export type ParsedAgentSessionLoopCommand =
  | { kind: 'list' }
  | { kind: 'create'; intervalMs: number; prompt: string }
  | { kind: 'pause'; loopId?: string }
  | { kind: 'resume'; loopId?: string }
  | { kind: 'stop'; loopId?: string }
  | { kind: 'error'; reason: 'missingPrompt' | 'tooShort' | 'tooLong' | 'invalidInterval' }

const INTERVAL_UNIT_MS: Readonly<Record<string, number>> = {
  s: 1_000,
  sec: 1_000,
  secs: 1_000,
  second: 1_000,
  seconds: 1_000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
  d: 86_400_000,
  day: 86_400_000,
  days: 86_400_000
}

const INTERVAL_TOKEN_RE =
  /^(\d+)(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/i

const TRAILING_EVERY_RE =
  /\s+every\s+(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)\s*$/i

function computeIntervalMs(amountRaw: string, unitRaw: string): ParsedLoopInterval {
  const amount = Number.parseInt(amountRaw, 10)
  const multiplier = INTERVAL_UNIT_MS[unitRaw.toLowerCase()]
  if (!Number.isFinite(amount) || multiplier === undefined) {
    return { ok: false, reason: 'invalid' }
  }
  const intervalMs = amount * multiplier
  if (intervalMs < AGENT_SESSION_LOOP_MIN_INTERVAL_MS) {
    return { ok: false, reason: 'tooShort' }
  }
  if (intervalMs > AGENT_SESSION_LOOP_MAX_INTERVAL_MS) {
    return { ok: false, reason: 'tooLong' }
  }
  return { ok: true, intervalMs }
}

export function parseLoopIntervalToken(token: string): ParsedLoopInterval {
  const match = INTERVAL_TOKEN_RE.exec(token.trim())
  if (!match) {
    return { ok: false, reason: 'invalid' }
  }
  return computeIntervalMs(match[1]!, match[2]!)
}

function parseControlTarget(raw: string): string | undefined {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.toLowerCase() === 'all') {
    return undefined
  }
  // Allow short numeric shorthand like `/loop stop 1` -> `loop-1`.
  if (/^\d+$/.test(trimmed)) {
    return `loop-${trimmed}`
  }
  return trimmed
}

/**
 * Parses `/loop` arguments following Claude Code's grammar:
 * - `/loop` | `/loop status` | `/loop list`
 * - `/loop stop [id|all]` | `/loop clear [id|all]` | `/loop cancel [id|all]`
 * - `/loop pause [id|all]` | `/loop resume [id|all]`
 * - `/loop <interval> <prompt>` (e.g. `/loop 5m check CI`)
 * - `/loop <prompt> every <interval>` (e.g. `/loop check deploy every 20m`)
 * - `/loop <prompt>` (defaults to 10m)
 */
export function parseAgentSessionLoopArgument(argument: string): ParsedAgentSessionLoopCommand {
  const trimmed = argument.trim()
  if (!trimmed) {
    return { kind: 'list' }
  }

  const headMatch = /^([^\s]+)(?:\s+([\s\S]*))?$/.exec(trimmed)
  const firstToken = headMatch?.[1] ?? trimmed
  const rest = headMatch?.[2]?.trim() ?? ''
  const lowerFirst = firstToken.toLowerCase()

  if ((lowerFirst === 'status' || lowerFirst === 'list') && rest === '') {
    return { kind: 'list' }
  }
  if (lowerFirst === 'stop' || lowerFirst === 'clear' || lowerFirst === 'cancel') {
    return { kind: 'stop', loopId: parseControlTarget(rest) }
  }
  if (lowerFirst === 'pause') {
    return { kind: 'pause', loopId: parseControlTarget(rest) }
  }
  if (lowerFirst === 'resume') {
    return { kind: 'resume', loopId: parseControlTarget(rest) }
  }

  // Leading interval: `/loop 5m check build` or `/loop 0s check build`
  if (INTERVAL_TOKEN_RE.test(firstToken)) {
    const parsed = parseLoopIntervalToken(firstToken)
    if (!parsed.ok) {
      return {
        kind: 'error',
        reason: parsed.reason === 'invalid' ? 'invalidInterval' : parsed.reason
      }
    }
    if (!rest) {
      return { kind: 'error', reason: 'missingPrompt' }
    }
    return { kind: 'create', intervalMs: parsed.intervalMs, prompt: rest }
  }

  // Trailing `every <interval>`: `/loop check deploy every 20m`
  const trailingMatch = TRAILING_EVERY_RE.exec(trimmed)
  if (trailingMatch) {
    const parsed = computeIntervalMs(trailingMatch[1]!, trailingMatch[2]!)
    if (!parsed.ok) {
      return {
        kind: 'error',
        reason: parsed.reason === 'invalid' ? 'invalidInterval' : parsed.reason
      }
    }
    const prompt = trimmed.slice(0, trailingMatch.index).trim()
    if (!prompt) {
      return { kind: 'error', reason: 'missingPrompt' }
    }
    return { kind: 'create', intervalMs: parsed.intervalMs, prompt }
  }

  // Default 10m interval when omitted.
  return {
    kind: 'create',
    intervalMs: AGENT_SESSION_LOOP_DEFAULT_INTERVAL_MS,
    prompt: trimmed
  }
}

export function formatAgentSessionLoopInterval(intervalMs: number): string {
  const totalSeconds = Math.max(1, Math.round(intervalMs / 1_000))
  if (totalSeconds % 86_400 === 0) {
    return `${totalSeconds / 86_400}d`
  }
  if (totalSeconds % 3_600 === 0) {
    return `${totalSeconds / 3_600}h`
  }
  if (totalSeconds % 60 === 0) {
    return `${totalSeconds / 60}m`
  }
  if (totalSeconds < 60) {
    return `${totalSeconds}s`
  }
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m ${seconds}s`
}

export function formatAgentSessionLoopCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1_000))
  if (totalSeconds < 60) {
    return `${totalSeconds}s`
  }
  const hours = Math.floor(totalSeconds / 3_600)
  const minutes = Math.floor((totalSeconds % 3_600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  }
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
}
