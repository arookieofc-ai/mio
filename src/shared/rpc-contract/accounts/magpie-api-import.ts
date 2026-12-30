import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../agent-accounts/managed-account-types'

export type MagpieApiImportItem = {
  id: string
  label: string
  status: 'available' | 'imported' | 'skipped' | 'failed'
  reason?: string
}

type MagpieApiProviderImportSummary = {
  imported: number
  skipped: number
  failed: number
  ignored: number
  items: MagpieApiImportItem[]
}

export type MagpieApiProviderImportResult =
  | (MagpieApiProviderImportSummary & {
      provider: 'claude'
      state: ClaudeRateLimitAccountsState
    })
  | (MagpieApiProviderImportSummary & {
      provider: 'codex'
      state: CodexRateLimitAccountsState
    })
