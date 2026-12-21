import type { MagpieCodexAccountImportParams } from '../../../shared/rpc-contract/accounts/accounts-params'
import type { MagpieCodexAccountImportResult } from '../../../shared/rpc-contract/accounts/magpie-codex-import'
import { isRecord } from '../../../shared/validation/is-record'
import { WSL_MAGPIE_CODEX_ACCOUNT_HELPER_FILENAME } from '../../../shared/remote-runtime/miod-distribution/remote-bundle-artifacts'
import type { RuntimeAccountServices } from '../../runtime/agent-session/environment/runtime-account-snapshots'
import { runWslGuestNodeHelper } from '../../wsl/execution/wsl-guest-node-helper'
import {
  readMagpieCodexLogins,
  parseMagpieCodexLogin,
  type MagpieCodexAccountReadResult
} from './magpie-codex-account-import'

function parseWslResult(output: string): MagpieCodexAccountReadResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(output)
  } catch {
    throw new Error('Invalid Magpie Codex account import response.')
  }
  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.candidates) ||
    typeof parsed.ignored !== 'number' ||
    !Number.isInteger(parsed.ignored) ||
    parsed.ignored < 0
  ) {
    throw new Error('Invalid Magpie Codex account import response.')
  }
  const candidates = parsed.candidates.flatMap((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.authContents !== 'string') {
      return []
    }
    try {
      const candidate = parseMagpieCodexLogin({
        agent: 'codex',
        id: entry.sourceId,
        auth: JSON.parse(entry.authContents)
      })
      return candidate ? [candidate] : []
    } catch {
      return []
    }
  })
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
