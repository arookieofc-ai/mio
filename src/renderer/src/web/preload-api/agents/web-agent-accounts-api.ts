import type { RpcMethodName } from '../../../../../shared/rpc-contract/rpc-params-catalog.generated'
import type { RpcSendParams } from '../../../../../shared/rpc-contract/rpc-send-params'
import { translate } from '@/i18n/i18n'
import { requireWslAccountDistro } from '@/lib/provider-accounts/account-runtime-label'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../../../../shared/agent-accounts/managed-account-types'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'
import { fetchAccountsSnapshot } from './web-rate-limits-api'
import { renameUnsupportedOnOldHost } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'

export {
  createMiniMaxCredentialsApi,
  createOpenCodeGoCredentialsApi,
  createZcodePlanCredentialsApi
} from './web-provider-credentials-api'

export function createCursorAccountsApi(): NonNullable<Partial<PreloadApi>['cursorAccounts']> {
  // Cursor auth is host-owned and unreadable here; claiming signed-out would contradict the host-provided usage meter.
  return {
    getStatus: () =>
      Promise.resolve({
        signedIn: false,
        email: null,
        displayName: null,
        credentialSource: null,
        planType: null,
        tokenFresh: false,
        error: translate(
          'auto.components.web.preloadApi.cursorAccounts.hostOnly',
          'Cursor sign-in details are only readable on the computer running Mio.'
        )
      })
  }
}

export function createGrokAccountsApi(): NonNullable<Partial<PreloadApi>['grokAccounts']> {
  return {
    getStatus: () => callRuntimeResult('accounts.grokStatus')
  }
}

// Why: select/remove await provider usage refreshes on the server; give an applied switch room.
const ACCOUNT_MUTATION_TIMEOUT_MS = 30_000
const ACCOUNT_LOGIN_TIMEOUT_MS = 300_000
const SIGN_IN_LINK_WAIT_TIMEOUT_MS = 60_000
const CODEX_LOGIN_URL_POLL_MS = 750

const codexPendingUrlListeners = new Set<(url: string | null) => void>()
let stopCodexPendingUrlPoll: (() => void) | null = null
let lastObservedCodexPendingUrl: string | null | undefined

async function pollCodexPendingLoginUrl(): Promise<string | null> {
  if (!requireActiveEnvironmentOrNull()) {
    return null
  }
  const result = await callRuntimeResult<{ url: string | null }>(
    'accounts.getCodexPendingLoginUrl',
    null,
    ACCOUNT_MUTATION_TIMEOUT_MS
  ).catch(() => ({ url: null }))
  const nextUrl = result.url ?? null
  if (lastObservedCodexPendingUrl !== nextUrl) {
    lastObservedCodexPendingUrl = nextUrl
    for (const listener of codexPendingUrlListeners) {
      listener(nextUrl)
    }
  }
  return nextUrl
}

function subscribeCodexPendingLoginUrl(callback: (url: string | null) => void): () => void {
  codexPendingUrlListeners.add(callback)
  if (!stopCodexPendingUrlPoll) {
    stopCodexPendingUrlPoll = installWindowVisibilityInterval({
      intervalMs: CODEX_LOGIN_URL_POLL_MS,
      slowWhileUnfocused: true,
      run: () => {
        void pollCodexPendingLoginUrl()
      }
    })
  }
  void pollCodexPendingLoginUrl()
  return () => {
    codexPendingUrlListeners.delete(callback)
    if (codexPendingUrlListeners.size === 0 && stopCodexPendingUrlPoll) {
      stopCodexPendingUrlPoll()
      stopCodexPendingUrlPoll = null
      lastObservedCodexPendingUrl = undefined
    }
  }
}

type AccountApis = {
  Claude: PreloadApi['claudeAccounts']
  Codex: PreloadApi['codexAccounts']
}

type AccountMutation =
  | `accounts.${'select' | 'remove' | 'rename'}${keyof AccountApis}`
  | `accounts.select${keyof AccountApis}ForTarget`

function accountActions<Provider extends keyof AccountApis>(provider: Provider) {
  type Api = AccountApis[Provider]
  type State = Awaited<ReturnType<Api['list']>>

  function mutate(method: AccountMutation, params: RpcSendParams<AccountMutation>) {
    return callRuntimeResult<State>(method, params, ACCOUNT_MUTATION_TIMEOUT_MS)
  }

  return {
    add: (args?: Parameters<Api['add']>[0]) =>
      callRuntimeResult<State>(
        `accounts.add${provider}` satisfies RpcMethodName,
        args ?? {},
        ACCOUNT_LOGIN_TIMEOUT_MS
      ),
    cancelPendingLogin: () =>
      callRuntimeResult<{ canceled: boolean }>(
        `accounts.cancel${provider}PendingLogin` satisfies RpcMethodName,
        null,
        ACCOUNT_MUTATION_TIMEOUT_MS
      ).then((res) => res.canceled),
    remove: ({ accountId }: Parameters<Api['remove']>[0]) =>
      mutate(`accounts.remove${provider}`, { accountId }),
    rename: ({ accountId, displayName }: Parameters<Api['rename']>[0]) =>
      mutate(`accounts.rename${provider}`, { accountId, displayName }).catch((error: unknown) => {
        throw renameUnsupportedOnOldHost(error, null)
      }),
    select: ({ accountId, runtime, wslDistro }: Parameters<Api['select']>[0]) => {
      // This window moves running Claude sessions itself; the host window must not too.
      const move = provider === 'Claude' ? { movesRunningSessions: true as const } : {}
      // A null WSL selection must clear only that distro's lane.
      if (runtime === 'wsl' && accountId === null) {
        return mutate(`accounts.select${provider}ForTarget`, {
          accountId,
          target: { runtime, wslDistro: requireWslAccountDistro(wslDistro) },
          ...move
        })
      }
      return mutate(`accounts.select${provider}`, { accountId, ...move })
    }
  }
}

export function createClaudeAccountsApi(): PreloadApi['claudeAccounts'] {
  const { add, cancelPendingLogin, remove, rename, select } = accountActions('Claude')
  return {
    list: async () => (await fetchAccountsSnapshot(false)).claude,
    add,
    cancelPendingLogin,
    reauthenticate: ({ accountId, copyLink }) =>
      callRuntimeResult<ClaudeRateLimitAccountsState>(
        'accounts.reauthenticateClaude',
        { accountId, ...(copyLink === undefined ? {} : { copyLink }) },
        ACCOUNT_LOGIN_TIMEOUT_MS
      ),
    waitForSignInLink: () =>
      callRuntimeResult<{ url: string | null }>(
        'accounts.waitForClaudeSignInLink',
        null,
        SIGN_IN_LINK_WAIT_TIMEOUT_MS
      )
        .then((res) => res.url)
        .catch(() => null),
    remove,
    rename,
    select
  }
}

export function createCodexAccountsApi(): PreloadApi['codexAccounts'] {
  const { add, cancelPendingLogin, remove, rename, select } = accountActions('Codex')
  return {
    list: async () => (await fetchAccountsSnapshot(false)).codex,
    add,
    cancelPendingLogin,
    getPendingLoginUrl: () => pollCodexPendingLoginUrl(),
    onPendingLoginUrlChanged: subscribeCodexPendingLoginUrl,
    reauthenticate: ({ accountId, activateIfSelectionWasEmpty }) =>
      callRuntimeResult<CodexRateLimitAccountsState>(
        'accounts.reauthenticateCodex',
        {
          accountId,
          ...(activateIfSelectionWasEmpty === undefined ? {} : { activateIfSelectionWasEmpty })
        },
        ACCOUNT_LOGIN_TIMEOUT_MS
      ),
    remove,
    rename,
    select,
    // PTY host owns launch-account records; return no stale panes instead of rejecting the sweep.
    listStalePanes: () => Promise.resolve([]),
    // No web-owned lane records; empty results let every pane use derivation.
    listRecordedPaneLanes: () => Promise.resolve({}),
    forgetStalePanes: () => Promise.resolve()
  }
}
