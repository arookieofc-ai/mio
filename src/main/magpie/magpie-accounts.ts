import type {
  MagpieAccountQuotaWindow,
  MagpieSubscriptionAccount
} from '../../shared/magpie/magpie-types'
import { setMagpieAccountAuthority } from './magpie-account-precedence'
import { runMagpieCli, type MagpieCliOptions } from './magpie-cli-runner'

export type MagpieAccountsOptions = MagpieCliOptions

const ACCOUNTS_TIMEOUT_MS = 30000
const REFRESH_TIMEOUT_MS = 90000

// Unicode whitespace or control characters are never valid in an account target.
const UNSAFE_TARGET_CHARS = /[\s-\u009f\u2028\u2029\ufeff]/

export function assertMagpieSwitchTarget(target: string): string {
  const value = target.trim()
  if (
    value.length === 0 ||
    value.length > 128 ||
    value !== target ||
    value.startsWith('-') ||
    UNSAFE_TARGET_CHARS.test(value)
  ) {
    throw new Error(`Invalid account switch target: ${JSON.stringify(target)}`)
  }
  return value
}

function asUnknownRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {}
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function parseWindow(value: unknown): MagpieAccountQuotaWindow | null {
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
    used: readNumber(record.used),
    remaining: readNumber(record.remaining),
    resetsAt: readString(record.resetsAt),
    display: readString(record.display),
    unit: readString(record.unit)
  }
}

function parseAccount(value: unknown): MagpieSubscriptionAccount | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const record = asUnknownRecord(value)
  const agent = readString(record.agent)
  const user = readString(record.user)
  if (!agent || !user) {
    return null
  }
  const windows = Array.isArray(record.windows)
    ? record.windows
        .map(parseWindow)
        .filter((window): window is MagpieAccountQuotaWindow => window !== null)
    : []
  return {
    agent,
    user,
    plan: readString(record.plan),
    active: record.active === true,
    on: record.on !== false,
    windows,
    readAt: readString(record.readAt)
  }
}

/** Extracts the JSON array even when plugins print status lines before it. */
export function extractMagpieJsonArray(output: string): string | null {
  const startMatch = /^\s*\[/m.exec(output)
  const end = output.lastIndexOf(']')
  if (!startMatch || end <= startMatch.index) {
    return null
  }
  return output.slice(startMatch.index + startMatch[0].length - 1, end + 1)
}

export function parseMagpieAccountsJson(output: string): MagpieSubscriptionAccount[] {
  const json = extractMagpieJsonArray(output)
  if (json === null) {
    return []
  }
  try {
    const parsed: unknown = JSON.parse(json)
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed
      .map(parseAccount)
      .filter((account): account is MagpieSubscriptionAccount => account !== null)
  } catch {
    return []
  }
}

export async function listMagpieAccounts(
  agent?: string,
  options: MagpieAccountsOptions = {}
): Promise<MagpieSubscriptionAccount[]> {
  const args = agent ? ['accounts', agent, '--json'] : ['accounts', '--json']
  const output = await runMagpieCli(args, { timeoutMs: ACCOUNTS_TIMEOUT_MS, ...options })
  setMagpieAccountAuthority(true)
  return parseMagpieAccountsJson(output)
}

export async function switchMagpieAccount(
  agent: string,
  target: string,
  options: MagpieAccountsOptions = {}
): Promise<void> {
  const safeTarget = assertMagpieSwitchTarget(target)
  await runMagpieCli(['accounts', 'switch', agent, safeTarget], {
    ...options,
    timeoutMs: ACCOUNTS_TIMEOUT_MS
  })
  setMagpieAccountAuthority(true)
}

export async function refreshMagpieAccounts(options: MagpieAccountsOptions = {}): Promise<void> {
  await runMagpieCli(['accounts', 'refresh'], { ...options, timeoutMs: REFRESH_TIMEOUT_MS })
  setMagpieAccountAuthority(true)
}

export async function forgetMagpieAccount(
  agent: string,
  target: string,
  options: MagpieAccountsOptions = {}
): Promise<void> {
  const safeTarget = assertMagpieSwitchTarget(target)
  await runMagpieCli(['accounts', 'forget', agent, safeTarget], {
    ...options,
    timeoutMs: ACCOUNTS_TIMEOUT_MS
  })
  setMagpieAccountAuthority(true)
}
