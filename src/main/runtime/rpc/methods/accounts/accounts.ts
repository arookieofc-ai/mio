import { accountsAdminMethod, workspaceMethod } from '../method-by-permission'
import { ACCOUNT_SUBSCRIPTION_METHOD } from './account-subscription-method'
import { ACCOUNT_RENAME_METHODS } from './account-rename-methods'
import { API_PROVIDER_METHODS } from './api-provider-methods'
import {
  expireAccountModels,
  OPENCODE_PROVIDER_METHODS,
  WSL_DATA_ACCOUNT_METHOD
} from './opencode-provider-methods'
import { getGrokAccountStatus } from '../../../../rate-limits/providers/grok/grok-auth'
import { ACCOUNT_LOGIN_METHODS } from './account-login-methods'
import type { MiodFeature } from '../../startup/miod-readiness'
import {
  AddDataAccountParams,
  MagpieAccountImportParams,
  SelectDataAccountParams,
  RemoveDataAccountParams,
  AccountsUnsubscribeParams,
  BeginClaudeSignInParams,
  FinishClaudeSignInParams,
  AddClaudeFromConfigDirParams,
  AddCodexFromHomeParams,
  ConsumeCodexResetCreditParams,
  ListAccountsParams,
  RemoveAccountParams,
  SelectAccountParams,
  SelectClaudeAccountParams,
  SelectClaudeAccountForTargetParams,
  SelectCodexAccountForTargetParams
} from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { HostAccountLaunchEnvParams } from '../../../../../shared/agent-launch/startup/host-account-launch-env'
import { withTimeout } from '../../../../../shared/concurrency/promise-timeout-fallback'

// Why 10s: well under the CLI's 60s request timeout even when several Codex homes probe slowly.
const STALE_USAGE_WAIT_MS = 10_000

const ACCOUNT_METHOD_DEFINITIONS = [
  // Only the owning desktop pushes this host's account launch environment, including WSL.
  accountsAdminMethod(
    'accounts.setHostLaunchEnv',
    HostAccountLaunchEnvParams,
    async (params, { runtime, clientKind }) => {
      if (clientKind === 'mobile') {
        throw new Error('Only the Mio desktop that owns this host can set its accounts.')
      }
      runtime.setHostAccountLaunchEnv(params)
      return {}
    }
  ),
  // Local only: sign-in opens claude auth login on the execution host.
  accountsAdminMethod(
    'accounts.beginClaudeSignIn',
    BeginClaudeSignInParams,
    async (params, { runtime, clientKind }) => {
      if (clientKind !== undefined) {
        throw new Error('Sign in on the Mio execution host.')
      }
      return runtime.beginClaudeSignIn(params)
    }
  ),
  accountsAdminMethod(
    'accounts.finishClaudeSignIn',
    FinishClaudeSignInParams,
    async (params, { runtime, clientKind }) => {
      if (clientKind !== undefined) {
        throw new Error('Sign in on the Mio execution host.')
      }
      return runtime.finishClaudeSignIn(params)
    }
  ),
  accountsAdminMethod(
    'accounts.cancelClaudeSignIn',
    FinishClaudeSignInParams,
    async (params, { runtime, clientKind }) => {
      if (clientKind !== undefined) {
        throw new Error('Sign in on the Mio execution host.')
      }
      await runtime.cancelClaudeSignIn(params)
      return {}
    }
  ),
  workspaceMethod('accounts.listData', null, async (_, { runtime }) =>
    runtime.getDataAccountsSnapshot()
  ),
  workspaceMethod('accounts.grokStatus', null, async () => getGrokAccountStatus()),
  ...OPENCODE_PROVIDER_METHODS,
  ...API_PROVIDER_METHODS,
  accountsAdminMethod(
    'accounts.magpieAccountImport',
    MagpieAccountImportParams,
    async (params, { runtime }) => runtime.importMagpieAccounts(params)
  ),
  WSL_DATA_ACCOUNT_METHOD,
  accountsAdminMethod(
    'accounts.addDataFromHome',
    AddDataAccountParams,
    async (params, { runtime, clientKind }) => {
      if (clientKind !== undefined) {
        throw new Error('Adding accounts is only available on the Mio host runtime.')
      }
      const state = await runtime.addDataAccountFromHome(
        params.provider,
        params.sourceDataHome,
        params.label,
        params.accountId
      )
      expireAccountModels(params.provider, runtime)
      return state
    }
  ),
  accountsAdminMethod(
    'accounts.selectData',
    SelectDataAccountParams,
    async (params, { runtime }) => {
      const state = await runtime.selectDataAccount(params.provider, params.accountId)
      expireAccountModels(params.provider, runtime)
      return state
    }
  ),
  accountsAdminMethod(
    'accounts.removeData',
    RemoveDataAccountParams,
    async (params, { runtime }) => {
      const state = await runtime.removeDataAccount(params.provider, params.accountId)
      expireAccountModels(params.provider, runtime)
      return state
    }
  ),
  workspaceMethod('accounts.list', ListAccountsParams, async (params, { runtime }) => {
    // Refresh before replying: unfocused desktop polling and unopened account caches can leave mobile usage stale.
    if (params.refreshUsage) {
      await runtime.refreshAccountsForMobile()
    } else if (params.refreshStaleUsage) {
      // Slow inactive-account probes keep running; the caller gets what settled in time.
      await withTimeout(
        runtime.refreshAccountsForMobileSubscriber(),
        STALE_USAGE_WAIT_MS,
        undefined
      )
    }
    return runtime.getAccountsSnapshot()
  }),
  accountsAdminMethod(
    'accounts.selectClaude',
    SelectClaudeAccountParams,
    async ({ accountId, ...options }, { runtime }) =>
      runtime.selectClaudeAccount(accountId, options)
  ),
  // Older hosts strip unknown fields on selectClaude, which would reset the host instead of WSL.
  accountsAdminMethod(
    'accounts.selectClaudeForTarget',
    SelectClaudeAccountForTargetParams,
    async ({ accountId, ...options }, { runtime }) =>
      runtime.selectClaudeAccount(accountId, options)
  ),
  accountsAdminMethod('accounts.selectCodex', SelectAccountParams, async (params, { runtime }) =>
    runtime.selectCodexAccount(params.accountId)
  ),
  // Use a distinct RPC: old hosts strip unknown target fields and could otherwise clear the host slot.
  accountsAdminMethod(
    'accounts.selectCodexForTarget',
    SelectCodexAccountForTargetParams,
    async (params, { runtime }) =>
      runtime.selectCodexAccountForTarget(params.accountId, params.target)
  ),
  accountsAdminMethod(
    'accounts.consumeCodexResetCredit',
    ConsumeCodexResetCreditParams,
    async (params, { runtime }) =>
      runtime.consumeCodexRateLimitResetCredit(params.idempotencyKey, params.expectedScope)
  ),
  accountsAdminMethod('accounts.removeClaude', RemoveAccountParams, async (params, { runtime }) =>
    runtime.removeClaudeAccount(params.accountId)
  ),
  accountsAdminMethod('accounts.removeCodex', RemoveAccountParams, async (params, { runtime }) =>
    runtime.removeCodexAccount(params.accountId)
  ),
  ...ACCOUNT_RENAME_METHODS,
  ...ACCOUNT_LOGIN_METHODS,
  accountsAdminMethod('accounts.addClaudeFromConfigDir', AddClaudeFromConfigDirParams, async () => {
    throw new Error(
      'Update the Mio CLI to add accounts. Importing Claude logins is no longer supported.'
    )
  }),
  accountsAdminMethod(
    'accounts.addCodexFromHome',
    AddCodexFromHomeParams,
    async (params, { runtime, clientKind }) => {
      if (clientKind !== undefined) {
        throw new Error('Adding Codex accounts is only available on the Mio host runtime.')
      }
      return runtime.addCodexAccountFromHome(params.sourceHome, {
        runtime: params.runtime,
        wslDistro: params.wslDistro ?? null
      })
    }
  ),
  ACCOUNT_SUBSCRIPTION_METHOD,
  workspaceMethod(
    'accounts.unsubscribe',
    AccountsUnsubscribeParams,
    async (params, { runtime }) => {
      runtime.cleanupSubscription(params.subscriptionId)
      return { unsubscribed: true }
    }
  )
]

// The desktop's launch-env push and unsubscribes never touch the account services.
const ACCOUNT_SERVICE_FREE_METHODS: ReadonlySet<string> = new Set([
  'accounts.setHostLaunchEnv',
  'accounts.unsubscribe'
])

export const ACCOUNT_METHODS = ACCOUNT_METHOD_DEFINITIONS.map((method) =>
  ACCOUNT_SERVICE_FREE_METHODS.has(method.name)
    ? method
    : { ...method, requires: ['accounts'] satisfies MiodFeature[] }
)
