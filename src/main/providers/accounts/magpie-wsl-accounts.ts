import type { NativeCliAccountProvider } from '../../../shared/agent-accounts/managed-account-types'
import {
  isNativeCliLabel,
  isNativeCliPrompt,
  nativeCliSignInErrorCode
} from '../../../shared/agent-accounts/native-cli-sign-in'
import {
  NATIVE_CLI_TIMEOUT_MS,
  type NativeCliChannel
} from '../../managed-data-accounts/native-cli-sign-in'
import type {
  MagpieAccountImportParams,
  WslDataAccountParams
} from '../../../shared/rpc-contract/accounts/accounts-params'
import { MagpieAccountImportItem } from '../../../shared/rpc-contract/accounts/magpie-account-import'
import { OpenCodeProviderSettings } from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { WSL_MAGPIE_CODEX_ACCOUNT_HELPER_FILENAME } from '../../../shared/remote-runtime/miod-distribution/remote-bundle-artifacts'
import { isRecord } from '../../../shared/validation/is-record'
import { managedDataAccountsStateSchema } from '../../managed-data-accounts/managed-data-account-state-file'
import { runWslGuestNodeHelper } from '../../wsl/execution/wsl-guest-node-helper'
import { assertWslUncPathRunning } from '../../wsl/filesystem/wsl-unc-access-gate'
import type { MagpieLoginBatch } from './magpie-login-source'

async function runGuest(
  distro: string,
  request?: WslDataAccountParams | MagpieAccountImportParams
): Promise<unknown> {
  const action = request && 'request' in request ? request.request : undefined
  try {
    const output = await runWslGuestNodeHelper({
      distro,
      helperFilename: WSL_MAGPIE_CODEX_ACCOUNT_HELPER_FILENAME,
      helperLabel: 'Magpie accounts',
      helperArgs: [action ? 'manage' : request ? 'review' : 'import', distro],
      input: request && JSON.stringify(request),
      requireRunning:
        action?.action === 'list' && action.background
          ? () => assertWslUncPathRunning('', distro)
          : undefined,
      timeoutMs: 60_000,
      maxOutputBytes: 16 * 1024 * 1024
    })
    return JSON.parse(output)
  } catch {
    throw new Error('Could not access the WSL accounts.')
  }
}

export async function signInWslNativeCli(
  distro: string,
  provider: NativeCliAccountProvider,
  channel: NativeCliChannel
): Promise<{ label: string }> {
  let buffer = ''
  const output = await runWslGuestNodeHelper({
    distro,
    helperFilename: WSL_MAGPIE_CODEX_ACCOUNT_HELPER_FILENAME,
    helperLabel: 'accounts',
    helperArgs: [
      'native-login',
      distro,
      provider,
      ...(channel.accountId ? [channel.accountId] : [])
    ],
    loginPath: 'preferred',
    timeoutMs: NATIVE_CLI_TIMEOUT_MS + 30_000,
    signal: channel.signal,
    onStderr: (chunk) => {
      const lines = (buffer + chunk.toString()).split('\n')
      buffer = lines.pop()!.slice(-8192)
      for (const line of lines) {
        if (!line.startsWith('mio-login:')) {
          continue
        }
        try {
          const value: unknown = JSON.parse(line.slice('mio-login:'.length))
          if (isNativeCliPrompt(provider, value)) {
            channel.onPrompt({ url: value.url, userCode: value.userCode })
          }
        } catch {
          // Ignore incomplete frames and guest diagnostics.
        }
      }
    }
  })
  const result: unknown = JSON.parse(output)
  if (!isRecord(result) || !isNativeCliLabel(result.label)) {
    throw new Error(nativeCliSignInErrorCode(isRecord(result) && result.error))
  }
  return { label: result.label }
}

export async function manageWslDataAccount(params: WslDataAccountParams) {
  const result = await runGuest(params.target.wslDistro, params)
  const state =
    params.request.action === 'getOpenCodeProvider'
      ? OpenCodeProviderSettings.safeParse(result)
      : managedDataAccountsStateSchema.safeParse(result)
  if (!state.success) {
    throw new Error('Invalid WSL account response.')
  }
  return state.data
}

export async function importWslMagpieDataAccounts(
  distro: string,
  review?: MagpieAccountImportParams['review']
): Promise<MagpieLoginBatch> {
  const batch = await runGuest(
    distro,
    review && { target: { runtime: 'wsl', wslDistro: distro }, review }
  )
  if (!isRecord(batch) || !Array.isArray(batch.native) || !batch.native.every(isRecord)) {
    throw new Error('Invalid Magpie login response.')
  }
  const items = MagpieAccountImportItem.array().safeParse(batch.items)
  if (!items.success) {
    throw new Error('Invalid Magpie import results.')
  }
  return { native: batch.native, items: items.data }
}
