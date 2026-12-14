import type {
  MagpieSessionsDay,
  MagpieSessionsModel,
  MagpieSessionsSummary
} from '../../shared/magpie/magpie-types'
import { runMagpieCli, type MagpieCliOptions } from './magpie-cli-runner'

export type MagpieSessionsOptions = MagpieCliOptions

const SESSIONS_TIMEOUT_MS = 30000
const MIN_DAYS = 1
const MAX_DAYS = 90

export function clampMagpieSessionsDays(days: number | undefined): number {
  if (typeof days !== 'number' || !Number.isFinite(days)) {
    return 7
  }
  return Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.floor(days)))
}

function asUnknownRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {}
}

function readNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function parseDay(value: unknown): MagpieSessionsDay | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const record = asUnknownRecord(value)
  const date = readString(record.date)
  if (!date) {
    return null
  }
  return {
    date,
    input: readNumber(record.input),
    output: readNumber(record.output),
    cacheRead: readNumber(record.cache_read),
    cacheWrite: readNumber(record.cache_write),
    cost: readNumber(record.cost),
    active: readNumber(record.active)
  }
}

function parseModel(value: unknown): MagpieSessionsModel | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const record = asUnknownRecord(value)
  const name = readString(record.name)
  if (!name) {
    return null
  }
  return {
    name,
    input: readNumber(record.input),
    output: readNumber(record.output),
    cacheRead: readNumber(record.cache_read),
    cacheWrite: readNumber(record.cache_write),
    cost: readNumber(record.cost)
  }
}

/** Extracts the JSON object even when plugins print status lines around it. */
export function extractMagpieJsonObject(output: string): string | null {
  const startMatch = /^\s*\{/m.exec(output)
  const end = output.lastIndexOf('}')
  if (!startMatch || end <= startMatch.index) {
    return null
  }
  return output.slice(startMatch.index + startMatch[0].length - 1, end + 1)
}

export function parseMagpieSessionsJson(output: string): MagpieSessionsSummary | null {
  const json = extractMagpieJsonObject(output)
  if (json === null) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(json)
    if (typeof parsed !== 'object' || parsed === null) {
      return null
    }
    const record = asUnknownRecord(parsed)
    const days = Array.isArray(record.days)
      ? record.days.map(parseDay).filter((day): day is MagpieSessionsDay => day !== null)
      : []
    const models = Array.isArray(record.models)
      ? record.models
          .map(parseModel)
          .filter((model): model is MagpieSessionsModel => model !== null)
      : []
    const unpriced = Array.isArray(record.unpriced)
      ? record.unpriced.filter((entry): entry is string => typeof entry === 'string')
      : []
    return {
      from: readString(record.from),
      to: readString(record.to),
      input: readNumber(record.input),
      output: readNumber(record.output),
      cacheRead: readNumber(record.cache_read),
      cacheWrite: readNumber(record.cache_write),
      cost: readNumber(record.cost),
      active: readNumber(record.active),
      daysUsed: readNumber(record.days_used),
      unpriced,
      days,
      models
    }
  } catch {
    return null
  }
}

/** Reads a short human hint from a non-JSON sessions output, or null when it was empty JSON-ish. */
export function readMagpieSessionsMessage(output: string): string | null {
  const plain = output.trim()
  for (let start = 0; start < plain.length;) {
    const next = plain.indexOf('\n', start)
    const line = plain.slice(start, next === -1 ? undefined : next).trim()
    if (line && !line.startsWith('{') && !line.startsWith('[')) {
      return line.slice(0, 200)
    }
    start = next === -1 ? plain.length : next + 1
  }
  return null
}

export type MagpieSessionsResult = {
  summary: MagpieSessionsSummary | null
  message: string | null
}

export async function listMagpieSessions(
  days: number,
  options: MagpieSessionsOptions = {}
): Promise<MagpieSessionsResult> {
  const clamped = clampMagpieSessionsDays(days)
  const output = await runMagpieCli(['sessions', '--days', String(clamped), '--json'], {
    ...options,
    timeoutMs: SESSIONS_TIMEOUT_MS
  })
  const summary = parseMagpieSessionsJson(output)
  return {
    summary,
    message: summary === null ? readMagpieSessionsMessage(output) : null
  }
}
