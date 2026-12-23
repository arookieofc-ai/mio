import type { CodexAccountAddTarget } from './codex-account-service-types'
import type { CodexRateLimitAccountsState } from '../../../shared/agent-accounts/managed-account-types'
import type { NormalizedCodexAccountSelectionTarget } from '../../../shared/agent-accounts/codex/codex-selection-lane'
import type { MagpieCodexAccountCandidate } from '../../providers/accounts/magpie-codex-account-import'
import type { MagpieCodexAccountImportResult } from '../../../shared/rpc-contract/accounts/magpie-codex-import'
import { accountDistroKey } from '../../../shared/agent-accounts/runtime-selection'

type ExistingAccount = {
  email: string
  providerAccountId?: string | null
  workspaceAccountId?: string | null
  managedHomeRuntime?: 'host' | 'wsl'
  wslDistro?: string | null
}

type Dependencies = {
  list: () => Promise<CodexRateLimitAccountsState>
  save: (candidate: MagpieCodexAccountCandidate, target?: CodexAccountAddTarget) => Promise<void>
}

export async function importMagpieCodexAccounts(
  dependencies: Dependencies,
  candidates: readonly MagpieCodexAccountCandidate[],
  ignored: number,
  target?: CodexAccountAddTarget
): Promise<MagpieCodexAccountImportResult> {
  const before = await dependencies.list()
  const existing: ExistingAccount[] = before.accounts.filter(
    (account) => !account.apiAccount && accountMatchesTarget(account, target)
  )
  const items: MagpieCodexAccountImportResult['items'] = []
  let imported = 0
  let skipped = 0
  let failed = 0
  for (const candidate of candidates) {
    if (existing.some((account) => sameMagpieAccount(account, candidate))) {
      skipped += 1
      items.push({
        id: candidate.sourceId,
        label: candidate.label,
        status: 'skipped',
        reason: 'Already imported'
      })
      continue
    }
    try {
      await dependencies.save(candidate, target)
      existing.push({
        email: candidate.identity.email ?? candidate.label,
        providerAccountId: candidate.identity.providerAccountId,
        workspaceAccountId: candidate.identity.workspaceAccountId,
        managedHomeRuntime: target?.runtime ?? 'host',
        wslDistro: target?.wslDistro ?? null
      })
      imported += 1
      items.push({ id: candidate.sourceId, label: candidate.label, status: 'imported' })
    } catch {
      failed += 1
      items.push({
        id: candidate.sourceId,
        label: candidate.label,
        status: 'failed',
        reason: 'Could not save this Codex account'
      })
    }
  }
  return {
    provider: 'codex',
    imported,
    skipped,
    failed,
    ignored,
    items,
    state: await dependencies.list()
  }
}

function normalizeImportTarget(
  target?: CodexAccountAddTarget
): NormalizedCodexAccountSelectionTarget {
  return target?.runtime === 'wsl'
    ? { runtime: 'wsl', wslDistro: target.wslDistro ?? null }
    : { runtime: 'host', wslDistro: null }
}

export function accountMatchesTarget(
  account: ExistingAccount,
  target?: CodexAccountAddTarget
): boolean {
  const expected = normalizeImportTarget(target)
  if ((account.managedHomeRuntime ?? 'host') !== expected.runtime) {
    return false
  }
  return (
    expected.runtime !== 'wsl' ||
    accountDistroKey(account.wslDistro) === accountDistroKey(expected.wslDistro)
  )
}

export function sameMagpieAccount(
  account: ExistingAccount,
  candidate: MagpieCodexAccountCandidate
): boolean {
  if (account.providerAccountId && candidate.identity.providerAccountId) {
    return account.providerAccountId === candidate.identity.providerAccountId
  }
  if (
    account.workspaceAccountId &&
    candidate.identity.workspaceAccountId &&
    account.workspaceAccountId === candidate.identity.workspaceAccountId
  ) {
    return true
  }
  return (
    !account.providerAccountId &&
    !account.workspaceAccountId &&
    account.email.toLowerCase() === candidate.label.toLowerCase()
  )
}
