import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ClaudeManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import type {
  ProviderRateLimits,
  RateLimitState,
  RateLimitWindow
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { getSelectedClaudeAccountIdForTarget } from '../../claude-accounts/selection/runtime-selection'
import { writeFileAtomicallyAsync } from '../../filesystem/atomic-file-publication-async'
import { validResetAt } from '../../../shared/agent-usage/rate-limits/rate-limit-reset-format'
import { overageCarriesTurns } from '../../../shared/agent-usage/rate-limits/rate-limit-spent-windows'
import { claudeLoginRefused } from '../providers/claude/claude-usage-result'

type Settings = Pick<
  GlobalSettings,
  | 'claudeManagedAccounts'
  | 'activeClaudeManagedAccountId'
  | 'activeClaudeManagedAccountIdsByRuntime'
  | 'claudeOAuthUsageEnabled'
>
type Checkpoint = Pick<
  ProviderRateLimits,
  'updatedAt' | 'session' | 'weekly' | 'fableWeekly' | 'monthly'
>
type ClaudeState = Pick<RateLimitState, 'claude' | 'inactiveClaudeAccounts' | 'claudeTarget'>

function currentWindow(
  window: RateLimitWindow | null | undefined,
  now: number
): RateLimitWindow | null {
  if (
    !window ||
    !Number.isSafeInteger(window.resetsAt) ||
    (validResetAt(window.resetsAt) ?? 0) <= now ||
    !Number.isFinite(window.usedPercent) ||
    window.usedPercent < 0 ||
    window.usedPercent > 100 ||
    !Number.isSafeInteger(window.windowMinutes) ||
    window.windowMinutes <= 0
  ) {
    return null
  }
  return {
    usedPercent: window.usedPercent,
    windowMinutes: window.windowMinutes,
    resetsAt: window.resetsAt,
    resetDescription: null
  }
}

function checkpoint(
  reading: Checkpoint | undefined,
  account: ClaudeManagedAccount,
  now: number
): Checkpoint | undefined {
  if (
    !reading ||
    !Number.isSafeInteger(reading.updatedAt) ||
    reading.updatedAt > now ||
    !Number.isFinite(account.lastAuthenticatedAt) ||
    reading.updatedAt < account.lastAuthenticatedAt
  ) {
    return
  }
  const session = currentWindow(reading.session, now)
  const weekly = currentWindow(reading.weekly, now)
  const fableWeekly = currentWindow(reading.fableWeekly, now)
  const monthly = currentWindow(reading.monthly, now)
  if (session || weekly || fableWeekly || monthly) {
    return { updatedAt: reading.updatedAt, session, weekly, fableWeekly, monthly }
  }
  return undefined
}

function slot(account: ClaudeManagedAccount) {
  const runtime = account.managedAuthRuntime ?? 'host'
  const wslDistro = runtime === 'wsl' ? account.wslDistro?.trim() || null : null
  if (account.apiAccount || (runtime === 'wsl' && !wslDistro)) {
    return
  }
  return { accountId: account.id, runtime, wslDistro }
}

function canRestore(reading: ProviderRateLimits | null | undefined): boolean {
  if (!reading || reading.status === 'idle' || reading.status === 'fetching') {
    return true
  }
  return (
    reading.status === 'error' &&
    !reading.session &&
    !reading.weekly &&
    !reading.fableWeekly &&
    !reading.monthly &&
    !claudeLoginRefused(reading)
  )
}

export class ClaudeUsageCheckpoint {
  private readonly path: string
  private writes = Promise.resolve()
  private rows: Record<string, Checkpoint> = {}
  private previous = '{}'
  constructor(
    directory: string,
    private readonly settings: () => Settings
  ) {
    this.path = join(directory, 'claude-usage-windows.json')
  }
  async restore(
    state: () => ClaudeState,
    apply: (accountId: string, active: boolean, reading: ProviderRateLimits) => void
  ): Promise<void> {
    let rows: Record<string, Checkpoint>
    try {
      rows = JSON.parse(await readFile(this.path, 'utf8'))
    } catch {
      return
    }
    const settings = this.settings()
    if (!rows || typeof rows !== 'object' || Array.isArray(rows)) {
      return
    }
    this.previous = JSON.stringify(rows)
    if (!settings.claudeOAuthUsageEnabled) {
      return
    }
    const current = state()
    const selected = getSelectedClaudeAccountIdForTarget(settings, current.claudeTarget)
    const now = Date.now()
    for (const account of settings.claudeManagedAccounts) {
      const readingAccount = slot(account)
      if (!readingAccount) {
        continue
      }
      const key = JSON.stringify(readingAccount)
      const cached = checkpoint(rows[key], account, now)
      if (!cached) {
        continue
      }
      this.rows[key] = cached
      const active = account.id === selected
      if (
        active &&
        (current.claudeTarget.runtime !== readingAccount.runtime ||
          (readingAccount.runtime === 'wsl' &&
            current.claudeTarget.wslDistro?.toLowerCase() !==
              readingAccount.wslDistro?.toLowerCase()))
      ) {
        continue
      }
      const existing = active
        ? current.claude
        : current.inactiveClaudeAccounts.find((entry) => entry.accountId === account.id)?.rateLimits
      if (!canRestore(existing)) {
        continue
      }
      apply(account.id, active, {
        ...cached,
        provider: 'claude',
        status: existing?.status === 'error' ? 'error' : 'ok',
        error: existing?.error ?? null,
        usageMetadata: {
          ...existing?.usageMetadata,
          readingAccount,
          hydrated: true,
          authProvenance: `profile:${
            account.id
          }${readingAccount.wslDistro ? `:wsl:${readingAccount.wslDistro}` : ''}`
        }
      })
    }
  }
  save(state: ClaudeState): Promise<void> {
    const settings = this.settings()
    const rows: Record<string, Checkpoint> = {}
    const now = Date.now()
    const inactive = new Map(
      state.inactiveClaudeAccounts.map((row) => [row.accountId, row.rateLimits])
    )
    const selected = getSelectedClaudeAccountIdForTarget(settings, state.claudeTarget)
    for (const account of settings.claudeOAuthUsageEnabled ? settings.claudeManagedAccounts : []) {
      const expected = slot(account)
      if (!expected) {
        continue
      }
      const key = JSON.stringify(expected)
      const source = state.claude?.usageMetadata?.readingAccount
      const reading =
        source?.accountId === account.id || selected === account.id
          ? state.claude
          : inactive.get(account.id)
      if (reading && (reading.status === 'unavailable' || claudeLoginRefused(reading))) {
        continue
      }
      const identity = reading?.usageMetadata?.readingAccount
      const matches =
        identity?.accountId === account.id &&
        identity.runtime === expected.runtime &&
        identity.wslDistro === expected.wslDistro &&
        !identity.apiAccount
      if (matches && overageCarriesTurns(reading?.extraUsage)) {
        continue
      }
      const saved = checkpoint(
        matches && reading?.status === 'ok' ? reading : this.rows[key],
        account,
        now
      )
      if (saved) {
        rows[key] = saved
      }
    }
    this.rows = rows
    const json = JSON.stringify(rows)
    if (this.previous !== json) {
      this.previous = json
      this.writes = this.writes
        .then(() => writeFileAtomicallyAsync(this.path, json, { mode: 0o600 }))
        .catch(() => {
          if (this.previous === json) {
            this.previous = ''
          }
        })
    }
    return this.writes
  }
}
