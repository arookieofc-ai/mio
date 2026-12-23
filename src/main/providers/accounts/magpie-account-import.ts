import type { MagpieAccountImportParams } from '../../../shared/rpc-contract/accounts/accounts-params'
import type {
  MagpieAccountImportItem,
  MagpieAccountImportResult
} from '../../../shared/rpc-contract/accounts/magpie-account-import'
import { isRecord } from '../../../shared/validation/is-record'
import { claudeAccountIdentityKey } from '../../../shared/claude-account-identity'
import { parseMagpieClaudeLogin } from '../../claude-accounts/sign-in/claude-magpie-account-import'
import {
  accountMatchesTarget,
  sameMagpieAccount
} from '../../codex-accounts/account-management/codex-magpie-account-import'
import { getManagedDataAccountService } from '../../managed-data-accounts/service'
import type { RuntimeAccountServices } from '../../runtime/agent-session/environment/runtime-account-snapshots'
import {
  parseMagpieCodexLogin,
  type MagpieCodexAccountCandidate
} from './magpie-codex-account-import'
import {
  describeMagpieLogin,
  includeMagpieItem,
  importMagpieDataAccounts,
  type MagpieLoginBatch
} from './magpie-login-source'
import { importWslMagpieDataAccounts } from './magpie-wsl-accounts'

type LoginServices = {
  codexAccounts: Pick<
    RuntimeAccountServices['codexAccounts'],
    'importMagpieAccounts' | 'listAccounts'
  >
  claudeAccounts: Pick<
    RuntimeAccountServices['claudeAccounts'],
    'importMagpieAccount' | 'listAccounts'
  >
}

export async function importMagpieAccounts(
  services: LoginServices,
  { target, review }: MagpieAccountImportParams
): Promise<MagpieAccountImportResult> {
  const batch =
    target.runtime === 'wsl'
      ? await importWslMagpieDataAccounts(target.wslDistro, review)
      : await importMagpieDataAccounts(getManagedDataAccountService(), undefined, review)
  return importMagpieNativeAccounts(services, target, batch, review)
}

export async function importMagpieNativeAccounts(
  services: LoginServices,
  target: MagpieAccountImportParams['target'],
  batch: MagpieLoginBatch,
  review?: MagpieAccountImportParams['review']
): Promise<MagpieAccountImportResult> {
  const items = [...batch.items]
  const codex: MagpieCodexAccountCandidate[] = []
  const pending = new Map<string, MagpieAccountImportItem>()
  const preview = review?.selection.mode === 'preview'
  const savedClaude = new Set(
    preview && batch.native.some((row) => row.agent === 'claude')
      ? services.claudeAccounts.listAccounts().accounts.map(claudeAccountIdentityKey)
      : []
  )
  for (const record of batch.native) {
    const item = describeMagpieLogin(record)
    if (record.hidden) {
      continue
    }
    if (
      record.agent === 'claude' &&
      isRecord(record.auth) &&
      isRecord(record.profile) &&
      isRecord(record.auth.claudeAiOauth)
    ) {
      item.destination = 'claude'
      item.kind = 'login'
      try {
        const login = { auth: record.auth, profile: record.profile }
        const { key, identity } = parseMagpieClaudeLogin(login, target)
        item.label = identity.email
        if (!key || !includeMagpieItem(item, key, review)) {
          continue
        }
        if (preview) {
          item.status = savedClaude.has(key) ? 'skipped' : 'available'
          savedClaude.add(key)
        } else {
          item.status = await services.claudeAccounts.importMagpieAccount(login, target)
        }
      } catch {
        item.status = 'failed'
      }
      items.push(item)
      continue
    }
    const candidate = parseMagpieCodexLogin(record)
    if (!candidate) {
      if (!review || preview) {
        items.push(item)
      }
      continue
    }
    item.destination = 'codex'
    item.kind = 'login'
    item.label = candidate.label
    if (
      !includeMagpieItem(
        item,
        JSON.stringify([candidate.sourceId, candidate.identity.providerAccountId]),
        review
      )
    ) {
      continue
    }
    items.push(item)
    if (pending.has(candidate.sourceId)) {
      item.status = 'skipped'
      continue
    }
    item.status = 'failed'
    pending.set(candidate.sourceId, item)
    codex.push(candidate)
  }
  if (preview && codex.length) {
    const state = await services.codexAccounts.listAccounts()
    const existing = state.accounts.filter(
      (entry) => !entry.apiAccount && accountMatchesTarget(entry, target)
    )
    const seen = new Set<string | null | undefined>()
    for (const candidate of codex) {
      const item = pending.get(candidate.sourceId)
      if (item) {
        item.status =
          seen.has(candidate.identity.providerAccountId) ||
          existing.some((entry) => sameMagpieAccount(entry, candidate))
            ? 'skipped'
            : 'available'
        seen.add(candidate.identity.providerAccountId)
      }
    }
  } else if (codex.length) {
    // A failed native service must not hide profiles already committed by other providers.
    const result = await services.codexAccounts
      .importMagpieAccounts(codex, 0, target)
      .catch(() => null)
    for (const saved of result?.items ?? []) {
      const item = pending.get(saved.id)
      if (item) {
        item.status = saved.status
      }
    }
  }
  return {
    items,
    imported: items.filter((item) => item.status === 'imported').length,
    skipped: items.filter((item) => item.status === 'skipped').length,
    failed: items.filter((item) => item.status === 'failed').length,
    ignored: items.filter((item) => item.status === 'ignored').length
  }
}
