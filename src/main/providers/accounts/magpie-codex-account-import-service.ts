import type { MagpieCodexAccountImportParams } from '../../../shared/rpc-contract/accounts/accounts-params'
import type { MagpieCodexAccountImportResult } from '../../../shared/rpc-contract/accounts/magpie-codex-import'
import { isRecord } from '../../../shared/validation/is-record'
import { WSL_MAGPIE_CODEX_ACCOUNT_HELPER_FILENAME } from '../../../shared/remote-runtime/miod-distribution/remote-bundle-artifacts'
import type { RuntimeAccountServices } from '../../runtime/agent-session/environment/runtime-account-snapshots'
import { runWslGuestNodeHelper } from '../../wsl/execution/wsl-guest-node-helper'
import {
  readMagpieCodexLogins,
  type MagpieCodexAccountCandidate,
  type MagpieCodexAccountReadResult
} from './magpie-codex-account-import'

function isCandidate(value: unknown): value is MagpieCodexAccountCandidate {
  if (!isRecord(value)) {
    return false
  }
  const identity = value.identity
  return (
    typeof value.sourceId === 'string' &&
    typeof value.label === 'string' &&
    typeof value.authContents === 'string' &&
    isRecord(identity) &&
    (identity.email === null || typeof identity.email === 'string') &&
    (identity.providerAccountId === null || typeof identity.providerAccountId === 'string') &&
    (identity.workspaceLabel === null || typeof identity.workspaceLabel === 'string') &&
    (identity.workspaceAccountId === null || typeof identity.workspaceAccountId === 'string')
  )
}

function parseWslResult(output: string): MagpieCodexAccountReadResult {
  const parsed: unknown = JSON.parse(output)
  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.candidates) ||
    typeof parsed.ignored !== 'number' ||
    !Number.isInteger(parsed.ignored) ||
    parsed.ignored < 0
  ) {
    throw new Error('Invalid Magpie Codex account import response.')
  }
  const candidates = parsed.candidates.filter(isCandidate)
  return {
    candidates,
    ignored: parsed.ignored + parsed.candidates.length - candidates.length
  }
}

async function readAccounts(
  params: MagpieCodexAccountImportParams
): Promise<MagpieCodexAccountReadResult> {
  if (params.target?.runtime !== 'wsl') {
    return readMagpieCodexLogins()
  }
  const output = await runWslGuestNodeHelper({
    distro: params.target.wslDistro,
    helperFilename: WSL_MAGPIE_CODEX_ACCOUNT_HELPER_FILENAME,
    helperLabel: 'Magpie Codex account import',
    helperArgs: ['read', params.target.wslDistro],
    timeoutMs: 30_000
  })
  return parseWslResult(output)
}

export async function importMagpieCodexAccounts(
  services: RuntimeAccountServices,
  params: MagpieCodexAccountImportParams
): Promise<MagpieCodexAccountImportResult> {
  const result = await readAccounts(params)
  return services.codexAccounts.importMagpieAccounts(
    result.candidates,
    result.ignored,
    params.target
  )
}
