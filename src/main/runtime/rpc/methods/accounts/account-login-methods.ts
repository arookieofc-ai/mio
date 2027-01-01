import { accountsAdminMethod } from '../method-by-permission'
import type { RpcContext } from '../../core'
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
  accountsAdminMethod(
    'accounts.nativeCliSignInStart',
    NativeCliSignInParams,
    async ({ provider, target, accountId }, ctx) =>
      nativeCliSignInFlows(ctx.runtime).start(signInOwner(ctx), provider, {
        distro: target?.wslDistro,
        accountId
      })
  ),
  accountsAdminMethod(
    'accounts.nativeCliSignInWait',
    HostAccountSignInWaitParams,
    async ({ flowId, afterRevision }, ctx) =>
      nativeCliSignInFlows(ctx.runtime).wait(signInOwner(ctx), flowId, afterRevision, ctx.signal)
  ),
  accountsAdminMethod(
    'accounts.nativeCliSignInCancel',
    HostAccountSignInFlowParams,
    async ({ flowId }, ctx) => nativeCliSignInFlows(ctx.runtime).cancel(signInOwner(ctx), flowId)
  ),
  // Credentials stay on this host; the caller opens the page and relays its code (#20009).
  accountsAdminMethod(
    'accounts.hostSignInStart',
    HostAccountSignInStartParams,
    async ({ provider, accountId }, ctx) =>
      hostSignInFlows(ctx.runtime).start(signInOwner(ctx), provider, accountId)
  ),
  accountsAdminMethod(
    'accounts.hostSignInWait',
    HostAccountSignInWaitParams,
    async ({ flowId, afterRevision }, ctx) =>
      hostSignInFlows(ctx.runtime).wait(signInOwner(ctx), flowId, afterRevision, ctx.signal)
  ),
  accountsAdminMethod(
    'accounts.hostSignInSubmitCode',
    HostAccountSignInCodeParams,
    async ({ flowId, code }, ctx) =>
      hostSignInFlows(ctx.runtime).submitCode(signInOwner(ctx), flowId, code)
  ),
  accountsAdminMethod(
    'accounts.hostSignInCancel',
    HostAccountSignInFlowParams,
    async ({ flowId }, ctx) => hostSignInFlows(ctx.runtime).cancel(signInOwner(ctx), flowId)
  ),
  accountsAdminMethod(
    'accounts.addClaude',
    AddClaudeAccountParams,
    async (params, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      const target = params.runtime
        ? { runtime: params.runtime, wslDistro: params.wslDistro ?? null }
        : undefined
      return runtime.addClaudeAccount(target, params.copyLink ?? false)
    }
  ),
  accountsAdminMethod(
    'accounts.reauthenticateClaude',
    ReauthenticateClaudeAccountParams,
    async (params, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      return runtime.reauthenticateClaudeAccount(params.accountId, params.copyLink ?? false)
    }
  ),
  accountsAdminMethod(
    'accounts.cancelClaudePendingLogin',
    null,
    async (_, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      return { canceled: runtime.cancelClaudePendingLogin() }
    }
  ),
  accountsAdminMethod(
    'accounts.waitForClaudeSignInLink',
    null,
    async (_, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      return { url: await runtime.waitForClaudeSignInLink() }
    }
  ),
  accountsAdminMethod(
    'accounts.addCodex',
    AddCodexAccountParams,
    async (params, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      const target = params.runtime
        ? { runtime: params.runtime, wslDistro: params.wslDistro ?? null }
        : undefined
      return runtime.addCodexAccount(target)
    }
  ),
  accountsAdminMethod(
    'accounts.reauthenticateCodex',
    ReauthenticateCodexAccountParams,
    async (params, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      const options =
        params.activateIfSelectionWasEmpty === undefined
          ? undefined
          : { activateIfSelectionWasEmpty: params.activateIfSelectionWasEmpty }
      return runtime.reauthenticateCodexAccount(params.accountId, options)
    }
  ),
  accountsAdminMethod(
    'accounts.cancelCodexPendingLogin',
    null,
    async (_, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      return { canceled: await runtime.cancelCodexPendingLogin() }
    }
  ),
  accountsAdminMethod(
    'accounts.getCodexPendingLoginUrl',
    null,
    async (_, { runtime, clientKind }) => {
      assertInteractiveHostClient(clientKind)
      return { url: runtime.getCodexPendingLoginUrl() }
    }
  )
]
