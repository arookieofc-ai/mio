import { defineMethod } from '../../core'
import {
  AddClaudeAccountParams,
  AddCodexAccountParams,
  ReauthenticateClaudeAccountParams,
  ReauthenticateCodexAccountParams
} from '../../../../../shared/rpc-contract/accounts/accounts-login-params'

function assertInteractiveHostClient(clientKind: 'mobile' | 'runtime' | undefined): void {
  if (clientKind === 'mobile') {
    throw new Error('Account sign-in is only available on the Mio desktop host.')
  }
}

export const ACCOUNT_LOGIN_METHODS = [
  defineMethod({
    name: 'accounts.addClaude',
    permission: 'accounts-admin',
    params: AddClaudeAccountParams,
    handler: async (params, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      const target = params.runtime
        ? { runtime: params.runtime, wslDistro: params.wslDistro ?? null }
        : undefined
      return runtime.addClaudeAccount(target, params.copyLink ?? false)
    }
  }),
  defineMethod({
    name: 'accounts.reauthenticateClaude',
    permission: 'accounts-admin',
    params: ReauthenticateClaudeAccountParams,
    handler: async (params, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      return runtime.reauthenticateClaudeAccount(params.accountId, params.copyLink ?? false)
    }
  }),
  defineMethod({
    name: 'accounts.cancelClaudePendingLogin',
    permission: 'accounts-admin',
    params: null,
    handler: async (_, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      return { canceled: runtime.cancelClaudePendingLogin() }
    }
  }),
  defineMethod({
    name: 'accounts.waitForClaudeSignInLink',
    permission: 'accounts-admin',
    params: null,
    handler: async (_, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      return { url: await runtime.waitForClaudeSignInLink() }
    }
  }),
  defineMethod({
    name: 'accounts.addCodex',
    permission: 'accounts-admin',
    params: AddCodexAccountParams,
    handler: async (params, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      const target = params.runtime
        ? { runtime: params.runtime, wslDistro: params.wslDistro ?? null }
        : undefined
      return runtime.addCodexAccount(target)
    }
  }),
  defineMethod({
    name: 'accounts.reauthenticateCodex',
    permission: 'accounts-admin',
    params: ReauthenticateCodexAccountParams,
    handler: async (params, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      const options =
        params.activateIfSelectionWasEmpty === undefined
          ? undefined
          : { activateIfSelectionWasEmpty: params.activateIfSelectionWasEmpty }
      return runtime.reauthenticateCodexAccount(params.accountId, options)
    }
  }),
  defineMethod({
    name: 'accounts.cancelCodexPendingLogin',
    permission: 'accounts-admin',
    params: null,
    handler: async (_, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      return { canceled: await runtime.cancelCodexPendingLogin() }
    }
  }),
  defineMethod({
    name: 'accounts.getCodexPendingLoginUrl',
    permission: 'accounts-admin',
    params: null,
    handler: async (_, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      return { url: runtime.getCodexPendingLoginUrl() }
    }
  })
]
