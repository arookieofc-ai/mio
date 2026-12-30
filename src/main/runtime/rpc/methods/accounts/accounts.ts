import { defineMethod } from '../../core'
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
  defineMethod({
    name: 'accounts.setHostLaunchEnv',
    permission: 'accounts-admin',
    params: HostAccountLaunchEnvParams,
    handler: async (params, { runtime, clientKind }) => {
      if (clientKind === 'mobile') {
        throw new Error('Only the Mio desktop that owns this host can set its accounts.')
      }
      runtime.setHostAccountLaunchEnv(params)
      return {}
    }
  }),
  // Local only: sign-in opens claude auth login on the execution host.
  defineMethod({
    name: 'accounts.beginClaudeSignIn',
    permission: 'accounts-admin',
    params: BeginClaudeSignInParams,
    handler: async (params, { runtime, clientKind }) => {
      if (clientKind !== undefined) {
        throw new Error('Sign in on the Mio execution host.')
      }
      return runtime.beginClaudeSignIn(params)
    }
  }),
  defineMethod({
    name: 'accounts.finishClaudeSignIn',
    permission: 'accounts-admin',
    params: FinishClaudeSignInParams,
    handler: async (params, { runtime, clientKind }) => {
      if (clientKind !== undefined) {
        throw new Error('Sign in on the Mio execution host.')
      }
      return runtime.finishClaudeSignIn(params)
    }
  }),
  defineMethod({
    name: 'accounts.cancelClaudeSignIn',
    permission: 'accounts-admin',
    params: FinishClaudeSignInParams,
    handler: async (params, { runtime, clientKind }) => {
      if (clientKind !== undefined) {
        throw new Error('Sign in on the Mio execution host.')
      }
      await runtime.cancelClaudeSignIn(params)
      return {}
    }
  }),
  defineMethod({
    name: 'accounts.listData',
    permission: 'workspace',
    params: null,
    handler: async (_, { runtime }) => runtime.getDataAccountsSnapshot()
  }),
  defineMethod({
    name: 'accounts.grokStatus',
    permission: 'workspace',
    params: null,
    handler: async () => getGrokAccountStatus()
  }),
  ...OPENCODE_PROVIDER_METHODS,
  ...API_PROVIDER_METHODS,
  defineMethod({
    name: 'accounts.magpieAccountImport',
    permission: 'accounts-admin',
    params: MagpieAccountImportParams,
    handler: async (params, { runtime }) => runtime.importMagpieAccounts(params)
  }),
  WSL_DATA_ACCOUNT_METHOD,
  defineMethod({
    name: 'accounts.addDataFromHome',
    permission: 'accounts-admin',
    params: AddDataAccountParams,
    handler: async (params, { runtime, clientKind }) => {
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
  }),
  defineMethod({
    name: 'accounts.selectData',
    permission: 'accounts-admin',
    params: SelectDataAccountParams,
    handler: async (params, { runtime }) => {
      const state = await runtime.selectDataAccount(params.provider, params.accountId)
      expireAccountModels(params.provider, runtime)
      return state
    }
  }),
  defineMethod({
    name: 'accounts.removeData',
    permission: 'accounts-admin',
    params: RemoveDataAccountParams,
    handler: async (params, { runtime }) => {
      const state = await runtime.removeDataAccount(params.provider, params.accountId)
      expireAccountModels(params.provider, runtime)
      return state
    }
  }),
  defineMethod({
    name: 'accounts.list',
    permission: 'workspace',
    params: ListAccountsParams,
    handler: async (params, { runtime }) => {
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
    }
  }),
  defineMethod({
    name: 'accounts.selectClaude',
    permission: 'accounts-admin',
    params: SelectClaudeAccountParams,
    handler: async ({ accountId, ...options }, { runtime }) =>
      runtime.selectClaudeAccount(accountId, options)
  }),
  defineMethod({
    // Older hosts strip unknown fields on selectClaude, which would reset the host instead of WSL.
    name: 'accounts.selectClaudeForTarget',
    permission: 'accounts-admin',
    params: SelectClaudeAccountForTargetParams,
    handler: async ({ accountId, ...options }, { runtime }) =>
      runtime.selectClaudeAccount(accountId, options)
  }),
  defineMethod({
    name: 'accounts.selectCodex',
    permission: 'accounts-admin',
    params: SelectAccountParams,
    handler: async (params, { runtime }) => runtime.selectCodexAccount(params.accountId)
  }),
  defineMethod({
    // Use a distinct RPC: old hosts strip unknown target fields and could otherwise clear the host slot.
    name: 'accounts.selectCodexForTarget',
    permission: 'accounts-admin',
    params: SelectCodexAccountForTargetParams,
    handler: async (params, { runtime }) =>
      runtime.selectCodexAccountForTarget(params.accountId, params.target)
  }),
  defineMethod({
    name: 'accounts.consumeCodexResetCredit',
    permission: 'accounts-admin',
    params: ConsumeCodexResetCreditParams,
    handler: async (params, { runtime }) =>
      runtime.consumeCodexRateLimitResetCredit(params.idempotencyKey, params.expectedScope)
  }),
  defineMethod({
    name: 'accounts.removeClaude',
    permission: 'accounts-admin',
    params: RemoveAccountParams,
    handler: async (params, { runtime }) => runtime.removeClaudeAccount(params.accountId)
  }),
  defineMethod({
    name: 'accounts.removeCodex',
    permission: 'accounts-admin',
    params: RemoveAccountParams,
    handler: async (params, { runtime }) => runtime.removeCodexAccount(params.accountId)
  }),
  ...ACCOUNT_RENAME_METHODS,
  ...ACCOUNT_LOGIN_METHODS,
  defineMethod({
    name: 'accounts.addClaudeFromConfigDir',
    permission: 'accounts-admin',
    params: AddClaudeFromConfigDirParams,
    handler: async () => {
      throw new Error(
        'Update the Mio CLI to add accounts. Importing Claude logins is no longer supported.'
      )
    }
  }),
  defineMethod({
    name: 'accounts.addCodexFromHome',
    permission: 'accounts-admin',
    params: AddCodexFromHomeParams,
    handler: async (params, { runtime, clientKind }) => {
      if (clientKind !== undefined) {
        throw new Error('Adding Codex accounts is only available on the Mio host runtime.')
      }
      return runtime.addCodexAccountFromHome(params.sourceHome, {
        runtime: params.runtime,
        wslDistro: params.wslDistro ?? null
      })
    }
  }),
  ACCOUNT_SUBSCRIPTION_METHOD,
  defineMethod({
    name: 'accounts.unsubscribe',
    permission: 'workspace',
    params: AccountsUnsubscribeParams,
    handler: async (params, { runtime }) => {
      runtime.cleanupSubscription(params.subscriptionId)
      return { unsubscribed: true }
    }
  })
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
