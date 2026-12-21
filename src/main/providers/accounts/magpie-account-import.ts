import type { MagpieAccountImportParams } from '../../../shared/rpc-contract/accounts/accounts-params'
import type {
  MagpieAccountImportItem,
  MagpieAccountImportResult
} from '../../../shared/rpc-contract/accounts/magpie-account-import'
import { isRecord } from '../../../shared/validation/is-record'
import { getManagedDataAccountService } from '../../managed-data-accounts/service'
import type { RuntimeAccountServices } from '../../runtime/agent-session/environment/runtime-account-snapshots'
import {
  parseMagpieCodexLogin,
  type MagpieCodexAccountCandidate
} from './magpie-codex-account-import'
import {
  describeMagpieLogin,
  importMagpieDataAccounts,
  type MagpieLoginBatch
} from './magpie-login-source'
import { importWslMagpieDataAccounts } from './magpie-wsl-accounts'

type LoginServices = {
  codexAccounts: Pick<RuntimeAccountServices['codexAccounts'], 'importMagpieAccounts'>
  claudeAccounts: Pick<RuntimeAccountServices['claudeAccounts'], 'importMagpieAccount'>
}

export async function importMagpieAccounts(
  services: LoginServices,
  { target }: MagpieAccountImportParams
): Promise<MagpieAccountImportResult> {
  const batch =
    target.runtime === 'wsl'
      ? await importWslMagpieDataAccounts(target.wslDistro)
      : await importMagpieDataAccounts(getManagedDataAccountService())
  return importMagpieNativeAccounts(services, target, batch)
}

export async function importMagpieNativeAccounts(
  services: LoginServices,
  target: MagpieAccountImportParams['target'],
  batch: MagpieLoginBatch
): Promise<MagpieAccountImportResult> {
  const items = [...batch.items]
  const codex: MagpieCodexAccountCandidate[] = []
  const pending = new Map<string, MagpieAccountImportItem>()
  for (const record of batch.native) {
    const item = describeMagpieLogin(record)
    items.push(item)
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
        item.status = await services.claudeAccounts.importMagpieAccount(
          { auth: record.auth, profile: record.profile },
          target
        )
      } catch {
        item.status = 'failed'
      }
      continue
    }
    const candidate = parseMagpieCodexLogin(record)
    if (!candidate) {
      continue
    }
    item.destination = 'codex'
    item.kind = 'login'
    item.label = candidate.label
    if (pending.has(candidate.sourceId)) {
      item.status = 'skipped'
      continue
    }
    item.status = 'failed'
    pending.set(candidate.sourceId, item)
    codex.push(candidate)
  }
  if (codex.length) {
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
