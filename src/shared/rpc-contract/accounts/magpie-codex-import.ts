import type { CodexRateLimitAccountsState } from '../../agent-accounts/managed-account-types'

export type MagpieCodexAccountImportItem = {
  id: string
  label: string
  status: 'imported' | 'skipped' | 'failed'
  reason?: string
}

export type MagpieCodexAccountImportResult = {
  provider: 'codex'
  imported: number
  skipped: number
  failed: number
  ignored: number
  items: MagpieCodexAccountImportItem[]
  state: CodexRateLimitAccountsState
}
