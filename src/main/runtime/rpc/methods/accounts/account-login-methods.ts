import { defineMethod, type RpcContext } from '../../core'
import { nativeCliSignInFlows } from './native-cli-sign-in-flows'
import { rpcCallerOperationKey } from '../../callers/rpc-caller-identity'
import { HostAccountSignInFlows } from '../../../agent-session/environment/host-account-sign-in-flows'
import type { MioRuntimeService } from '../../../mio-runtime'
import {
  NativeCliSignInParams,
  HostAccountSignInStartParams,
  HostAccountSignInWaitParams,
  HostAccountSignInFlowParams,
  HostAccountSignInCodeParams
} from '../../../../../shared/rpc-contract/accounts/accounts-params'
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

const hostSignIns = new WeakMap<MioRuntimeService, HostAccountSignInFlows>()
function hostSignInFlows(runtime: MioRuntimeService): HostAccountSignInFlows {
  let flows = hostSignIns.get(runtime)
  if (!flows) {
    flows = new HostAccountSignInFlows((provider, channel, accountId) =>
      runtime.runHostAccountSignIn(provider, channel, accountId)
    )
    hostSignIns.set(runtime, flows)
  }
  return flows
}

/** The caller a sign-in belongs to, as its transport proved it; one it can't name gets none. */
function signInOwner({ caller }: Pick<RpcContext, 'caller'>): string {
  if (!caller) {
    throw new Error('This client cannot add accounts on this host.')
  }
  return rpcCallerOperationKey(caller)
}

export const ACCOUNT_LOGIN_METHODS = [
  defineMethod({
    name: 'accounts.nativeCliSignInStart',
    permission: 'accounts-admin',
    params: NativeCliSignInParams,
    handler: async ({ provider, target, accountId }, ctx) =>
      nativeCliSignInFlows(ctx.runtime).start(signInOwner(ctx), provider, {
        distro: target?.wslDistro,
        accountId
      })
  }),
  defineMethod({
    name: 'accounts.nativeCliSignInWait',
    permission: 'accounts-admin',
    params: HostAccountSignInWaitParams,
    handler: async ({ flowId, afterRevision }, ctx) =>
      nativeCliSignInFlows(ctx.runtime).wait(signInOwner(ctx), flowId, afterRevision, ctx.signal)
  }),
  defineMethod({
    name: 'accounts.nativeCliSignInCancel',
    permission: 'accounts-admin',
    params: HostAccountSignInFlowParams,
    handler: async ({ flowId }, ctx) =>
      nativeCliSignInFlows(ctx.runtime).cancel(signInOwner(ctx), flowId)
  }),
  // Credentials stay on this host; the caller opens the page and relays its code (#20009).
  defineMethod({
    name: 'accounts.hostSignInStart',
    permission: 'accounts-admin',
    params: HostAccountSignInStartParams,
    handler: async ({ provider, accountId }, ctx) =>
      hostSignInFlows(ctx.runtime).start(signInOwner(ctx), provider, accountId)
  }),
  defineMethod({
    name: 'accounts.hostSignInWait',
    permission: 'accounts-admin',
    params: HostAccountSignInWaitParams,
    handler: async ({ flowId, afterRevision }, ctx) =>
      hostSignInFlows(ctx.runtime).wait(signInOwner(ctx), flowId, afterRevision, ctx.signal)
  }),
  defineMethod({
    name: 'accounts.hostSignInSubmitCode',
    permission: 'accounts-admin',
    params: HostAccountSignInCodeParams,
    handler: async ({ flowId, code }, ctx) =>
      hostSignInFlows(ctx.runtime).submitCode(signInOwner(ctx), flowId, code)
  }),
  defineMethod({
    name: 'accounts.hostSignInCancel',
    permission: 'accounts-admin',
    params: HostAccountSignInFlowParams,
    handler: async ({ flowId }, ctx) =>
      hostSignInFlows(ctx.runtime).cancel(signInOwner(ctx), flowId)
  }),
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
